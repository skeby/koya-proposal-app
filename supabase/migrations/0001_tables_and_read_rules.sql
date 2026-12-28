-- Koya proposal app: tables, read permissions and the functions that make every change.
--
-- How access works:
--   * Signed-in people can only READ, and only what the policies below allow.
--   * Every change goes through a function in 0002_functions.sql. Only the server's secret
--     key can call them, and each one checks who is acting and what state the
--     proposal is in. So hiding a button is never what protects a rule.
--   * Errors raised with code KOYA1 are written for people and shown as they are.

create schema if not exists private;

-- ---------- tables ----------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null,
  -- Empty means no access. Someone has to give the role, so a stray sign-up gets nothing.
  role text check (role in ('salesperson', 'approver')),
  created_at timestamptz not null default now()
);

create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id),
  status text not null default 'draft'
    check (status in ('draft', 'in_review', 'approved', 'sending', 'sent', 'delivery_failed')),
  intake jsonb not null,
  company_name text generated always as (intake ->> 'company_name') stored,
  client_name text generated always as (intake ->> 'client_name') stored,
  client_email text generated always as (lower(btrim(intake ->> 'client_email'))) stored,
  -- Goes up with every change to the inputs or a section. Approval names one revision.
  revision integer not null default 1,
  inputs_hash text not null default '',
  -- What the input check found: questions, conflicts. Written for one inputs_hash.
  input_check jsonb,
  -- One Claude run at a time per proposal.
  run_id uuid,
  run_kind text,
  run_started_at timestamptz,
  last_error jsonb,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index proposals_owner on public.proposals (owner_id, updated_at desc);

create table public.materials (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  kind text not null check (kind in ('paste', 'file')),
  name text not null,
  size_bytes integer,
  content text not null,
  storage_path text,
  added_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create index materials_proposal on public.materials (proposal_id, created_at);

-- Sections are never overwritten. The highest version is the current one.
create table public.section_versions (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  section text not null check (section in
    ('introduction', 'proposed_solution', 'deliverables', 'timeline', 'pricing', 'next_steps')),
  version integer not null,
  content text not null,
  author_kind text not null check (author_kind in ('claude', 'person')),
  author_id uuid not null references public.profiles (id),
  source text not null check (source in ('draft', 'regenerate', 'edit', 'restore')),
  instruction text,
  inputs_hash text not null,
  created_at timestamptz not null default now(),
  unique (proposal_id, section, version)
);

create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  revision integer not null,
  decision text not null check (decision in ('approved', 'changes_requested')),
  comment text,
  -- The exact content decided on, and its fingerprint. Sending checks it again.
  content jsonb not null,
  content_hash text not null,
  decided_by uuid not null references public.profiles (id),
  decided_at timestamptz not null default now()
);
create index approvals_proposal on public.approvals (proposal_id, decided_at desc);

create table public.allowed_recipients (
  email text primary key check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  added_by uuid not null references public.profiles (id),
  added_at timestamptz not null default now()
);

create table public.deliveries (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  approval_id uuid not null unique references public.approvals (id) on delete cascade,
  token text not null unique,
  link_enabled boolean not null default true,
  to_email text not null,
  pdf_path text,
  pdf_error text,
  -- Null until the first attempt. 'unknown' is written BEFORE sending, so a crash
  -- between sending and saving leaves a visible unfinished send.
  outcome text check (outcome in ('unknown', 'rejected', 'sent', 'bounced')),
  error text,
  attempts integer not null default 0,
  key_no integer not null default 1,
  first_attempt_at timestamptz,
  last_attempt_at timestamptz,
  resend_id text unique,
  sent_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now()
);
create index deliveries_proposal on public.deliveries (proposal_id, created_at desc);

