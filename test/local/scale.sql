-- A database the size of a busy company, to measure the app's reads on: 500 people, 20,000 clients, 50,000 proposals, 500,000 log entries.
-- Run it on an empty database with all migrations: psql -d koya_scale -f test/local/scale.sql
set session_replication_role = replica;
insert into auth.users (id, email, raw_user_meta_data) select gen_random_uuid(), 'p' || n || '@scale.test', '{}' from generate_series(1, 500) n;
insert into public.profiles (id, email, full_name, role)
select id, email, 'Person ' || substr(email, 2, position('@' in email) - 2), case when n <= 440 then 'salesperson' when n <= 490 then 'approver' else 'admin' end
from (select id, email, row_number() over (order by length(email), email) n from auth.users where email like '%@scale.test') u on conflict (id) do update set role = excluded.role, full_name = excluded.full_name;
create temp table who as select id, role, row_number() over (partition by role order by email) - 1 as n from public.profiles;
create index on who (role, n);
insert into public.clients (client_name, company_name, email, saved_by, saved_at)
select 'Client ' || n, 'Company ' || n || (case when n % 5 = 0 then ' Ltd' else '' end), 'c' || n || '@client.example', (select id from who where role = 'admin' and who.n = 0), now() - n * interval '1 hour' from generate_series(1, 20000) n;
insert into public.proposals (owner_id, status, intake, revision, round, stage, stages, stage_since, submitted_at, returned_at, created_at, updated_at)
select w.id, s.status, jsonb_build_object('company_name', 'Company ' || (g * 7 % 20000 + 1), 'client_name', 'Client ' || g, 'client_email', 'c' || (g * 7 % 20000 + 1) || '@client.example',
    'estimated_pricing', '₦' || (g % 9 + 1) || ',000,000', 'client_needs_summary', repeat('They need a system for their branches. ', 20), 'project_scope', repeat('Online orders and a report. ', 20)),
  2, 1, 1, '[{"name": "Review", "from": null, "people": null}]', now() - (g % 200) * interval '1 hour', case when s.status <> 'draft' then now() - (g % 200) * interval '1 hour' end,
  case when s.status = 'draft' and g % 7 = 0 then now() - interval '1 day' end, now() - g * interval '10 minutes', now() - g * interval '9 minutes'
from generate_series(1, 50000) g join who w on w.role = 'salesperson' and w.n = g % 440,
  lateral (select case when g % 100 < 88 then 'sent' when g % 100 < 95 then 'draft' when g % 100 < 97 then 'in_review' when g % 100 < 99 then 'approved' else 'delivery_failed' end as status) s;
create temp table prop as select id, owner_id, status, created_at, row_number() over (order by created_at) - 1 as n from public.proposals;
create index on prop (n);
insert into public.approval_asks (proposal_id, round, stage, user_id, asked_at) select p.id, 1, 1, w.id, p.created_at from prop p join who w on w.role = 'approver' and w.n = p.n % 50 where p.status <> 'draft';
insert into public.approvals (id, proposal_id, revision, round, stage, stage_name, decision, comment, content, content_hash, decided_by, decided_at)
select gen_random_uuid(), p.id, 2, 1, 1, 'Review', case when p.status = 'draft' then 'changes_requested' else 'approved' end, case when p.status = 'draft' then 'Shorter' end, '{}', 'x', w.id, p.created_at
from prop p join who w on w.role = 'approver' and w.n = p.n % 50 where p.status not in ('in_review');
insert into public.deliveries (proposal_id, approval_id, token, to_email, pdf_path, pdf_error, outcome, resend_id, attempts, first_attempt_at, last_attempt_at, sent_at, delivered_at, created_at)
select p.id, a.id, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'c@client.example', case when p.n % 211 <> 0 then 'x.pdf' end, case when p.n % 211 = 0 then 'It broke' end,
  case p.status when 'sent' then 'sent' when 'delivery_failed' then 'bounced' end, case when p.status in ('sent', 'delivery_failed') then 're-' || p.n end, 1, p.created_at, p.created_at,
  case when p.status = 'sent' then p.created_at end, case when p.status = 'sent' and p.n % 50 <> 0 then p.created_at end, p.created_at
from prop p join public.approvals a on a.proposal_id = p.id where p.status in ('sent', 'approved', 'delivery_failed');
insert into public.events (proposal_id, actor_id, type, level, summary, detail, created_at)
select p.id, p.owner_id, case e when 1 then 'proposal.created' when 2 then 'approval.requested' else 'section.edited' end, case when (p.n * 10 + e) % 97 = 0 then 'error' else 'info' end, 'Something happened', '{}', p.created_at + e * interval '1 minute'
from prop p, generate_series(1, 10) e order by p.n, e;
insert into public.events (proposal_id, actor_id, type, level, summary, detail, created_at)
select null, w.id, 'client.saved', 'info', 'Saved a client', '{}', now() - g * interval '1 hour' from generate_series(1, 5000) g join who w on w.role = 'approver' and w.n = g % 50;
insert into public.ai_calls (proposal_id, actor_id, purpose, model, input_tokens, output_tokens, cost_usd, ok, created_at)
select p.id, p.owner_id, 'draft', 'm', 1000, 1000, 0.01, true, now() - (p.n * 4 + e) * interval '15 seconds' from prop p, generate_series(1, 4) e;
insert into public.notifications (user_id, proposal_id, kind, actor_id, created_at) select a.user_id, a.proposal_id, 'submitted', p.owner_id, a.asked_at from public.approval_asks a join prop p on p.id = a.proposal_id;
set session_replication_role = origin;
analyze;
