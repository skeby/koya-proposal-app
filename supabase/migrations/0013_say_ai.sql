-- The app says "AI" and never names the model, so another one can take over without changing what people read.
-- Which model answered each call stays in ai_calls, which only whoever runs the app can read, in Supabase.
-- Run 0013, 0014 and 0015 in that order, just before the code that expects them goes live. In between, the old pages show a person's name
-- on text the AI wrote, and a failure drill for the AI cannot be switched on. Nothing is lost.

-- ---------- what is stored ----------

alter table public.section_versions drop constraint section_versions_author_kind_check;
update public.section_versions set author_kind = 'ai' where author_kind = 'claude';
alter table public.section_versions add constraint section_versions_author_kind_check check (author_kind in ('ai', 'person'));

alter table public.failure_drills drop constraint failure_drills_step_check;
update public.failure_drills set step = 'ai' where step = 'claude';
alter table public.failure_drills add constraint failure_drills_step_check check (step in ('ai', 'approval', 'pdf', 'email', 'logging'));

-- The log keeps every entry, with who and when. Only the name in the app's own words changes, never what a person typed.
update public.events set
  type = regexp_replace(type, '^claude\.', 'ai.'),
  summary = replace(replace(regexp_replace(summary, '(^|\. )Claude', '\1The AI'), 'next claude step', 'next AI step'), 'Claude', 'AI'),
  detail = case when detail ->> 'step' = 'claude' then jsonb_set(detail, '{step}', '"ai"') else detail end
where type like 'claude.%' or detail ->> 'step' = 'claude' or (type in ('settings.drill', 'fill.failed', 'check.skipped') and summary ilike '%claude%');
update public.proposals set last_error = jsonb_set(jsonb_set(last_error, '{step}', '"ai"'), '{message}',
  to_jsonb(replace(regexp_replace(last_error ->> 'message', '^Claude', 'The AI'), 'Claude', 'AI')))
where last_error ->> 'step' = 'claude';

-- ---------- who can read which model it was ----------

-- The pages only add up what the calls cost.
revoke select on public.ai_calls from authenticated;
grant select (id, proposal_id, actor_id, purpose, cost_usd, ok, duration_ms, created_at) on public.ai_calls to authenticated;

-- ---------- the functions that write or say it ----------
-- As before, except for the words.

create or replace function private.check_ai_limits(p_actor uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('koya-ai-limits'));
  if (select count(*) from public.ai_calls where actor_id = p_actor and created_at > now() - interval '1 day')
     + (select count(*) from public.proposals p where p.owner_id = p_actor and private.run_is_live(p)) >= 120 then
    perform private.fail('You have reached today''s limit of 120 AI calls. It frees up over the next 24 hours.');
  end if;
  if (select count(*) >= 200 or coalesce(sum(cost_usd), 0) >= 5 from public.ai_calls where created_at > now() - interval '1 day')
     or (select count(*) from public.ai_calls where created_at > now() - interval '1 day')
        + (select count(*) from public.proposals p where private.run_is_live(p)) >= 200 then
    perform private.fail('The app has reached its daily AI limit. It frees up over the next 24 hours.');
  end if;
end $$;

create or replace function private.editable_proposal(p_actor uuid, p_id uuid) returns public.proposals
language plpgsql set search_path = '' as $$
declare v public.proposals;
begin
  v := private.own_proposal(p_actor, p_id);
  if v.status = 'in_review' then
    perform private.fail('This proposal is with the approver. Withdraw it to make changes.');
  elsif v.status <> 'draft' then
    perform private.fail('Choose Edit proposal first. That removes the approval.');
  end if;
  if private.run_is_live(v) then
    perform private.fail('This proposal is being written. Wait for that to finish.');
  end if;
  return v;
end $$;

