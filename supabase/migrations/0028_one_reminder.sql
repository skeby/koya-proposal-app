-- The morning round tells each person once, however many proposals wait for them. Until now each proposal sent its own email
-- and its own push, so ten of them filled an inbox and a quarter of the day's emails.
-- Run it after 0027 and before the code that needs it. The code before it works with it too.

-- What the daily check just noted about these proposals, for each person: what waits for their decision together, and what
-- nobody can decide together. Every notification is handed out once. An address or the browsers are left out if that person
-- does not get them, or if the day's emails are used up.
create function public.take_reminders(p_proposals jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_left integer; v_people jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('koya-notification-emails'));
  delete from private.notification_emails where at < now() - interval '1 day';
  select greatest(40 - count(*), 0) into v_left from private.notification_emails;
  with due as materialized (
    select n.id, n.user_id, n.kind = 'stuck' as stuck from public.notifications n join public.profiles p on p.id = n.user_id
    where p_proposals ? n.proposal_id::text and n.kind in ('submitted', 'reminder', 'stuck') and p.role is not null
      and n.read_at is null and n.emailed_at is null and n.pushed_at is null and n.created_at > now() - interval '1 hour'
    for update of n skip locked
  ), people as materialized (
    select d.user_id, d.stuck, min(d.id) as first, p.email,
      p.notify_by_email and row_number() over (partition by p.notify_by_email order by min(d.id)) <= v_left as mail,
      (select jsonb_agg(jsonb_build_object('id', b.id, 'endpoint', b.endpoint, 'p256dh', b.p256dh, 'auth', b.auth)) from private.push_browsers b where b.user_id = d.user_id) as browsers
    from due d join public.profiles p on p.id = d.user_id group by d.user_id, d.stuck, p.email, p.notify_by_email
  ), taken as (
    update public.notifications n set emailed_at = case when w.mail then now() end, pushed_at = case when w.browsers is not null then now() end
    from due d join people w on w.user_id = d.user_id and w.stuck = d.stuck where n.id = d.id
    returning n.id, n.user_id, d.stuck, n.kind, n.note, n.actor_id, n.proposal_id
  ), counted as (
    insert into private.notification_emails select now() from people where mail
  )
  select jsonb_agg(jsonb_build_object('to', case when w.mail then w.email end, 'browsers', coalesce(w.browsers, '[]'), 'items', (
    select jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'note', t.note, 'actor', a.full_name, 'proposal_id', t.proposal_id, 'company', v.company_name,
      'client', v.client_name, 'price', v.intake ->> 'estimated_pricing', 'since', v.stage_since) order by v.stage_since, t.id)
    from taken t join public.proposals v on v.id = t.proposal_id left join public.profiles a on a.id = t.actor_id
    where t.user_id = w.user_id and t.stuck = w.stuck
      -- Asked and reminded within the hour: one line for that proposal, with the newest of the two.
      and not exists (select 1 from taken l where l.user_id = t.user_id and l.stuck = t.stuck and l.proposal_id = t.proposal_id and l.id > t.id))) order by w.first) into v_people
  from people w where w.mail or w.browsers is not null;
  return coalesce(v_people, '[]');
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
