-- Every change to the data goes through a function here. See 0001 for how access works.

-- Set when an approver asks for changes, cleared when it is sent for approval again.
alter table public.proposals add column returned_at timestamptz;

-- Taking away someone's role also ends their access to their own proposals.
create or replace function private.can_see(p_proposal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.my_role() is not null and exists (
    select 1 from public.proposals p
    where p.id = p_proposal
      and (p.owner_id = (select auth.uid()) or private.my_role() = 'approver')
  )
$$;
alter policy "own proposals, or all for approvers" on public.proposals
  using ((select private.my_role()) = 'approver'
    or ((select private.my_role()) is not null and owner_id = (select auth.uid())));
alter policy "own calls, or all for approvers" on public.ai_calls
  using ((select private.my_role()) = 'approver'
    or ((select private.my_role()) is not null and actor_id = (select auth.uid())));

-- ---------- helpers ----------

create function private.fail(p_message text) returns void
language plpgsql set search_path = '' as $$
begin
  raise exception using errcode = 'KOYA1', message = p_message;
end $$;

create function private.log(
  p_proposal uuid, p_actor uuid, p_type text, p_summary text,
  p_detail jsonb default '{}'::jsonb, p_level text default 'info'
) returns void language sql set search_path = '' as $$
  insert into public.events (proposal_id, actor_id, type, summary, detail, level)
  values (p_proposal, p_actor, p_type, p_summary, coalesce(p_detail, '{}'::jsonb), p_level)
$$;

create function private.need_role(p_actor uuid, p_role text) returns public.profiles
language plpgsql set search_path = '' as $$
declare v public.profiles;
begin
  select * into v from public.profiles where id = p_actor;
  if not found then perform private.fail('Your account is not set up for this app.'); end if;
  if v.role is null then perform private.fail('Your account has no role yet. Ask whoever runs the app.'); end if;
  if v.role <> p_role then
    perform private.fail(case p_role
      when 'approver' then 'Only an approver can do this.'
      else 'Only a salesperson can do this.' end);
  end if;
  return v;
end $$;

-- Locks the proposal and checks the person owns it.
create function private.own_proposal(p_actor uuid, p_id uuid) returns public.proposals
language plpgsql set search_path = '' as $$
declare v public.proposals;
begin
  perform private.need_role(p_actor, 'salesperson');
  select * into v from public.proposals where id = p_id for update;
  if not found or v.owner_id <> p_actor then
    perform private.fail('This proposal does not exist, or it belongs to someone else.');
  end if;
  return v;
end $$;

create function private.run_is_live(p public.proposals) returns boolean
language sql stable set search_path = '' as $$
  select p.run_id is not null and p.run_started_at > now() - interval '4 minutes'
$$;

-- As above, and the content can be changed right now.
create function private.editable_proposal(p_actor uuid, p_id uuid) returns public.proposals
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
    perform private.fail('Claude is writing this proposal. Wait for it to finish.');
  end if;
  return v;
end $$;

create function private.hash_inputs(p_id uuid) returns text
language sql stable set search_path = '' as $$
  select encode(sha256(convert_to(
    p.intake::text || coalesce((
      select string_agg(m.id::text, ',' order by m.id)
      from public.materials m where m.proposal_id = p.id), ''), 'UTF8')), 'hex')
  from public.proposals p where p.id = p_id
$$;

create function private.newest_delivery(p_id uuid) returns uuid
language sql stable set search_path = '' as $$
  select id from public.deliveries where proposal_id = p_id order by created_at desc, id desc limit 1
$$;

-- One key per attempt that could reach the client. Resend sends a key once at most, and
-- the email carries it as a tag, so a later report can be matched to its attempt.
create function private.send_key(d public.deliveries, p_no integer) returns text
language sql immutable set search_path = '' as $$
  select format('proposal-%s-%s', d.id, p_no)
$$;

create function private.touch(p_id uuid) returns void
language sql set search_path = '' as $$
  update public.proposals
  set revision = revision + 1, inputs_hash = private.hash_inputs(p_id), updated_at = now()
  where id = p_id
$$;

create function private.snapshot(p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'intake', p.intake,
    'sections', coalesce((
      select jsonb_object_agg(c.section, c.content)
      from public.current_sections c where c.proposal_id = p.id), '{}'::jsonb))
  from public.proposals p where p.id = p_id
$$;

create function private.fingerprint(p jsonb) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p::text, 'UTF8')), 'hex')
$$;

