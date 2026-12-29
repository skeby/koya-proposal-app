-- Saved clients replace the list of allowed addresses. The app only emails a saved client.
-- A client is saved when an approver approves the first proposal for them, or by hand.

create table public.clients (
  id uuid primary key default gen_random_uuid(),
  client_name text not null check (btrim(client_name) <> '' and length(client_name) <= 120),
  company_name text not null check (btrim(company_name) <> '' and length(company_name) <= 160),
  email text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254),
  saved_by uuid not null references public.profiles (id),
  saved_at timestamptz not null default now()
);
-- One address can belong to several companies, but a company has it once.
create unique index clients_once on public.clients (email, lower(company_name));

alter table public.clients enable row level security;
create policy "team reads clients" on public.clients for select to authenticated
  using ((select private.my_role()) is not null);
revoke all on public.clients from anon, authenticated;
grant select on public.clients to authenticated;
grant all on public.clients to service_role;

-- Clients whose proposal was approved, and whose address was on the old list.
insert into public.clients (client_name, company_name, email, saved_by, saved_at)
select distinct on (p.client_email, lower(btrim(p.company_name)))
  btrim(p.client_name), btrim(p.company_name), p.client_email, a.decided_by, a.decided_at
from public.proposals p
join public.allowed_recipients r on r.email = p.client_email
join public.approvals a on a.proposal_id = p.id and a.decision = 'approved'
where p.status in ('approved', 'sending', 'sent', 'delivery_failed')
order by p.client_email, lower(btrim(p.company_name)), a.decided_at;

create function private.is_client(p_email text, p_company text) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.clients
    where email = lower(btrim(p_email)) and lower(company_name) = lower(btrim(p_company)));
$$;

-- True if the client is new. Saving one who is already there changes nothing.
create function private.save_client(p_actor uuid, p_name text, p_company text, p_email text, p_proposal uuid)
returns boolean language plpgsql set search_path = '' as $$
begin
  insert into public.clients (client_name, company_name, email, saved_by)
  values (btrim(p_name), btrim(p_company), lower(btrim(p_email)), p_actor)
  on conflict (email, lower(company_name)) do nothing;
  if not found then return false; end if;
  perform private.log(p_proposal, p_actor, 'client.saved',
    format('Saved %s at %s as a client. The app may email %s', btrim(p_name), btrim(p_company), lower(btrim(p_email))));
  return true;
end $$;

