-- Searching the team, and the people who can approve, the same way as the clients: every word has to be there, in any order.
-- Run it after 0026 and before the code that needs it.

-- One page of the team, by name, or of those a text finds in their name, address or role.
create function public.find_team(p_actor uuid, p_text text, p_skip integer, p_size integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  with hits as materialized (
    select p.id, lower(p.full_name) as name from public.profiles p left join public.roles r on r.key = coalesce(p.invited_role, p.role)
    where (select private.has(p_actor, 'see_team'))
      and lower(p.full_name || ' ' || p.email || ' ' || coalesce(r.name, 'No access')) || case when p.invited_role is null then '' else ' not joined yet' end like all ((select private.patterns(p_text))::text[])
  )
  select jsonb_build_object('total', (select count(*) from hits), 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('id', p.id, 'email', p.email, 'full_name', p.full_name, 'role', p.role, 'invited_role', p.invited_role, 'invited_at', p.invited_at) order by h.name, h.id)
    from (select * from hits order by name, id offset greatest(p_skip, 0) limit least(greatest(p_size, 1), 100)) h join public.profiles p on p.id = h.id), '[]'))
$$;

-- One page of the people who can approve, for choosing who decides a stage. Their address is only for those who may see the team.
create function public.find_approvers(p_actor uuid, p_text text, p_skip integer, p_size integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  with able as materialized (select key from public.roles where 'approve_proposals' = any (permissions)),
  hits as materialized (
    select p.id, p.full_name, lower(p.full_name) as name, case when (select private.has(p_actor, 'see_team')) then p.email end as email from public.profiles p
    where (select private.has(p_actor, 'set_approval_flow')) and p.role in (select key from able)
  ), found as materialized (
    select * from hits where lower(full_name || ' ' || coalesce(email, '')) like all ((select private.patterns(p_text))::text[])
  )
  select jsonb_build_object('total', (select count(*) from found), 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('id', id, 'name', full_name, 'email', email) order by name, id)
    from (select * from found order by name, id offset greatest(p_skip, 0) limit least(greatest(p_size, 1), 100)) page), '[]'))
$$;

-- The names of the people who are chosen in the flow and can still approve. Someone who no longer can is left out, so the page can point it out.
create function public.chosen_approvers(p_actor uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) order by lower(p.full_name), p.id), '[]') from public.profiles p
  where private.has(p_actor, 'set_approval_flow') and private.has(p.id, 'approve_proposals')
    and p.id in (select person::uuid from public.approval_flow f, jsonb_array_elements(f.stages) s (stage), jsonb_array_elements_text(coalesce(nullif(s.stage -> 'people', 'null'), '[]')) person)
$$;

-- The first three by name, for a text such as "Ada, Femi or 12 others". The count goes next to it.
create function private.first_three(p_people uuid[]) returns uuid[]
language sql stable set search_path = '' as $$
  select array(select id from public.profiles where id = any (p_people) order by lower(full_name), id limit 3)
$$;

-- As before, but with the first three people of each stage and how many there are, and not all of them.
create or replace function public.approval_plan(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'version', (select version from public.approval_flow),
    'stages', (select jsonb_agg(jsonb_build_object('name', s.stage -> 'name', 'from', s.stage -> 'from', 'also', coalesce(s.stage -> 'also', '{}'),
      'people', private.first_three(who.people), 'total', cardinality(who.people)) order by s.i)
      from jsonb_array_elements(plan.stages) with ordinality s (stage, i), lateral (select array(select private.deciders(plan.stages, s.i::integer, array[p.owner_id])) as people) who),
    'enough', not exists (select 1 from private.groups(plan.stages, 1, array[p.owner_id]) g where cardinality(g.people) < g.size))
  from public.proposals p, private.stages_for(p.intake) plan (stages) where p.id = p_id
$$;

-- As before, but `mine` says whether this person can decide it now, and `can` has the first three who can, with how many there are in `total`.
drop function public.approval_state(uuid);
create function public.approval_state(p_id uuid, p_actor uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('can', private.first_three(who.people), 'total', cardinality(who.people), 'mine', coalesce(p_actor = any (who.people), false),
    'asked', array(select a.user_id from public.approval_asks a where a.proposal_id = p.id and a.round = p.round and a.stage = p.stage
      and a.user_id = any (who.people) order by a.asked_at))
  from public.proposals p, lateral (select array(select private.can_decide(p)) as people) who where p.id = p_id
$$;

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