create table public.ai_calls (
  id bigint generated always as identity primary key,
  proposal_id uuid references public.proposals (id) on delete cascade,
  actor_id uuid not null references public.profiles (id),
  purpose text not null,
  model text not null,
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cost_usd numeric(10, 6) not null default 0,
  ok boolean not null,
  error text,
  duration_ms integer,
  created_at timestamptz not null default now()
);
create index ai_calls_recent on public.ai_calls (created_at desc);
create index ai_calls_proposal on public.ai_calls (proposal_id);

create table public.events (
  id bigint generated always as identity primary key,
  proposal_id uuid references public.proposals (id) on delete cascade,
  actor_id uuid references public.profiles (id),
  type text not null,
  level text not null default 'info' check (level in ('info', 'error')),
  summary text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index events_proposal on public.events (proposal_id, id desc);
-- Resend can deliver the same webhook twice.
create unique index events_webhook_once on public.events ((detail ->> 'webhook_id'))
  where detail ? 'webhook_id';

-- A step an approver has asked to fail once, to show how failures are handled.
create table public.failure_drills (
  step text primary key check (step in ('claude', 'pdf', 'email', 'logging')),
  set_by uuid not null references public.profiles (id),
  set_at timestamptz not null default now()
);

create view public.current_sections with (security_invoker = true) as
  select distinct on (proposal_id, section)
    id, proposal_id, section, version, content, author_kind, author_id, source,
    instruction, inputs_hash, created_at
  from public.section_versions
  order by proposal_id, section, version desc;

-- ---------- who can read what ----------

create function private.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = (select auth.uid())
$$;

create function private.can_see(p_proposal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.proposals p
    where p.id = p_proposal
      and (p.owner_id = (select auth.uid()) or private.my_role() = 'approver')
  )
$$;

grant usage on schema private to authenticated;
revoke all on function private.my_role() from public;
revoke all on function private.can_see(uuid) from public;
grant execute on function private.my_role() to authenticated;
grant execute on function private.can_see(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.proposals enable row level security;
alter table public.materials enable row level security;
alter table public.section_versions enable row level security;
alter table public.approvals enable row level security;
alter table public.allowed_recipients enable row level security;
alter table public.deliveries enable row level security;
alter table public.ai_calls enable row level security;
alter table public.events enable row level security;
alter table public.failure_drills enable row level security;

create policy "team reads names" on public.profiles for select to authenticated
  using ((select private.my_role()) is not null);
create policy "own proposals, or all for approvers" on public.proposals for select to authenticated
  using (owner_id = (select auth.uid()) or (select private.my_role()) = 'approver');
create policy "with the proposal" on public.materials for select to authenticated
  using (private.can_see(proposal_id));
create policy "with the proposal" on public.section_versions for select to authenticated
  using (private.can_see(proposal_id));
create policy "with the proposal" on public.approvals for select to authenticated
  using (private.can_see(proposal_id));
create policy "with the proposal" on public.deliveries for select to authenticated
  using (private.can_see(proposal_id));
create policy "team reads the list" on public.allowed_recipients for select to authenticated
  using ((select private.my_role()) is not null);
create policy "own calls, or all for approvers" on public.ai_calls for select to authenticated
  using (actor_id = (select auth.uid()) or (select private.my_role()) = 'approver');
create policy "with the proposal, settings for approvers" on public.events for select to authenticated
  using (case when proposal_id is null then (select private.my_role()) = 'approver'
              else private.can_see(proposal_id) end);
create policy "approvers" on public.failure_drills for select to authenticated
  using ((select private.my_role()) = 'approver');

revoke all on all tables in schema public from anon, authenticated;
grant select on public.profiles, public.proposals, public.materials, public.section_versions,
  public.current_sections, public.approvals, public.deliveries, public.allowed_recipients,
  public.ai_calls, public.events, public.failure_drills to authenticated;
grant all on all tables in schema public to service_role;
grant usage on schema private to service_role;

-- Private file storage. No policies, so only the server can read or write.
insert into storage.buckets (id, name, public, file_size_limit)
values ('materials', 'materials', false, 4194304), ('proposal-pdfs', 'proposal-pdfs', false, 10485760)
on conflict (id) do nothing;
