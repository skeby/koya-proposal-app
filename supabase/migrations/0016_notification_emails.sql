-- Notifications are emailed to the address a person signs in with, unless they switched them off. Before this, an address
-- had to be set for each person apart. Run it only when every account has an address that its person reads.

-- profiles.email was copied once, when the account was made. Now it follows a change of the sign-in address.
create function private.follow_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end $$;
create trigger on_user_email after update of email on auth.users
  for each row when (new.email is distinct from old.email) execute function private.follow_email();

-- As before, except for where an email goes.
create or replace function public.take_notification_emails(p_proposal uuid) returns jsonb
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
      and p.notify_by_email and p.role is not null
    order by n.id limit greatest(v_left, 0) for update of n skip locked
  ), taken as (
    update public.notifications n set emailed_at = now() from due where n.id = due.id returning n.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'note', t.note, 'to', p.email,
    'actor', a.full_name, 'company', pr.company_name, 'proposal_id', t.proposal_id) order by t.id), '[]'::jsonb) into v_rows
  from taken t join public.profiles p on p.id = t.user_id join public.proposals pr on pr.id = t.proposal_id
  left join public.profiles a on a.id = t.actor_id;
  insert into private.notification_emails select now() from jsonb_array_elements(v_rows);
  return v_rows;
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