create or replace function public.delete_proposal(p_actor uuid, p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v public.proposals; v_kept jsonb;
begin
  -- The lock makes an approval or a send that is happening now finish first.
  select * into v from public.proposals where id = p_id for update;
  if not found then perform private.fail('This proposal does not exist. It may have been deleted already.'); end if;
  perform private.need(p_actor, case when v.owner_id = p_actor then 'write_proposals' else 'delete_proposals' end);
  if exists (select 1 from public.deliveries where proposal_id = p_id and first_attempt_at is not null) then
    perform private.fail('This proposal was sent, or a send was started, so it is kept as a record. Its link can be turned off on the Email page.');
  end if;
  if private.run_is_live(v) then
    perform private.fail('This proposal is being written. Wait for that to finish, then delete it.');
  end if;

  -- Its entries in the log stay, with the company's name in place of the link.
  v_kept := jsonb_build_object('company', v.company_name, 'owner_id', v.owner_id);
  update public.events set detail = detail || v_kept, proposal_id = null where proposal_id = p_id;
  delete from public.proposals where id = p_id;
  perform private.log(null, p_actor, 'proposal.deleted',
    format('Deleted the proposal for %s. It was %s and had never been sent', v.company_name,
      case v.status when 'in_review' then 'waiting for approval' when 'approved' then 'approved' else 'a draft' end), v_kept);
  return v.company_name;
end $$;

create or replace function public.fail_run(p_actor uuid, p_id uuid, p_run uuid, p_step text, p_error text, p_raw text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.proposals;
begin
  v := private.live_run(p_actor, p_id, p_run);
  update public.proposals
  set run_id = null, run_kind = null, run_started_at = null,
    last_error = jsonb_build_object('step', p_step, 'kind', v.run_kind, 'message', p_error, 'at', now())
  where id = p_id;
  perform private.log(p_id, p_actor, 'ai.failed', p_error,
    jsonb_build_object('step', p_step, 'kind', v.run_kind, 'raw', left(p_raw, 500)), 'error');
end $$;

create or replace function public.finish_fill(p_actor uuid, p_call bigint, p_in integer, p_out integer, p_cost numeric, p_ok boolean, p_error text, p_raw text, p_ms integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.ai_calls
  set input_tokens = p_in, output_tokens = p_out, cost_usd = p_cost, ok = p_ok, error = left(p_raw, 500), duration_ms = p_ms
  where id = p_call and actor_id = p_actor and purpose = 'fill' and error = 'did not finish';
  if not found then return; end if;
  if not p_ok then
    perform private.log(null, p_actor, 'fill.failed', format('Filling the form from notes failed. %s', p_error),
      jsonb_build_object('step', 'ai', 'raw', left(p_raw, 500)), 'error');
  end if;
end $$;

create or replace function public.save_run(p_actor uuid, p_id uuid, p_run uuid, p_sections jsonb, p_instruction text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.proposals; s record; v_source text;
begin
  v := private.live_run(p_actor, p_id, p_run);
  v_source := case when v.run_kind = 'draft' then 'draft' else 'regenerate' end;
  if v_source = 'regenerate' and (
    (select count(*) from jsonb_object_keys(p_sections)) <> 1
    or not p_sections ? v.run_kind) then
    perform private.fail('The AI returned a different section from the one you asked for. Nothing was changed.');
  end if;
  for s in select key, value from jsonb_each_text(p_sections) loop
    insert into public.section_versions
      (proposal_id, section, version, content, author_kind, author_id, source, instruction, inputs_hash)
    select p_id, s.key, coalesce(max(version), 0) + 1, s.value, 'ai', p_actor, v_source,
      nullif(btrim(p_instruction), ''), v.inputs_hash
    from public.section_versions where proposal_id = p_id and section = s.key;
  end loop;
  update public.proposals
  set run_id = null, run_kind = null, run_started_at = null, last_error = null where id = p_id;
  perform private.touch(p_id);
  perform private.log(p_id, p_actor, 'ai.' || v_source,
    case when v_source = 'draft' then 'The AI wrote the full draft'
         else format('The AI rewrote %s', replace(v.run_kind, '_', ' ')) end,
    jsonb_build_object('instruction', nullif(btrim(p_instruction), '')));
end $$;

create or replace function public.set_drill(p_actor uuid, p_step text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need(p_actor, 'run_drills');
  if p_on then
    insert into public.failure_drills (step, set_by) values (p_step, p_actor) on conflict do nothing;
    perform private.log(null, p_actor, 'settings.drill', format('Set the next %s step to fail once', case when p_step in ('ai', 'pdf') then upper(p_step) else p_step end));
  else
    delete from public.failure_drills where step = p_step;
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
