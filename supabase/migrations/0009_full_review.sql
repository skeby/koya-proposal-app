-- From the full review on 29 December.

-- The brief asks for approval to be able to fail clearly too, so it gets its own drill.
alter table public.failure_drills drop constraint failure_drills_step_check;
alter table public.failure_drills add constraint failure_drills_step_check
  check (step in ('claude', 'approval', 'pdf', 'email', 'logging'));

-- An old link keeps working, so its page has to be able to say that a newer version was sent.
create or replace function public.client_page(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('content', a.content, 'approved_at', a.decided_at, 'pdf_path', d.pdf_path,
    'newer', exists (select 1 from public.deliveries n
      where n.proposal_id = d.proposal_id and n.outcome = 'sent' and n.created_at > d.created_at))
  from public.deliveries d join public.approvals a on a.id = d.approval_id
  where d.token = p_token and d.link_enabled and d.first_attempt_at is not null
$$;

-- Two rules for reading the log become one. What people may see stays the same.
drop policy "own events without a proposal" on public.events;
drop policy "with the proposal, or all with the permission" on public.events;
create policy "with the proposal, or their own, or all with the permission" on public.events for select to authenticated
  using (case when proposal_id is not null then private.can_see(proposal_id)
    else (select private.i_can('see_all_proposals')) or (actor_id = (select auth.uid()) and (select private.my_role()) is not null) end);

-- ---------- what counts as a changed input ----------

-- Claude never sees the client's address, so correcting it, for example after a bounce, does not make the text out of date.
create or replace function private.hash_inputs(p_id uuid) returns text
language sql stable set search_path = '' as $$
  select encode(sha256(convert_to(
    (p.intake - 'client_email')::text || coalesce((
      select string_agg(m.id::text, ',' order by m.id)
      from public.materials m where m.proposal_id = p.id), ''), 'UTF8')), 'hex')
  from public.proposals p where p.id = p_id
$$;

-- Texts and checks that were up to date stay up to date under the new way of counting.
update public.section_versions s set inputs_hash = private.hash_inputs(p.id)
from public.proposals p where s.proposal_id = p.id and s.inputs_hash = p.inputs_hash;
update public.proposals p set
  input_check = case when p.input_check ->> 'inputs_hash' = p.inputs_hash
    then jsonb_set(p.input_check, '{inputs_hash}', to_jsonb(private.hash_inputs(p.id))) else p.input_check end,
  inputs_hash = private.hash_inputs(p.id);

-- Text that is restored keeps the inputs it was written from, so an old text is still marked as old.
drop function private.add_version(uuid, uuid, text, integer, text, text, text);
create function private.add_version(p_actor uuid, p_id uuid, p_section text, p_base integer, p_content text, p_source text, p_note text, p_hash text default null)
returns void language plpgsql set search_path = '' as $$
declare v public.proposals; v_now integer;
begin
  v := private.editable_proposal(p_actor, p_id);
  select max(version) into v_now from public.section_versions
  where proposal_id = p_id and section = p_section;
  if v_now is null then perform private.fail('Generate the proposal first.'); end if;
  if v_now <> p_base then
    perform private.fail('This section changed since you opened it, so nothing was saved. Look at the newer version, then try again.');
  end if;
  insert into public.section_versions
    (proposal_id, section, version, content, author_kind, author_id, source, inputs_hash)
  values (p_id, p_section, v_now + 1, p_content, 'person', p_actor, p_source, coalesce(p_hash, v.inputs_hash));
  update public.proposals set last_error = null where id = p_id;
  perform private.touch(p_id);
  perform private.log(p_id, p_actor, 'section.' || p_source, p_note,
    jsonb_build_object('section', p_section, 'version', v_now + 1));
end $$;

create or replace function public.restore_section(p_actor uuid, p_id uuid, p_section text, p_base integer, p_version integer) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.section_versions;
begin
  select * into s from public.section_versions
  where proposal_id = p_id and section = p_section and version = p_version;
  if not found then perform private.fail('That version does not exist.'); end if;
  perform private.add_version(p_actor, p_id, p_section, p_base, s.content, 'restore',
    format('Restored version %s of %s', p_version, replace(p_section, '_', ' ')), s.inputs_hash);
end $$;

-- ---------- daily limits ----------

-- A run that is still going has not logged its calls yet, so it counts as one. Otherwise many could start at the limit.
create or replace function private.check_ai_limits(p_actor uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('koya-ai-limits'));
  if (select count(*) from public.ai_calls where actor_id = p_actor and created_at > now() - interval '1 day')
     + (select count(*) from public.proposals p where p.owner_id = p_actor and private.run_is_live(p)) >= 120 then
    perform private.fail('You have reached today''s limit of 120 Claude calls. It frees up over the next 24 hours.');
  end if;
  if (select count(*) >= 200 or coalesce(sum(cost_usd), 0) >= 5 from public.ai_calls where created_at > now() - interval '1 day')
     or (select count(*) from public.ai_calls where created_at > now() - interval '1 day')
        + (select count(*) from public.proposals p where private.run_is_live(p)) >= 200 then
    perform private.fail('The app has reached its daily Claude limit. It frees up over the next 24 hours.');
  end if;
end $$;

-- ---------- sending ----------

-- Three changes: two sends at once cannot both take the last place under the daily limit, a new attempt starts
-- without the dates of the one before it, and an old unclear send has to be settled by a person first (settle_send).
create function public.begin_send(p_actor uuid, p_id uuid, p_delivery uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.proposals; d public.deliveries; a public.approvals; v_code text; v_message text; v_key integer;
begin
  v := private.own_proposal(p_actor, p_id);
  select * into d from public.deliveries where id = private.newest_delivery(p_id) for update;
  select * into a from public.approvals where id = d.approval_id;
  perform pg_advisory_xact_lock(hashtext('koya-email-limit'));

  if v.status in ('draft', 'in_review') or d.id is null or a.decision is distinct from 'approved' then
    v_code := 'not_approved';
    v_message := 'This proposal is not approved, so it was not sent.';
  elsif d.id <> p_delivery then
    v_code := 'changed'; v_message := 'There is a newer approved version. Reload the page and check the email again.';
  elsif v.status = 'sent' then
    v_code := 'already_sent'; v_message := 'This proposal was already sent.';
  elsif v.status = 'sending' and d.last_attempt_at > now() - interval '45 seconds' then
    v_code := 'in_progress'; v_message := 'This proposal is being sent right now. Wait a moment, then reload.';
  elsif private.fingerprint(private.snapshot(p_id)) <> a.content_hash then
    v_code := 'changed'; v_message := 'The proposal no longer matches the approved version, so it was not sent.';
  elsif not private.is_client(d.to_email, v.company_name) then
    v_code := 'client';
    v_message := format('%s at %s is not a saved client, so nothing was sent. Ask someone who manages clients to add them.',
      d.to_email, v.company_name);
  elsif d.pdf_path is null then
    v_code := 'pdf'; v_message := 'The PDF is not ready. Create it first.';
  elsif (select count(*) from public.events
         where type = 'email.attempt' and created_at > now() - interval '1 day') >= 25 then
    v_code := 'limit'; v_message := 'The app has reached its limit of 25 emails a day.';
  elsif d.outcome = 'unknown' and d.first_attempt_at < now() - interval '23 hours' then
    -- Resend forgets a send key after 24 hours, so a blind retry could then send twice.
    v_code := 'check_resend';
    v_message := 'An earlier attempt never reported back, and it is too old to retry safely. Check in Resend whether the email went out.';
  end if;

  if v_code is not null then
    if v_code <> 'in_progress' then
      perform private.log(p_id, p_actor, 'email.refused', v_message,
        jsonb_build_object('step', 'checks', 'code', v_code), 'error');
    end if;
    return jsonb_build_object('ok', false, 'code', v_code, 'message', v_message);
  end if;

  -- Same key while the outcome is unknown, so Resend sends it once at most. A new key only after a definite refusal or bounce.
  v_key := case when d.outcome is null or d.outcome = 'unknown' then d.key_no else d.key_no + 1 end;
  update public.deliveries
  set outcome = 'unknown', error = null, attempts = attempts + 1, key_no = v_key,
    first_attempt_at = case when v_key = key_no then coalesce(first_attempt_at, now()) else now() end,
    last_attempt_at = now(), resend_id = null, sent_at = null, delivered_at = null, complained_at = null, last_checked_at = null
  where id = d.id;
  update public.proposals set status = 'sending', updated_at = now() where id = p_id;
  perform private.log(p_id, p_actor, 'email.attempt', format('Started sending to %s', d.to_email),
    jsonb_build_object('attempt', d.attempts + 1));
  return jsonb_build_object('ok', true, 'key', private.send_key(d, v_key));
end $$;

-- An unclear send that is too old to retry: someone looked in Resend and says what happened. If it did not go out,
-- it counts as refused, so it can be sent again or edited first.
create function public.settle_send(p_actor uuid, p_id uuid, p_delivery uuid, p_went_out boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.deliveries;
begin
  perform private.own_proposal(p_actor, p_id);
  select * into d from public.deliveries where id = private.newest_delivery(p_id) for update;
  if d.id is distinct from p_delivery or d.outcome is distinct from 'unknown' then
    perform private.fail('This send has already been settled. Reload the page.');
  end if;
  if d.first_attempt_at >= now() - interval '23 hours' then
    perform private.fail('Choose Finish sending instead. It is safe, and records the send for you.');
  end if;
  if p_went_out then
    update public.deliveries set outcome = 'sent', error = null, sent_at = last_attempt_at where id = d.id;
    update public.proposals set status = 'sent', updated_at = now() where id = p_id;
    perform private.log(p_id, p_actor, 'email.marked_sent', format('Marked as sent to %s after a check in Resend', d.to_email));
  else
    update public.deliveries set outcome = 'rejected', error = 'The last attempt never went out. Send it again, or edit it first.' where id = d.id;
    update public.proposals set status = 'delivery_failed', updated_at = now() where id = p_id;
    perform private.log(p_id, p_actor, 'email.marked_not_sent', format('Marked as not sent to %s after a check in Resend', d.to_email));
  end if;
end $$;

-- ---------- only the server may call these ----------

-- Supabase opens new functions in this schema to browsers, so this is repeated in every migration.
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
revoke all on all functions in schema private from anon;
revoke all on all functions in schema private from public;
grant execute on function private.my_role() to authenticated;
grant execute on function private.can_see(uuid) to authenticated;
grant execute on all functions in schema private to service_role;
grant execute on function private.i_can(text) to authenticated;
