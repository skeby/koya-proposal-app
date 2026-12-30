-- Who should hear about what. The log already records every step, so a notification is made from a log entry, in the
-- same step: nothing can be decided without its notification, and no page has to remember to send one.

create table public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- Gone with the proposal: nobody needs to hear about one that was deleted.
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  kind text not null check (kind in ('submitted', 'approved', 'changes_requested', 'not_delivered', 'pdf_failed', 'reminder')),
  actor_id uuid references public.profiles (id),
  -- The approver's comment, or the reason of a failure.
  note text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  emailed_at timestamptz
);
create index notifications_mine on public.notifications (user_id, id desc);
create index notifications_proposal on public.notifications (proposal_id);
alter table public.notifications enable row level security;
create policy "their own" on public.notifications for select to authenticated
  using ((select private.my_role()) is not null and user_id = (select auth.uid()));
revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;
grant all on public.notifications to service_role;

-- Where emails go. Empty means none: a sign-in address is not always a mailbox someone reads. Set by whoever runs the
-- app, so nobody can make the app write to a stranger. Each person can switch their emails off and on.
alter table public.profiles add column notify_email text check (notify_email is null or notify_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  add column notify_by_email boolean not null default true;

-- ---------- from a log entry to a notification ----------

create function private.notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid;
begin
  select owner_id into v_owner from public.proposals where id = new.proposal_id;
  if v_owner is null then return new; end if;
  -- What was asked of the approvers is answered, or taken back, so nobody is still told that it waits for them.
  if new.type in ('approval.approved', 'approval.changes_requested', 'approval.withdrawn') then
    delete from public.notifications where proposal_id = new.proposal_id and kind in ('submitted', 'reminder');
  end if;
  if new.type = 'approval.requested' then
    -- The author has dealt with what was asked of them.
    update public.notifications set read_at = now() where proposal_id = new.proposal_id and user_id = v_owner and read_at is null;
    insert into public.notifications (user_id, proposal_id, kind, actor_id)
    select p.id, new.proposal_id, 'submitted', new.actor_id from public.profiles p
    where p.id <> v_owner and private.has(p.id, 'approve_proposals');
  elsif new.type in ('approval.approved', 'approval.changes_requested') then
    insert into public.notifications (user_id, proposal_id, kind, actor_id, note)
    values (v_owner, new.proposal_id, replace(new.type, 'approval.', ''), new.actor_id, left(new.detail ->> 'comment', 2000));
  elsif new.type in ('email.bounced', 'email.failed', 'email.suppressed') and new.actor_id is null
    -- A late bounce of an older version says nothing about the one the client has.
    and exists (select 1 from public.proposals where id = new.proposal_id and status = 'delivery_failed') then
    insert into public.notifications (user_id, proposal_id, kind) values (v_owner, new.proposal_id, 'not_delivered');
  elsif new.type = 'pdf.failed' and new.actor_id is distinct from v_owner then
    insert into public.notifications (user_id, proposal_id, kind) values (v_owner, new.proposal_id, 'pdf_failed');
  end if;
  return new;
end $$;
create trigger notify after insert on public.events for each row when (new.proposal_id is not null) execute function private.notify();

-- ---------- reading and choosing ----------

-- `p_ids` are the ones that were on the screen, so one that arrived a second ago is not marked as read unseen.
create function public.read_notifications(p_actor uuid, p_ids bigint[]) returns void
language sql security definer set search_path = '' as $$
  update public.notifications set read_at = now() where user_id = p_actor and id = any (p_ids) and read_at is null
$$;

create function public.set_notify_by_email(p_actor uuid, p_on boolean) returns void
language sql security definer set search_path = '' as $$
  update public.profiles set notify_by_email = p_on where id = p_actor
$$;

-- ---------- emails ----------

-- When each one was handed out, for the limit. Apart from the notifications, because those can be taken back.
create table private.notification_emails (at timestamptz not null default now());

-- Hands out what still has to be emailed for one proposal, and marks it, so two servers cannot send the same one. At most
-- 40 a day: client emails and alerts share the 100 a day of the free plan. The rest is still in the app.
create function public.take_notification_emails(p_proposal uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_left integer; v_rows jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('koya-notification-emails'));
  delete from private.notification_emails where at < now() - interval '1 day';
  select 40 - count(*) into v_left from private.notification_emails;
  with due as (
    select n.id from public.notifications n join public.profiles p on p.id = n.user_id
    where n.proposal_id = p_proposal and n.emailed_at is null and n.read_at is null and n.created_at > now() - interval '1 hour'
      and n.kind in ('submitted', 'approved', 'changes_requested', 'not_delivered', 'reminder')
      and p.notify_email is not null and p.notify_by_email and p.role is not null
    order by n.id limit greatest(v_left, 0) for update of n skip locked
  ), taken as (
    update public.notifications n set emailed_at = now() from due where n.id = due.id returning n.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'note', t.note, 'to', p.notify_email,
    'actor', a.full_name, 'company', pr.company_name, 'proposal_id', t.proposal_id) order by t.id), '[]'::jsonb) into v_rows
  from taken t join public.profiles p on p.id = t.user_id join public.proposals pr on pr.id = t.proposal_id
  left join public.profiles a on a.id = t.actor_id;
  insert into private.notification_emails select now() from jsonb_array_elements(v_rows);
  return v_rows;
end $$;

-- ---------- once a day ----------

-- Reminds the approvers of what has waited for more than a day, on working days in Lagos, and leaves a line in the log.
-- The dashboard reads that line: if it is missing or old, it says that the check did not run.
create function public.daily_check() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_waiting jsonb; v_remind boolean;
begin
  perform pg_advisory_xact_lock(hashtext('koya-daily-check'));
  -- The scheduler may call twice, and a second reminder on the same day helps nobody.
  v_remind := extract(isodow from now() at time zone 'Africa/Lagos') < 6
    and not exists (select 1 from public.events where type = 'daily.check' and created_at > now() - interval '12 hours');
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'company', p.company_name, 'since', p.submitted_at) order by p.submitted_at), '[]'::jsonb)
  into v_waiting from public.proposals p where p.status = 'in_review' and p.submitted_at < now() - interval '1 day';
  if v_remind then
    -- Yesterday's reminder is replaced, so they do not pile up.
    delete from public.notifications where kind = 'reminder';
    insert into public.notifications (user_id, proposal_id, kind)
    select a.id, p.id, 'reminder' from public.proposals p cross join public.profiles a
    where p.status = 'in_review' and p.submitted_at < now() - interval '1 day' and a.id <> p.owner_id and private.has(a.id, 'approve_proposals');
  end if;
  perform private.log(null, null, 'daily.check', case jsonb_array_length(v_waiting)
    when 0 then 'Daily check: nothing has waited for more than a day'
    when 1 then 'Daily check: 1 proposal has waited for more than a day'
    else format('Daily check: %s proposals have waited for more than a day', jsonb_array_length(v_waiting)) end);
  return jsonb_build_object('waiting', v_waiting, 'reminded', v_remind);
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
