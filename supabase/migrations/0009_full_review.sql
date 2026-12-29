-- From the full review on 29 December.

-- The brief asks for approval to be able to fail clearly too, so it gets its own drill.
alter table public.failure_drills drop constraint failure_drills_step_check;
alter table public.failure_drills add constraint failure_drills_step_check
  check (step in ('claude', 'approval', 'pdf', 'email', 'logging'));

-- An old link keeps working, so its page has to be able to say that a newer version was sent.
create or replace function public.client_page(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('content', a.content, 'approved_at', a.decided_at, 'pdf_path', d.pdf_path,
    'newer', exists (select 1 from public.deliveries n
      where n.proposal_id = d.proposal_id and n.outcome = 'sent' and n.created_at > d.created_at))
  from public.deliveries d join public.approvals a on a.id = d.approval_id
  where d.token = p_token and d.link_enabled and d.first_attempt_at is not null
$$;

-- Two rules for reading the log become one. What people may see stays the same.
drop policy "own events without a proposal" on public.events;
drop policy "with the proposal, or all with the permission" on public.events;
create policy "with the proposal, or their own, or all with the permission" on public.events for select to authenticated
  using (case when proposal_id is not null then private.can_see(proposal_id)
    else (select private.i_can('see_all_proposals')) or (actor_id = (select auth.uid()) and (select private.my_role()) is not null) end);
