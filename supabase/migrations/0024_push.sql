-- Notifications that also arrive while the app is closed (web push). A browser that agreed is known here by the address its maker gave
-- out for it. The server sends to those addresses in the same step as the emails, and the bell keeps everything either way.

create table private.push_browsers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  -- One browser is one row, and it belongs to whoever signed in there last, so nobody gets the notifications of a colleague.
  endpoint text not null unique check (length(endpoint) between 10 and 1000),
  -- What a message to this browser is encrypted with. Its maker passes the message on and cannot read it.
  p256dh text not null check (length(p256dh) between 80 and 100),
  auth text not null check (length(auth) between 16 and 40),
  saved_at timestamptz not null default clock_timestamp()
);
create index push_browsers_user on private.push_browsers (user_id, saved_at desc);
-- When a notification was handed out for this. Apart from the email: one can fail while the other works.
alter table public.notifications add column pushed_at timestamptz;

-- Called each time the app is opened in a browser that agreed. The answer is what the browser is known by from then on.
create function public.save_push(p_actor uuid, p_endpoint text, p_p256dh text, p_auth text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if (select role from public.profiles where id = p_actor) is null then perform private.fail('Your account has no role yet. Ask an admin.'); end if;
  insert into private.push_browsers (user_id, endpoint, p256dh, auth) values (p_actor, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, saved_at = excluded.saved_at
  returning id into v_id;
  -- Ten browsers for one person are plenty. The ones that were not opened for longest go.
  delete from private.push_browsers where user_id = p_actor and id in (
    select b.id from private.push_browsers b where b.user_id = p_actor order by b.saved_at desc offset 10);
  return v_id;
end $$;

-- For signing out, for switching it off, and for a browser that is gone. Only the browser itself and the server know these numbers.
create function public.drop_push(p_ids jsonb) returns void
language sql security definer set search_path = '' as $$
  delete from private.push_browsers where id in (select value::uuid from jsonb_array_elements_text(p_ids))
$$;

-- Hands out what is new about one proposal, with the browsers it goes to, and marks it, so two servers cannot send the same one. It waits
-- for a row that is being marked for an email, and does not skip it: the one it skipped would reach nobody's browser.
-- Someone without such a browser is marked too: turning it on later should not bring back what is old by then.
create function public.take_pushes(p_proposal uuid) returns jsonb
language sql security definer set search_path = '' as $$
  with due as (
    select n.id from public.notifications n join public.profiles p on p.id = n.user_id
    where n.proposal_id = p_proposal and n.pushed_at is null and n.read_at is null and n.created_at > now() - interval '1 hour' and p.role is not null
    order by n.id for update of n
  ), taken as (
    update public.notifications n set pushed_at = now() from due where n.id = due.id returning n.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'note', t.note, 'actor', a.full_name, 'company', pr.company_name, 'proposal_id', t.proposal_id,
    'browsers', b.list) order by t.id), '[]')
  from taken t join public.proposals pr on pr.id = t.proposal_id left join public.profiles a on a.id = t.actor_id,
    lateral (select jsonb_agg(jsonb_build_object('id', x.id, 'endpoint', x.endpoint, 'p256dh', x.p256dh, 'auth', x.auth)) as list
      from private.push_browsers x where x.user_id = t.user_id) b
  where b.list is not null
$$;

-- Supabase opens new functions in this schema to browsers, so this is repeated in every migration.
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
revoke all on all functions in schema private from anon;
revoke all on all functions in schema private from public;
grant execute on function private.my_role() to authenticated;
grant execute on function private.can_see(uuid) to authenticated;
grant execute on all functions in schema private to service_role;
grant execute on function private.i_can(text) to authenticated;
