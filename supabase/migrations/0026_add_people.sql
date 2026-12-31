-- Adding people from the Team page. Someone who is added has no role until they open the link in their email and choose a password,
-- so every check in the app works as before: until then they can see nothing, and nothing is asked of them.
-- Run it before the code that needs it. The version before it goes on working.

-- ---------- a new permission ----------

alter table public.roles drop constraint known_permissions;
alter table public.roles add constraint known_permissions check (permissions <@ array[
  'write_proposals', 'see_all_proposals', 'approve_proposals', 'manage_clients', 'delete_proposals', 'see_team', 'manage_team', 'set_approval_flow', 'run_drills']);
-- Nobody can change what they cannot see.
alter table public.roles add constraint managers_can_see check (not 'manage_team' = any (permissions) or 'see_team' = any (permissions));
update public.roles set permissions = array_append(permissions, 'manage_team') where key = 'admin' and not 'manage_team' = any (permissions);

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
    when 'manage_team' then 'Your role cannot add people or change roles.'
    when 'run_drills' then 'Your role cannot run failure drills.'
    else 'Your role does not allow this.' end);
end $$;

-- ---------- invitations ----------

-- The role someone gets once they have chosen a password, and when the email with the link went out. Both are empty for everyone else.
alter table public.profiles add column invited_role text references public.roles (key), add column invited_at timestamptz;

-- One link for each person. Only its fingerprint is kept, so nobody who reads the database can use it.
create table private.invites (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  token_hash text not null unique check (length(token_hash) = 64),
  expires_at timestamptz not null
);
alter table private.invites enable row level security;
revoke all on private.invites from public, anon, authenticated;

-- What a page showed about a person, to notice that someone else changed them in the meantime.
create function private.unchanged(v public.profiles, p_was text) returns void
language plpgsql set search_path = '' as $$
begin
  if v.id is null then perform private.fail('This person is not on the team any more. Reload the page.'); end if;
  if coalesce(v.invited_role, v.role) is distinct from p_was then
    perform private.fail(format('Someone else changed %s while this page was open. Reload the page and look again.', v.full_name));
  end if;
end $$;

-- These emails share a daily limit with the ones to clients, so one person cannot use it all up.
create function private.check_links() returns void
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.events where type in ('team.invited', 'team.link') and created_at > now() - interval '1 day') >= 20 then
    perform private.fail('The app has sent 20 links in the last 24 hours, which is the most it sends. Try again tomorrow.');
  end if;
end $$;

