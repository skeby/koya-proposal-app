-- The daily check is the app's own business, so it no longer writes in Activity and no page mentions it. It keeps its own
-- list of runs instead, and whoever runs the app is told by email if it stops. Run it before the code that needs it.

create table private.daily_runs (at timestamptz primary key default clock_timestamp(), waiting integer not null);
-- One row. `since` is when watching started, so a check that never starts at all is noticed too.
create table private.daily_watch (one boolean primary key default true check (one), since timestamptz not null default now(), told_at timestamptz);
insert into private.daily_watch default values;

-- As before, except for where a run is written down.
create or replace function public.daily_check() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_waiting jsonb; v_remind boolean;
begin
  perform pg_advisory_xact_lock(hashtext('koya-daily-check'));
  -- The scheduler may call twice, and a second reminder on the same day helps nobody.
  v_remind := extract(isodow from now() at time zone 'Africa/Lagos') < 6
    and not exists (select 1 from private.daily_runs where at > now() - interval '12 hours');
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'company', p.company_name, 'since', p.submitted_at) order by p.submitted_at), '[]'::jsonb)
  into v_waiting from public.proposals p where p.status = 'in_review' and p.submitted_at < now() - interval '1 day';
  if v_remind then
    -- Yesterday's reminder is replaced, so they do not pile up.
    delete from public.notifications where kind = 'reminder';
    insert into public.notifications (user_id, proposal_id, kind)
    select a.id, p.id, 'reminder' from public.proposals p cross join public.profiles a
    where p.status = 'in_review' and p.submitted_at < now() - interval '1 day' and a.id <> p.owner_id and private.has(a.id, 'approve_proposals');
  end if;
  insert into private.daily_runs (waiting) values (jsonb_array_length(v_waiting));
  delete from private.daily_runs where at < now() - interval '90 days';
  return jsonb_build_object('waiting', v_waiting, 'reminded', v_remind);
end $$;

-- When the check last ran, if that is more than two days ago and nobody was told today. Otherwise null. A job that stopped
-- cannot say so itself, so the app asks this when someone opens the dashboard.
create function public.daily_check_missed() returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare v_last timestamptz;
begin
  select greatest(w.since, (select max(at) from private.daily_runs)) into v_last from private.daily_watch w;
  if v_last > now() - interval '2 days' then return null; end if;
  update private.daily_watch set told_at = now() where told_at is null or told_at < now() - interval '1 day';
  if not found then return null; end if;
  return v_last;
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
