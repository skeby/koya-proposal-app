-- Deleting a proposal that was never sent. One that went to a client stays, because it is the record of what they got.

-- The log and the cost of Claude outlive the proposal. If they went with it, deleting would hide what
-- happened, and would hand back the day's Claude limit.
alter table public.events drop constraint events_proposal_id_fkey;
alter table public.events add constraint events_proposal_id_fkey
  foreign key (proposal_id) references public.proposals (id) on delete set null;
alter table public.ai_calls drop constraint ai_calls_proposal_id_fkey;
alter table public.ai_calls add constraint ai_calls_proposal_id_fkey
  foreign key (proposal_id) references public.proposals (id) on delete set null;

-- People delete their own proposals. Deleting someone else's needs a permission, which only admins have.
alter table public.roles drop constraint known_permissions;
alter table public.roles add constraint known_permissions check (permissions <@ array[
  'write_proposals', 'see_all_proposals', 'approve_proposals', 'manage_clients', 'delete_proposals', 'run_drills']);
alter table public.roles add constraint deleters_can_read
  check (not 'delete_proposals' = any (permissions) or 'see_all_proposals' = any (permissions));
update public.roles set permissions = array_append(permissions, 'delete_proposals')
where key = 'admin' and not 'delete_proposals' = any (permissions);

create or replace function private.need(p_actor uuid, p_permission text) returns void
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
    when 'delete_proposals' then 'Your role cannot delete other people''s proposals.'
    when 'run_drills' then 'Your role cannot run failure drills.'
    else 'Your role does not allow this.' end);
end $$;

-- Returns the company, for the message. The server removes the stored files afterwards.
create function public.delete_proposal(p_actor uuid, p_id uuid) returns text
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
    perform private.fail('Claude is writing this proposal. Wait for it to finish, then delete it.');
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

-- What is left of a deleted proposal in the log can be read by the person whose proposal it was, too.
drop policy "with the proposal, or their own, or all with the permission" on public.events;
create policy "with the proposal, or their own, or all with the permission" on public.events for select to authenticated
  using (case when proposal_id is not null then private.can_see(proposal_id)
    else (select private.i_can('see_all_proposals')) or ((select private.my_role()) is not null
      and (actor_id = (select auth.uid()) or detail ->> 'owner_id' = (select auth.uid())::text)) end);

-- The limit of 50 new proposals a day counts the log, so deleting some does not make room for more.
create or replace function public.create_proposal(p_actor uuid, p_intake jsonb, p_notes jsonb default '[]'::jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; n jsonb;
begin
  perform private.need(p_actor, 'write_proposals');
  if (select count(*) from public.events
      where type = 'proposal.created' and actor_id = p_actor and created_at > now() - interval '1 day') >= 50 then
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