create function private.blank(p_intake jsonb, p_key text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(btrim(p_intake ->> p_key), '') = ''
$$;

-- ---------- accounts ----------

-- Accounts are made by hand in Supabase and start with no role. Roles are given with
-- SQL (see README), and there is no way to change one from inside the app.
create function private.new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email,
    coalesce(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), split_part(new.email, '@', 1)));
  return new;
end $$;
create trigger on_new_user after insert on auth.users
  for each row execute function private.new_user();

-- ---------- inputs ----------

create function public.create_proposal(p_actor uuid, p_intake jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform private.need_role(p_actor, 'salesperson');
  if (select count(*) from public.proposals
      where owner_id = p_actor and created_at > now() - interval '1 day') >= 50 then
    perform private.fail('You have reached 50 new proposals today. Try again tomorrow.');
  end if;
  insert into public.proposals (owner_id, intake) values (p_actor, p_intake) returning id into v_id;
  update public.proposals set inputs_hash = private.hash_inputs(v_id) where id = v_id;
  perform private.log(v_id, p_actor, 'proposal.created', 'Created the proposal');
  return v_id;
end $$;

create function public.update_intake(p_actor uuid, p_id uuid, p_intake jsonb, p_revision integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.proposals; v_changed text[];
begin
  v := private.editable_proposal(p_actor, p_id);
  if v.revision <> p_revision then
    perform private.fail('This proposal changed in another tab. Reload the page, then make your change again.');
  end if;
  select array_agg(k order by k) into v_changed
  from jsonb_object_keys(p_intake) k where p_intake ->> k is distinct from v.intake ->> k;
  if v_changed is null then return; end if;
  update public.proposals set intake = p_intake where id = p_id;
  perform private.touch(p_id);
  perform private.log(p_id, p_actor, 'inputs.changed', 'Changed the inputs',
    jsonb_build_object('fields', to_jsonb(v_changed)));
end $$;

create function public.add_material(
  p_actor uuid, p_id uuid, p_material uuid, p_kind text, p_name text,
  p_size integer, p_content text, p_path text
) returns void language plpgsql security definer set search_path = '' as $$
declare v_total bigint;
begin
  perform private.editable_proposal(p_actor, p_id);
  if (select count(*) from public.materials where proposal_id = p_id) >= 5 then
    perform private.fail('A proposal can have up to 5 pieces of supporting material.');
  end if;
  select coalesce(sum(length(content)), 0) + length(p_content) into v_total
  from public.materials where proposal_id = p_id;
  if v_total > 60000 then
    perform private.fail(format(
      'Supporting material would total %s characters. The limit is 60,000, so shorten it or remove another piece.',
      to_char(v_total, 'FM999,999,999')));
  end if;
  insert into public.materials (id, proposal_id, kind, name, size_bytes, content, storage_path, added_by)
  values (p_material, p_id, p_kind, p_name, p_size, p_content, p_path, p_actor);
  perform private.touch(p_id);
  perform private.log(p_id, p_actor, 'material.added', format('Added supporting material "%s"', p_name),
    jsonb_build_object('kind', p_kind, 'characters', length(p_content)));
end $$;

create function public.remove_material(p_actor uuid, p_id uuid, p_material uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v public.materials;
begin
  perform private.editable_proposal(p_actor, p_id);
  delete from public.materials where id = p_material and proposal_id = p_id returning * into v;
  if not found then perform private.fail('That material is already gone. Reload the page.'); end if;
  perform private.touch(p_id);
  perform private.log(p_id, p_actor, 'material.removed', format('Removed supporting material "%s"', v.name));
  return v.storage_path;
end $$;

-- ---------- Claude runs ----------

create function public.begin_run(p_actor uuid, p_id uuid, p_kind text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v public.proposals; v_run uuid := gen_random_uuid();
begin
  v := private.editable_proposal(p_actor, p_id);
  if private.blank(v.intake, 'client_name') or private.blank(v.intake, 'company_name')
     or private.blank(v.intake, 'client_email') or private.blank(v.intake, 'client_needs_summary') then
    perform private.fail('Add the client name, email, company and a summary of their needs first.');
  end if;
  if (select count(*) from public.ai_calls
      where actor_id = p_actor and created_at > now() - interval '1 day') >= 60 then
    perform private.fail('You have reached today''s limit of 60 Claude calls. It frees up over the next 24 hours.');
  end if;
  if (select count(*) >= 200 or coalesce(sum(cost_usd), 0) >= 5 from public.ai_calls
      where created_at > now() - interval '1 day') then
    perform private.fail('The app has reached its daily Claude limit. It frees up over the next 24 hours.');
  end if;
  update public.proposals
  set run_id = v_run, run_kind = p_kind, run_started_at = now(), last_error = null
  where id = p_id;
  return v_run;
end $$;

create function private.live_run(p_actor uuid, p_id uuid, p_run uuid) returns public.proposals
language plpgsql set search_path = '' as $$
declare v public.proposals;
begin
  v := private.own_proposal(p_actor, p_id);
  if v.run_id is distinct from p_run then
    perform private.fail('This run was replaced by a newer one, so its text was not saved.');
  end if;
  return v;
end $$;

create function public.save_run(p_actor uuid, p_id uuid, p_run uuid, p_sections jsonb, p_instruction text)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.proposals; s record; v_source text;
begin
  v := private.live_run(p_actor, p_id, p_run);
  v_source := case when v.run_kind = 'draft' then 'draft' else 'regenerate' end;
  if v_source = 'regenerate' and (
    (select count(*) from jsonb_object_keys(p_sections)) <> 1
    or not p_sections ? v.run_kind) then
    perform private.fail('Claude returned a different section from the one you asked for. Nothing was changed.');
  end if;
  for s in select key, value from jsonb_each_text(p_sections) loop
    insert into public.section_versions
      (proposal_id, section, version, content, author_kind, author_id, source, instruction, inputs_hash)
    select p_id, s.key, coalesce(max(version), 0) + 1, s.value, 'claude', p_actor, v_source,
      nullif(btrim(p_instruction), ''), v.inputs_hash
    from public.section_versions where proposal_id = p_id and section = s.key;
  end loop;
  update public.proposals
  set run_id = null, run_kind = null, run_started_at = null, last_error = null where id = p_id;
  perform private.touch(p_id);
  perform private.log(p_id, p_actor, 'claude.' || v_source,
    case when v_source = 'draft' then 'Claude wrote the full draft'
         else format('Claude rewrote %s', replace(v.run_kind, '_', ' ')) end,
    jsonb_build_object('instruction', nullif(btrim(p_instruction), '')));
end $$;

-- Ends a run that did not produce text. The inputs and existing sections stay as they were.
create function public.fail_run(p_actor uuid, p_id uuid, p_run uuid, p_step text, p_error text, p_raw text)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.proposals;
begin
  v := private.live_run(p_actor, p_id, p_run);
  update public.proposals
  set run_id = null, run_kind = null, run_started_at = null,
    last_error = jsonb_build_object('step', p_step, 'kind', v.run_kind, 'message', p_error, 'at', now())
  where id = p_id;
  perform private.log(p_id, p_actor, 'claude.failed', p_error,
    jsonb_build_object('step', p_step, 'kind', v.run_kind, 'raw', left(p_raw, 500)), 'error');
end $$;

-- Ends a run that wrote nothing on purpose: the notes need answers first, or only the
-- check was asked for. Not a failure.
create function public.pause_run(p_actor uuid, p_id uuid, p_run uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.proposals;
begin
  v := private.live_run(p_actor, p_id, p_run);
  update public.proposals set run_id = null, run_kind = null, run_started_at = null where id = p_id;
  if v.run_kind = 'check' then
    perform private.log(p_id, p_actor, 'check.done', 'Checked the inputs');
  else
    perform private.log(p_id, p_actor, 'check.questions', 'The input check found questions to answer first');
  end if;
end $$;

create function public.save_check(p_actor uuid, p_id uuid, p_run uuid, p_check jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.proposals;
begin
  v := private.live_run(p_actor, p_id, p_run);
  update public.proposals
  set input_check = p_check || jsonb_build_object('inputs_hash', v.inputs_hash, 'at', now())
  where id = p_id;
end $$;

create function public.log_ai_call(
  p_actor uuid, p_id uuid, p_purpose text, p_model text, p_in integer, p_out integer,
  p_cost numeric, p_ok boolean, p_error text, p_ms integer
) returns void language sql security definer set search_path = '' as $$
  insert into public.ai_calls
    (actor_id, proposal_id, purpose, model, input_tokens, output_tokens, cost_usd, ok, error, duration_ms)
  values (p_actor, p_id, p_purpose, p_model, p_in, p_out, p_cost, p_ok, left(p_error, 500), p_ms)
$$;

-- ---------- sections ----------

create function private.add_version(
  p_actor uuid, p_id uuid, p_section text, p_base integer, p_content text, p_source text, p_note text
) returns void language plpgsql set search_path = '' as $$
declare v public.proposals; v_now integer;
begin
  v := private.editable_proposal(p_actor, p_id);
  select max(version) into v_now from public.section_versions
  where proposal_id = p_id and section = p_section;
  if v_now is null then perform private.fail('Generate the proposal first.'); end if;
  if v_now <> p_base then
    perform private.fail('This section changed since you opened it. Copy your text, reload the page and try again.');
  end if;
  insert into public.section_versions
    (proposal_id, section, version, content, author_kind, author_id, source, inputs_hash)
  values (p_id, p_section, v_now + 1, p_content, 'person', p_actor, p_source, v.inputs_hash);
  perform private.touch(p_id);
  perform private.log(p_id, p_actor, 'section.' || p_source, p_note,
    jsonb_build_object('section', p_section, 'version', v_now + 1));
end $$;

create function public.edit_section(p_actor uuid, p_id uuid, p_section text, p_base integer, p_content text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(btrim(p_content), '') = '' then perform private.fail('A section cannot be empty.'); end if;
  perform private.add_version(p_actor, p_id, p_section, p_base, btrim(p_content), 'edit',
    format('Edited %s', replace(p_section, '_', ' ')));
end $$;

create function public.restore_section(p_actor uuid, p_id uuid, p_section text, p_base integer, p_version integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v_content text;
begin
  select content into v_content from public.section_versions
  where proposal_id = p_id and section = p_section and version = p_version;
  if not found then perform private.fail('That version does not exist.'); end if;
  perform private.add_version(p_actor, p_id, p_section, p_base, v_content, 'restore',
    format('Restored version %s of %s', p_version, replace(p_section, '_', ' ')));
end $$;

-- ---------- approval ----------

create function public.submit_proposal(p_actor uuid, p_id uuid, p_revision integer, p_warnings integer)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.proposals; v_missing text[];
begin
  v := private.editable_proposal(p_actor, p_id);
  if v.revision <> p_revision then
    perform private.fail('This proposal changed since you opened it. Reload the page and check it again.');
  end if;
  select array_agg(label order by ord) into v_missing from (values
    (1, 'client_name', 'client name'), (2, 'client_email', 'client email'),
    (3, 'company_name', 'company'), (4, 'date_of_call', 'date of call'),
    (5, 'salesperson_name', 'salesperson'), (6, 'client_needs_summary', 'client needs'),
    (7, 'project_scope', 'project scope'), (8, 'goals_and_objectives', 'goals'),
    (9, 'recommended_services', 'services or deliverables'),
    (10, 'proposed_timeline', 'timeline'), (11, 'estimated_pricing', 'pricing')
  ) f (ord, key, label) where private.blank(v.intake, f.key);
  if v_missing is not null then
    perform private.fail('Still to confirm: ' || array_to_string(v_missing, ', ') || '. Fill these in before sending it for approval.');
  end if;
  if (select count(*) from public.current_sections where proposal_id = p_id) <> 6 then
    perform private.fail('Generate all six sections first.');
  end if;
  update public.proposals set status = 'in_review', submitted_at = now(), returned_at = null, updated_at = now() where id = p_id;
  perform private.log(p_id, p_actor, 'approval.requested', 'Sent for approval',
    jsonb_build_object('revision', v.revision, 'warnings_checked', p_warnings));
end $$;

create function public.withdraw_proposal(p_actor uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.proposals;
begin
  v := private.own_proposal(p_actor, p_id);
  if v.status <> 'in_review' then
    perform private.fail('The approver has already decided. Reload the page to see the decision.');
  end if;
  update public.proposals set status = 'draft', submitted_at = null, updated_at = now() where id = p_id;
  perform private.log(p_id, p_actor, 'approval.withdrawn', 'Withdrew it from approval');
end $$;

create function public.decide_proposal(
  p_actor uuid, p_id uuid, p_revision integer, p_decision text, p_comment text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v public.proposals; v_content jsonb; v_approval uuid; v_delivery uuid; v_last record;
begin
  perform private.need_role(p_actor, 'approver');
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
  else
    update public.proposals set status = 'draft', submitted_at = null, returned_at = now(), updated_at = now() where id = p_id;
    perform private.log(p_id, p_actor, 'approval.changes_requested', 'Asked for changes',
      jsonb_build_object('revision', v.revision, 'comment', btrim(p_comment)));
  end if;
  return v_delivery;
end $$;

-- The only way back to a draft after approval. The old approval no longer counts.
create function public.reopen_proposal(p_actor uuid, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.proposals; d public.deliveries;
begin
  v := private.own_proposal(p_actor, p_id);
  if v.status = 'draft' then return; end if;
  if v.status = 'in_review' then perform private.fail('Withdraw it from approval first.'); end if;
  select * into d from public.deliveries where id = private.newest_delivery(p_id);
  if v.status = 'sending' or d.outcome = 'unknown' then
    perform private.fail('An email may already be on its way. Finish or retry that send before editing.');
  end if;
  update public.proposals
  set status = 'draft', submitted_at = null, revision = revision + 1, updated_at = now() where id = p_id;
  perform private.log(p_id, p_actor, 'proposal.reopened',
    case when v.status = 'sent' then 'Started a new version after sending. It needs approval again'
         else 'Reopened for editing. The approval was removed' end);
end $$;

-- ---------- delivery ----------

create function public.set_pdf(p_delivery uuid, p_actor uuid, p_path text, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.deliveries;
begin
  update public.deliveries set pdf_path = coalesce(p_path, pdf_path), pdf_error = p_error
  where id = p_delivery returning * into d;
  if not found then perform private.fail('This delivery does not exist.'); end if;
  if p_error is null then
    perform private.log(d.proposal_id, p_actor, 'pdf.created', 'Created the PDF');
  else
    perform private.log(d.proposal_id, p_actor, 'pdf.failed', 'The PDF could not be created',
      jsonb_build_object('step', 'pdf', 'raw', left(p_error, 500)), 'error');
  end if;
end $$;

-- Every check that decides whether an email may go out, then the "unknown" record.
-- Refusals are returned, not raised, so that they are kept in the log.
create function public.begin_send(p_actor uuid, p_id uuid, p_delivery uuid, p_force boolean)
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
  elsif not exists (select 1 from public.allowed_recipients where email = d.to_email) then
    v_code := 'recipient';
    v_message := format('%s is not on the allowed recipients list. Ask an approver to add it in Settings.', d.to_email);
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

-- Saves how a send ended. A saved "sent" is never replaced by a slower attempt that
-- got no clear answer. The proposal is locked first, in the same order as begin_send.
create function public.finish_send(p_actor uuid, p_delivery uuid, p_outcome text, p_resend_id text, p_error text, p_raw text)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.deliveries;
begin
  perform 1 from public.proposals
  where id = (select proposal_id from public.deliveries where id = p_delivery) for update;
  select * into d from public.deliveries where id = p_delivery for update;
  if not found then perform private.fail('This delivery does not exist.'); end if;
  if d.outcome in ('sent', 'bounced') and p_outcome <> 'sent' then return; end if;
  if d.outcome = 'bounced' then return; end if;
  update public.deliveries
  set outcome = p_outcome, error = p_error, resend_id = coalesce(p_resend_id, resend_id),
    sent_at = case when p_outcome = 'sent' then coalesce(sent_at, now()) else sent_at end
  where id = p_delivery;
  update public.proposals
  set status = case when p_outcome = 'sent' then 'sent' else 'delivery_failed' end, updated_at = now()
  where id = d.proposal_id and status in ('sending', 'delivery_failed', 'sent')
    and p_delivery = private.newest_delivery(d.proposal_id);
  if p_outcome = 'sent' then
    if d.outcome is distinct from 'sent' then
      perform private.log(d.proposal_id, p_actor, 'email.sent', format('Sent the proposal to %s', d.to_email),
        jsonb_build_object('resend_id', p_resend_id));
    end if;
  else
    perform private.log(d.proposal_id, p_actor, 'email.failed', p_error,
      jsonb_build_object('step', 'email', 'outcome', p_outcome, 'raw', left(p_raw, 500)), 'error');
  end if;
end $$;

-- For an unfinished send that is too old to retry, when someone finds in Resend that it did go out.
create function public.mark_sent(p_actor uuid, p_id uuid, p_delivery uuid) returns void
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
  update public.deliveries set outcome = 'sent', error = null, sent_at = last_attempt_at where id = d.id;
  update public.proposals set status = 'sent', updated_at = now() where id = p_id;
  perform private.log(p_id, p_actor, 'email.marked_sent', format('Marked as sent to %s after a check in Resend', d.to_email));
end $$;

-- What Resend reports after accepting the email. 'unknown' means it is not one of ours,
-- such as an alert. 'repeat' means this report was already handled, so nobody is alerted
-- twice. Every client email is tagged with its send key, so a report also settles a send
-- that went out but was never recorded.
create function public.record_email_event(
  p_resend_id text, p_key text, p_type text, p_webhook_id text, p_reason text
) returns text language plpgsql security definer set search_path = '' as $$
declare
  d public.deliveries; v_id uuid; v_bad boolean := p_type in ('bounced', 'failed', 'complained', 'suppressed');
begin
  select id into v_id from public.deliveries where resend_id = p_resend_id;
  if v_id is null then
    select x.id into v_id from public.deliveries x
    where x.outcome = 'unknown' and private.send_key(x, x.key_no) = p_key;
  end if;
  if v_id is null then return 'unknown'; end if;
  perform 1 from public.proposals
  where id = (select proposal_id from public.deliveries where id = v_id) for update;
  select * into d from public.deliveries where id = v_id for update;
  if exists (select 1 from public.events where detail ->> 'webhook_id' = p_webhook_id) then return 'repeat'; end if;

  if d.outcome = 'unknown' and (not v_bad or p_type = 'complained') then
    update public.deliveries set outcome = 'sent', error = null, resend_id = p_resend_id,
      sent_at = coalesce(sent_at, last_attempt_at) where id = d.id;
    update public.proposals set status = 'sent', updated_at = now()
    where id = d.proposal_id and status in ('sending', 'delivery_failed') and d.id = private.newest_delivery(d.proposal_id);
    perform private.log(d.proposal_id, null, 'email.sent',
      format('Resend confirmed that the proposal went out to %s', d.to_email), jsonb_build_object('resend_id', p_resend_id));
  end if;

  if p_type = 'delivered' then
    update public.deliveries set delivered_at = coalesce(delivered_at, now()) where id = d.id;
  elsif v_bad and p_type <> 'complained' then
    update public.deliveries set outcome = 'bounced', resend_id = p_resend_id,
      error = coalesce(p_reason, 'The email could not be delivered.') where id = d.id;
    -- A late bounce of an older version says nothing about the newer one.
    update public.proposals set status = 'delivery_failed', updated_at = now()
    where id = d.proposal_id and status in ('sent', 'sending') and d.id = private.newest_delivery(d.proposal_id);
  end if;
  perform private.log(d.proposal_id, null, 'email.' || p_type,
    case p_type
      when 'delivered' then format('Delivered to %s', d.to_email)
      when 'bounced' then format('Bounced: %s could not receive it', d.to_email)
      when 'complained' then format('%s marked it as spam', d.to_email)
      when 'delivery_delayed' then format('Delivery to %s is delayed', d.to_email)
      else format('Resend could not deliver to %s', d.to_email) end,
    jsonb_build_object('step', 'email', 'webhook_id', p_webhook_id, 'raw', left(p_reason, 500)),
    case when v_bad then 'error' else 'info' end);
  return 'recorded';
end $$;

create function public.set_link(p_actor uuid, p_delivery uuid, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.deliveries; v_role text; v_owner uuid;
begin
  select * into d from public.deliveries where id = p_delivery for update;
  if not found then perform private.fail('This delivery does not exist.'); end if;
  select role into v_role from public.profiles where id = p_actor;
  select owner_id into v_owner from public.proposals where id = d.proposal_id;
  if v_role is distinct from 'approver' and v_owner <> p_actor then
    perform private.fail('This proposal belongs to someone else.');
  end if;
  update public.deliveries set link_enabled = p_enabled where id = p_delivery;
  perform private.log(d.proposal_id, p_actor, 'link.changed',
    case when p_enabled then 'Turned the client link on' else 'Turned the client link off' end);
end $$;

-- What a client sees at the private link: only once a send has been attempted.
create function public.client_page(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('content', a.content, 'approved_at', a.decided_at, 'pdf_path', d.pdf_path)
  from public.deliveries d join public.approvals a on a.id = d.approval_id
  where d.token = p_token and d.link_enabled and d.first_attempt_at is not null
$$;

create function public.log_note(p_id uuid, p_actor uuid, p_type text, p_summary text, p_detail jsonb, p_level text)
returns void language sql security definer set search_path = '' as $$
  select private.log(p_id, p_actor, p_type, p_summary, p_detail, p_level)
$$;

-- ---------- settings ----------

create function public.add_recipient(p_actor uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(btrim(p_email));
begin
  perform private.need_role(p_actor, 'approver');
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    perform private.fail('Enter a full email address, such as ada@example.com.');
  end if;
  if (select count(*) from public.allowed_recipients) >= 50 then
    perform private.fail('The list holds up to 50 addresses. Remove one first.');
  end if;
  insert into public.allowed_recipients (email, added_by) values (v_email, p_actor) on conflict do nothing;
  if not found then perform private.fail(format('%s is already on the list.', v_email)); end if;
  perform private.log(null, p_actor, 'settings.recipient_added', format('Allowed emails to %s', v_email));
end $$;

create function public.remove_recipient(p_actor uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_role(p_actor, 'approver');
  delete from public.allowed_recipients where email = lower(btrim(p_email));
  if not found then perform private.fail('That address is already off the list.'); end if;
  perform private.log(null, p_actor, 'settings.recipient_removed',
    format('Stopped emails to %s', lower(btrim(p_email))));
end $$;

create function public.set_drill(p_actor uuid, p_step text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need_role(p_actor, 'approver');
  if p_on then
    insert into public.failure_drills (step, set_by) values (p_step, p_actor) on conflict do nothing;
    perform private.log(null, p_actor, 'settings.drill', format('Set the next %s step to fail once', p_step));
  else
    delete from public.failure_drills where step = p_step;
  end if;
end $$;

create function public.take_drill(p_step text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.failure_drills where step = p_step;
  return found;
end $$;

-- ---------- only the server may call these ----------

revoke all on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
revoke all on function private.new_user() from public;
revoke all on all functions in schema private from anon;
revoke all on all functions in schema private from public;
grant execute on function private.my_role() to authenticated;
grant execute on function private.can_see(uuid) to authenticated;
grant execute on all functions in schema private to service_role;