create function public.add_client(p_actor uuid, p_name text, p_company text, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need(p_actor, 'manage_clients');
  if coalesce(btrim(p_name), '') = '' or coalesce(btrim(p_company), '') = '' then
    perform private.fail('Enter the client''s name and company.');
  end if;
  if coalesce(lower(btrim(p_email)), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(btrim(p_email)) > 254 then
    perform private.fail('Enter a full email address, such as ada@example.com.');
  end if;
  if not private.save_client(p_actor, p_name, p_company, p_email, null) then
    perform private.fail(format('%s is already saved for %s.', lower(btrim(p_email)), btrim(p_company)));
  end if;
end $$;

-- Proposals keep their own copy of the client's details, so removing a client changes none of them.
create function public.remove_client(p_actor uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.clients;
begin
  perform private.need(p_actor, 'manage_clients');
  delete from public.clients where id = p_id returning * into c;
  if not found then perform private.fail('That client was already removed.'); end if;
  perform private.log(null, p_actor, 'client.removed',
    format('Removed %s at %s from the clients. The app may no longer email %s for them', c.client_name, c.company_name, c.email));
end $$;

-- As before, except that it asks for a permission, and the approver confirms a new client's address.
drop function public.decide_proposal(uuid, uuid, integer, text, text);
create function public.decide_proposal(
  p_actor uuid, p_id uuid, p_revision integer, p_decision text, p_comment text,
  p_save_client boolean default false
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v public.proposals; v_content jsonb; v_approval uuid; v_delivery uuid; v_last record;
begin
  perform private.need(p_actor, 'approve_proposals');
  select * into v from public.proposals where id = p_id for update;
  if not found then perform private.fail('This proposal does not exist.'); end if;
  if v.owner_id = p_actor then
    perform private.fail('You cannot approve your own proposal. Another approver has to decide.');
  end if;
  if v.status <> 'in_review' then
    select a.decision, pr.full_name into v_last from public.approvals a
      join public.profiles pr on pr.id = a.decided_by
      where a.proposal_id = p_id order by a.decided_at desc limit 1;
    if v_last.full_name is not null and v.status in ('approved', 'sending', 'sent', 'delivery_failed') then
      perform private.fail(format('%s already approved this proposal.', v_last.full_name));
    end if;
    perform private.fail('This proposal is no longer waiting for approval. It was decided or withdrawn.');
  end if;
  if v.revision <> p_revision then
    perform private.fail('This proposal changed since you opened it. Reload the page and read it again.');
  end if;
  if p_decision = 'changes_requested' and coalesce(btrim(p_comment), '') = '' then
    perform private.fail('Say what needs to change.');
  end if;
  -- A new client's address has to be confirmed by the approver, not only shown to them.
  if p_decision = 'approved' and not p_save_client and not private.is_client(v.client_email, v.company_name) then
    perform private.fail(format('%s at %s is a new client. Confirm that the app may email %s before you approve.',
      v.client_name, v.company_name, v.client_email));
  end if;

  v_content := private.snapshot(p_id);
  insert into public.approvals (proposal_id, revision, decision, comment, content, content_hash, decided_by)
  values (p_id, v.revision, p_decision, nullif(btrim(p_comment), ''), v_content,
    private.fingerprint(v_content), p_actor)
  returning id into v_approval;

  if p_decision = 'approved' then
    insert into public.deliveries (proposal_id, approval_id, token, to_email)
    values (p_id, v_approval,
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), v.client_email)
    returning id into v_delivery;
    update public.proposals set status = 'approved', updated_at = now() where id = p_id;
    perform private.log(p_id, p_actor, 'approval.approved', 'Approved the proposal',
      jsonb_build_object('revision', v.revision, 'comment', nullif(btrim(p_comment), '')));
    perform private.save_client(p_actor, v.client_name, v.company_name, v.client_email, p_id);
  else
    update public.proposals set status = 'draft', submitted_at = null, returned_at = now(), updated_at = now() where id = p_id;
    perform private.log(p_id, p_actor, 'approval.changes_requested', 'Asked for changes',
      jsonb_build_object('revision', v.revision, 'comment', btrim(p_comment)));
  end if;
  return v_delivery;
end $$;

-- As before, except that it looks for a saved client instead of an allowed address.
create or replace function public.begin_send(p_actor uuid, p_id uuid, p_delivery uuid, p_force boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v public.proposals; d public.deliveries; a public.approvals; v_code text; v_message text; v_key integer;
  v_old boolean;
begin
  v := private.own_proposal(p_actor, p_id);
  select * into d from public.deliveries where id = private.newest_delivery(p_id) for update;
  -- Resend forgets a send key after 24 hours, so a blind retry could then send twice.
  v_old := d.outcome = 'unknown' and d.first_attempt_at < now() - interval '23 hours';
  select * into a from public.approvals where id = d.approval_id;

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
  elsif v_old and not p_force then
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

  -- Same key while the outcome is unknown, so Resend sends it once at most. A new
  -- key only after a definite refusal or bounce, or when the attempt is too old to
  -- retry and someone checked in Resend that it never went out.
  v_key := case when d.outcome is null then d.key_no
                when d.outcome = 'unknown' and not v_old then d.key_no
                else d.key_no + 1 end;
  update public.deliveries
  set outcome = 'unknown', error = null, attempts = attempts + 1, key_no = v_key,
    first_attempt_at = case when v_key = key_no then coalesce(first_attempt_at, now()) else now() end,
    last_attempt_at = now(), resend_id = null
  where id = d.id;
  update public.proposals set status = 'sending', updated_at = now() where id = p_id;
  perform private.log(p_id, p_actor, 'email.attempt', format('Started sending to %s', d.to_email),
    jsonb_build_object('attempt', d.attempts + 1));
  return jsonb_build_object('ok', true, 'key', private.send_key(d, v_key));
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
