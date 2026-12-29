-- What a person can do comes from their role. A role is a named set of permissions, and every
-- check asks for the permission, never for the role's name. To let a role do more or less,
-- change its row. Nobody can approve their own proposal, whatever their role allows.

create table public.roles (
  key text primary key,
  name text not null unique,
  position integer not null,
  permissions text[] not null,
  constraint known_permissions check (permissions <@ array[
    'write_proposals', 'see_all_proposals', 'approve_proposals', 'manage_clients', 'run_drills']),
  -- Nobody can approve what they cannot read.
  constraint approvers_can_read check (not 'approve_proposals' = any (permissions) or 'see_all_proposals' = any (permissions))
);
insert into public.roles (key, name, position, permissions) values
  ('salesperson', 'Salesperson', 1, array['write_proposals']),
  ('approver', 'Approver', 2, array['see_all_proposals', 'approve_proposals']),
  ('sales_manager', 'Sales manager', 3, array['write_proposals', 'see_all_proposals', 'approve_proposals', 'manage_clients']),
  ('admin', 'Admin', 4, array['write_proposals', 'see_all_proposals', 'approve_proposals', 'manage_clients', 'run_drills']);

alter table public.roles enable row level security;
create policy "team reads roles" on public.roles for select to authenticated
  using ((select private.my_role()) is not null);
revoke all on public.roles from anon, authenticated;
grant select on public.roles to authenticated;
grant all on public.roles to service_role;

-- A person has one role, or none and no access. Two jobs at once is a role that covers both.
alter table public.profiles drop constraint profiles_role_check;
alter table public.profiles add constraint profiles_role_known foreign key (role) references public.roles (key);

-- ---------- checking a permission ----------

create function private.has(p_person uuid, p_permission text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p join public.roles r on r.key = p.role
    where p.id = p_person and p_permission = any (r.permissions)
  )
$$;

-- For the read rules: the person who is signed in.
create function private.i_can(p_permission text) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.has((select auth.uid()), p_permission)
$$;

-- For the functions that change things: refuses with a message for the person.
create function private.need(p_actor uuid, p_permission text) returns void
language plpgsql set search_path = '' as $$
declare v public.profiles;
begin
  if private.has(p_actor, p_permission) then return; end if;
  select * into v from public.profiles where id = p_actor;
  if not found then perform private.fail('Your account is not set up for this app.'); end if;
  if v.role is null then perform private.fail('Your account has no role yet. Ask whoever runs the app.'); end if;
  perform private.fail(case p_permission
    when 'write_proposals' then 'Your role cannot write or send proposals.'
    when 'approve_proposals' then 'Your role cannot approve proposals.'
    when 'manage_clients' then 'Your role cannot add or remove clients.'
    when 'run_drills' then 'Your role cannot run failure drills.'
    else 'Your role does not allow this.' end);
end $$;

-- ---------- who can read what ----------

create or replace function private.can_see(p_proposal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.my_role() is not null and exists (
    select 1 from public.proposals p
    where p.id = p_proposal
      and (p.owner_id = (select auth.uid()) or private.i_can('see_all_proposals'))
  )
$$;
alter policy "own proposals, or all for approvers" on public.proposals
  using ((select private.i_can('see_all_proposals'))
    or ((select private.my_role()) is not null and owner_id = (select auth.uid())));
alter policy "own proposals, or all for approvers" on public.proposals rename to "own proposals, or all with the permission";
alter policy "own calls, or all for approvers" on public.ai_calls
  using ((select private.i_can('see_all_proposals'))
    or ((select private.my_role()) is not null and actor_id = (select auth.uid())));
alter policy "own calls, or all for approvers" on public.ai_calls rename to "own calls, or all with the permission";
alter policy "with the proposal, settings for approvers" on public.events
  using (case when proposal_id is null then (select private.i_can('see_all_proposals'))
              else private.can_see(proposal_id) end);
alter policy "with the proposal, settings for approvers" on public.events rename to "with the proposal, or all with the permission";
alter policy "approvers" on public.failure_drills
  using ((select private.i_can('run_drills')));
alter policy "approvers" on public.failure_drills rename to "who can run drills";

-- ---------- the functions that check it ----------
-- As before, except that each one asks for a permission. decide_proposal follows in 0007.

create or replace function private.own_proposal(p_actor uuid, p_id uuid) returns public.proposals
language plpgsql set search_path = '' as $$
declare v public.proposals;
begin
  perform private.need(p_actor, 'write_proposals');
  select * into v from public.proposals where id = p_id for update;
  if not found or v.owner_id <> p_actor then
    perform private.fail('This proposal does not exist, or it belongs to someone else.');
  end if;
  return v;
end $$;

create or replace function public.create_proposal(p_actor uuid, p_intake jsonb, p_notes jsonb default '[]'::jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; n jsonb;
begin
  perform private.need(p_actor, 'write_proposals');
  if (select count(*) from public.proposals
      where owner_id = p_actor and created_at > now() - interval '1 day') >= 50 then
    perform private.fail('You have reached 50 new proposals today. Try again tomorrow.');
  end if;
  insert into public.proposals (owner_id, intake) values (p_actor, p_intake) returning id into v_id;
  update public.proposals set inputs_hash = private.hash_inputs(v_id) where id = v_id;
  perform private.log(v_id, p_actor, 'proposal.created', 'Created the proposal');
  -- add_material holds the limits: 5 pieces and 60,000 characters.
  for n in select value from jsonb_array_elements(p_notes) loop
    perform public.add_material(p_actor, v_id, gen_random_uuid(), 'paste', left(n ->> 'name', 120), null, n ->> 'text', null);
  end loop;
  return v_id;
end $$;

create or replace function public.begin_fill(p_actor uuid, p_model text, p_most numeric) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_call bigint;
begin
  perform private.need(p_actor, 'write_proposals');
  perform private.check_ai_limits(p_actor);
  insert into public.ai_calls (actor_id, proposal_id, purpose, model, input_tokens, output_tokens, cost_usd, ok, error, duration_ms)
  values (p_actor, null, 'fill', p_model, 0, 0, p_most, false, 'did not finish', 0)
  returning id into v_call;
  return v_call;
end $$;

-- The owner, or someone who can approve, may turn a client link off and on.
create or replace function public.set_link(p_actor uuid, p_delivery uuid, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.deliveries; v_owner uuid;
begin
  select * into d from public.deliveries where id = p_delivery for update;
  if not found then perform private.fail('This delivery does not exist.'); end if;
  select owner_id into v_owner from public.proposals where id = d.proposal_id;
  if v_owner = p_actor then
    perform private.need(p_actor, 'write_proposals');
  elsif not private.has(p_actor, 'approve_proposals') then
    perform private.fail('This proposal belongs to someone else.');
  end if;
  update public.deliveries set link_enabled = p_enabled where id = p_delivery;
  perform private.log(d.proposal_id, p_actor, 'link.changed',
    case when p_enabled then 'Turned the client link on' else 'Turned the client link off' end);
end $$;

create or replace function public.set_drill(p_actor uuid, p_step text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need(p_actor, 'run_drills');
  if p_on then
    insert into public.failure_drills (step, set_by) values (p_step, p_actor) on conflict do nothing;
    perform private.log(null, p_actor, 'settings.drill', format('Set the next %s step to fail once', p_step));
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
