-- Fixes from the second review and the first live run, 28 December 2026.

-- When the client marked the email as spam, and when the app last asked Resend about it.
alter table public.deliveries add column complained_at timestamptz;
alter table public.deliveries add column last_checked_at timestamptz;

-- ---------- an old Claude error does not follow a proposal around ----------

-- Sending for approval ends any run that was cut off, and clears the last failure.
-- That also stops a very late run from writing into a proposal that is being read.
create or replace function public.submit_proposal(p_actor uuid, p_id uuid, p_revision integer, p_warnings integer)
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
  update public.proposals
  set status = 'in_review', submitted_at = now(), returned_at = null, updated_at = now(),
    run_id = null, run_kind = null, run_started_at = null, last_error = null
  where id = p_id;
  perform private.log(p_id, p_actor, 'approval.requested', 'Sent for approval',
    jsonb_build_object('revision', v.revision, 'warnings_checked', p_warnings));
end $$;

-- Writing the section by hand is one way to deal with a failed rewrite.
create or replace function private.add_version(
  p_actor uuid, p_id uuid, p_section text, p_base integer, p_content text, p_source text, p_note text
) returns void language plpgsql set search_path = '' as $$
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
  values (p_id, p_section, v_now + 1, p_content, 'person', p_actor, p_source, v.inputs_hash);
  update public.proposals set last_error = null where id = p_id;
  perform private.touch(p_id);
  perform private.log(p_id, p_actor, 'section.' || p_source, p_note,
    jsonb_build_object('section', p_section, 'version', v_now + 1));
end $$;

-- ---------- the PDF and the client link ----------

-- A send with no clear answer must be retried with the same file, or Resend would treat it as a new email.
create or replace function public.set_pdf(p_delivery uuid, p_actor uuid, p_path text, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.deliveries;
begin
  select * into d from public.deliveries where id = p_delivery for update;
  if not found then perform private.fail('This delivery does not exist.'); end if;
  if d.outcome = 'unknown' then
    perform private.fail('An email with this PDF may already be on its way. Finish that send first.');
  end if;
  update public.deliveries set pdf_path = coalesce(p_path, pdf_path), pdf_error = p_error where id = p_delivery;
  if p_error is null then
    perform private.log(d.proposal_id, p_actor, 'pdf.created', 'Created the PDF');
  else
    perform private.log(d.proposal_id, p_actor, 'pdf.failed', 'The PDF could not be created',
      jsonb_build_object('step', 'pdf', 'raw', left(p_error, 500)), 'error');
  end if;
end $$;

create or replace function public.set_link(p_actor uuid, p_delivery uuid, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.deliveries; v_role text; v_owner uuid;
begin
  select * into d from public.deliveries where id = p_delivery for update;
  if not found then perform private.fail('This delivery does not exist.'); end if;
  select role into v_role from public.profiles where id = p_actor;
  if v_role is null then perform private.fail('Your account has no role yet. Ask whoever runs the app.'); end if;
  select owner_id into v_owner from public.proposals where id = d.proposal_id;
  if v_role <> 'approver' and v_owner <> p_actor then
    perform private.fail('This proposal belongs to someone else.');
  end if;
  update public.deliveries set link_enabled = p_enabled where id = p_delivery;
  perform private.log(d.proposal_id, p_actor, 'link.changed',
    case when p_enabled then 'Turned the client link on' else 'Turned the client link off' end);
end $$;

-- ---------- what Resend reports ----------

-- The same news about the same email counts once, whether the app asked or Resend told it.
-- A spam complaint also means the email arrived.
create or replace function public.record_email_event(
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
  if exists (
    select 1 from public.events e where e.proposal_id = d.proposal_id and (
      e.detail ->> 'webhook_id' = p_webhook_id
      or (e.type = 'email.' || p_type and e.detail ->> 'resend_id' = p_resend_id))
  ) then return 'repeat'; end if;

  if d.outcome = 'unknown' and (not v_bad or p_type = 'complained') then
    update public.deliveries set outcome = 'sent', error = null, resend_id = p_resend_id,
      sent_at = coalesce(sent_at, last_attempt_at) where id = d.id;
    update public.proposals set status = 'sent', updated_at = now()
    where id = d.proposal_id and status in ('sending', 'delivery_failed') and d.id = private.newest_delivery(d.proposal_id);
    perform private.log(d.proposal_id, null, 'email.sent',
      format('Resend confirmed that the proposal went out to %s', d.to_email), jsonb_build_object('resend_id', p_resend_id));
  end if;

  if p_type in ('delivered', 'complained') then
    update public.deliveries
    set delivered_at = coalesce(delivered_at, now()),
      complained_at = case when p_type = 'complained' then coalesce(complained_at, now()) else complained_at end
    where id = d.id;
  elsif v_bad then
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
    jsonb_build_object('step', 'email', 'resend_id', p_resend_id, 'webhook_id', p_webhook_id, 'raw', left(p_reason, 500)),
    case when v_bad then 'error' else 'info' end);
  return 'recorded';
end $$;

-- Which sent emails to ask Resend about next: those not confirmed yet, longest unchecked
-- first, and once a day those that arrived, in case of a late complaint. Stops after a week.
create function public.take_delivery_checks(p_limit integer) returns text[]
language sql security definer set search_path = '' as $$
  with taken as (
    update public.deliveries d set last_checked_at = now()
    where d.id in (
      select id from public.deliveries
      where outcome = 'sent' and resend_id is not null and complained_at is null
        and sent_at > now() - interval '7 days'
        and (delivered_at is null or coalesce(last_checked_at, delivered_at) < now() - interval '1 day')
      order by (delivered_at is null) desc, last_checked_at nulls first, sent_at
      limit p_limit for update skip locked)
    returning d.resend_id)
  select coalesce(array_agg(resend_id), '{}') from taken
$$;

-- The two complaints recorded before this change.
update public.deliveries d
set delivered_at = coalesce(d.delivered_at, e.created_at), complained_at = e.created_at
from public.events e
where e.type = 'email.complained' and d.outcome = 'sent'
  and e.detail ->> 'webhook_id' = 'check-' || d.resend_id || '-complained';

-- ---------- only the server may call these ----------

-- Supabase opens new functions in this schema to browsers, so this is repeated in every migration.
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
