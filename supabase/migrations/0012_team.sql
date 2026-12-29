-- Who has which role, their email address and what each role allows: only for people whose role has see_team.
-- Only admins have it. Run this after the code that reads names on the server is live. The version before it
-- read them here, and would show "Someone" instead.

alter table public.roles drop constraint known_permissions;
alter table public.roles add constraint known_permissions check (permissions <@ array[
  'write_proposals', 'see_all_proposals', 'approve_proposals', 'manage_clients', 'delete_proposals', 'see_team', 'run_drills']);
update public.roles set permissions = array_append(permissions, 'see_team')
where key = 'admin' and not 'see_team' = any (permissions);

-- Everyone else reads their own account and their own role, which the app needs to know what to show them.
alter policy "team reads names" on public.profiles
  using ((select private.my_role()) is not null and (id = (select auth.uid()) or (select private.i_can('see_team'))));
alter policy "team reads names" on public.profiles rename to "their own, or all with the permission";
alter policy "team reads roles" on public.roles
  using (key = (select private.my_role()) or (select private.i_can('see_team')));
alter policy "team reads roles" on public.roles rename to "their own, or all with the permission";