-- Before an account is made: whether this person may be added. Returns their account if they have one without a role, for
-- example because they left, or because adding them stopped halfway. Null means that a new account is needed.
create function public.begin_invite(p_actor uuid, p_email text, p_role text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v public.profiles;
begin
  perform private.need(p_actor, 'manage_team');
  if not exists (select 1 from public.roles where key = p_role) then perform private.fail('Choose a role.'); end if;
  perform private.check_links();
  select * into v from public.profiles where lower(email) = lower(btrim(p_email));
  if v.role is not null then perform private.fail(format('%s is already on the team with this address.', v.full_name)); end if;
  if v.invited_role is not null then perform private.fail(format('%s was already added with this address. To send the email again, choose Edit next to their name.', v.full_name)); end if;
  return v.id;
end $$;

-- Saves who was added, with which role, and the link. The email goes out after this.
create function public.save_invite(p_actor uuid, p_person uuid, p_name text, p_role text, p_token_hash text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.profiles; v_name text := btrim(p_name); v_role text;
begin
  perform private.need(p_actor, 'manage_team');
  select name into v_role from public.roles where key = p_role;
  if v_role is null then perform private.fail('Choose a role.'); end if;
  if v_name = '' or char_length(v_name) > 80 then perform private.fail('Enter a name of up to 80 characters.'); end if;
  select * into v from public.profiles where id = p_person for update;
  -- Two people can add the same person at the same moment.
  if v.id is null or v.role is not null or v.invited_role is not null then perform private.fail('Someone else added this person just now. Reload the page.'); end if;
  perform private.check_links();
  update public.profiles set full_name = v_name, invited_role = p_role, invited_at = null where id = p_person;
  insert into private.invites (user_id, token_hash, expires_at) values (p_person, p_token_hash, now() + interval '7 days')
  on conflict (user_id) do update set token_hash = excluded.token_hash, expires_at = excluded.expires_at;
  perform private.log(null, p_actor, 'team.invited', format('Added %s to the team as %s', v_name, v_role));
end $$;

-- A new link for someone who was added, or who forgot their password. The link before it stops working.
create function public.renew_link(p_actor uuid, p_person uuid, p_was text, p_token_hash text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.profiles;
begin
  perform private.need(p_actor, 'manage_team');
  select * into v from public.profiles where id = p_person for update;
  perform private.unchanged(v, p_was);
  if p_was is null then perform private.fail(format('%s has no access. Choose a role first.', v.full_name)); end if;
  perform private.check_links();
  if v.invited_role is not null then update public.profiles set invited_at = null where id = p_person; end if;
  -- A link into an account that is in use gets less time.
  insert into private.invites (user_id, token_hash, expires_at) values (p_person, p_token_hash, now() + case when v.invited_role is null then interval '1 day' else interval '7 days' end)
  on conflict (user_id) do update set token_hash = excluded.token_hash, expires_at = excluded.expires_at;
  perform private.log(null, p_actor, 'team.link', format(case when v.invited_role is null then 'Made a link for %s to choose a new password' else 'Made a new invitation for %s' end, v.full_name));
  return jsonb_build_object('email', v.email, 'name', v.full_name, 'invited', v.invited_role is not null, 'role', (select name from public.roles where key = coalesce(v.invited_role, v.role)));
end $$;

-- The email with the invitation was accepted for sending. Until then the Team page says that it was not sent.
create function public.invite_sent(p_person uuid, p_token_hash text) returns void
language sql security definer set search_path = '' as $$
  update public.profiles set invited_at = now()
  where id = p_person and invited_role is not null and exists (select 1 from private.invites where user_id = p_person and token_hash = p_token_hash)
$$;

-- ---------- choosing a password ----------

-- Who a link belongs to. Null if it was used, replaced or taken back, or is too old.
create function public.open_invite(p_token_hash text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.full_name, 'email', p.email, 'invited', p.invited_role is not null)
  from private.invites i join public.profiles p on p.id = i.user_id
  where i.token_hash = p_token_hash and i.expires_at > now() and coalesce(p.invited_role, p.role) is not null
$$;

-- The password is saved. Now the role counts, and the link is used up.
create function public.finish_invite(p_token_hash text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v public.profiles;
begin
  delete from private.invites where token_hash = p_token_hash and expires_at > now() returning user_id into v_id;
  if v_id is null then perform private.fail('This link was already used, or it is too old. Ask for a new one.'); end if;
  select * into v from public.profiles where id = v_id for update;
  if v.invited_role is null then
    perform private.log(null, v_id, 'team.password', format('%s chose a new password', v.full_name));
  else
    update public.profiles set role = invited_role, invited_role = null, invited_at = null where id = v_id;
    perform private.log(null, v_id, 'team.joined', format('%s joined the team as %s', v.full_name, (select name from public.roles where key = v.invited_role)));
  end if;
end $$;

-- ---------- changing a role, or taking access away ----------

-- No role means no access, at once. Proposals that waited for this person are given to someone else, and `tell` lists those that
-- have something to email. `drop` says that the person never joined, so the account can go, and `short` that too few people are left to approve.
create function public.set_role(p_actor uuid, p_person uuid, p_was text, p_role text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.profiles; p public.proposals; v_next uuid; v_tell uuid[] := '{}'; v_name text; v_old text;
begin
  -- One change at a time. Two admins who take each other's role away in the same moment would leave nobody who can give it back.
  perform pg_advisory_xact_lock(hashtext('koya-team'));
  perform private.need(p_actor, 'manage_team');
  if p_person = p_actor then perform private.fail('You cannot change your own role. Ask another admin.'); end if;
  select name into v_name from public.roles where key = p_role;
  if p_role is not null and v_name is null then perform private.fail('Choose a role.'); end if;
  select * into v from public.profiles where id = p_person for update;
  perform private.unchanged(v, p_was);
  if p_role is not distinct from p_was then return jsonb_build_object('tell', '[]'::jsonb, 'drop', false, 'short', false); end if;
  select name into v_old from public.roles where key = p_was;

  if v.invited_role is not null then
    update public.profiles set invited_role = p_role, invited_at = case when p_role is null then null else invited_at end where id = p_person;
  else
    update public.profiles set role = p_role where id = p_person;
  end if;
  if p_role is null then delete from private.invites where user_id = p_person; end if;
  perform private.log(null, p_actor, 'team.role', case
    when p_role is null and v.invited_role is not null then format('Took back the invitation of %s', v.full_name)
    when p_role is null then format('Took away the access of %s, who was %s', v.full_name, v_old)
    when p_was is null then format('Gave %s access as %s', v.full_name, v_name)
    else format('Changed the role of %s from %s to %s', v.full_name, v_old, v_name) end);

  if not private.has(p_person, 'approve_proposals') then
    for p in select o.* from public.proposals o where o.status = 'in_review' and exists (
      select 1 from public.approval_asks a where a.proposal_id = o.id and a.round = o.round and a.stage = o.stage and a.user_id = p_person) order by o.stage_since for update loop
      delete from public.notifications where proposal_id = p.id and user_id = p_person and kind in ('submitted', 'reminder');
      -- Someone else was asked too, and can still decide it.
      if exists (select 1 from public.approval_asks a where a.proposal_id = p.id and a.round = p.round and a.stage = p.stage and a.user_id in (select private.can_decide(p))) then continue; end if;
      v_next := private.ask(p.id);
      if v_next is not null then perform private.tell(p, v_next, 'submitted'); else perform private.tell_stuck(p); end if;
      v_tell := v_tell || p.id;
    end loop;
  end if;
  return jsonb_build_object('tell', to_jsonb(v_tell), 'drop', p_role is null and v.invited_role is not null, 'short', not public.flow_has_people());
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
