-- Made-up proposals for looking at the app on this computer (test/local/preview.sh): a month of sent ones, and some in every other step.
-- Colleagues, so that the team and the people who can approve take more than one page. They have no password.
insert into auth.users (email, raw_user_meta_data)
select lower(first || '.' || last) || '@koya.test', jsonb_build_object('full_name', first || ' ' || last)
from (select (array['Ada', 'Bisi', 'Chidi', 'Dayo', 'Efe', 'Funmi', 'Gozie', 'Halima', 'Ibrahim', 'Jumoke'])[n % 10 + 1] as first, (array['Adeyemi', 'Balogun', 'Danjuma', 'Etim', 'Okafor', 'Yusuf'])[n / 10 + 1] as last from generate_series(0, 57) n) names;
update public.profiles p set role = case when n <= 24 then 'approver' when n <= 30 then 'sales_manager' when n <= 56 then 'salesperson' end
from (select id, row_number() over (order by md5(email)) as n from public.profiles where email like '%.%@koya.test') o where o.id = p.id;
set session_replication_role = replica;
create temp table u as select split_part(email, '@', 1) as k, id from public.profiles;
create temp table d (company text, client text, status text, price text, made interval, asked interval, decided interval, sent interval, needs text);
insert into d values
 ('Bluewave Logistics', 'Kunle Ajayi', 'in_review', '₦1,200,000, half upfront and half on delivery', '50 h', '49 h', null, null, 'Drivers call the office for every address, and the office cannot see which parcels are late.'),
 ('Palmgrove Dental', 'Amara Nwosu', 'in_review', '₦3,200,000, paid in two halves', '9 h', '7 h', null, null, 'Reception confirms every appointment by phone, and one in five patients does not come.'),
 ('Sahel Print Works', 'Musa Danladi', 'approved', '₦1,500,000, half to start and half when we finish', '44 h', '43 h', '30 h', null, 'Orders come in by email, phone and WhatsApp, and some are printed twice.'),
 ('Hibiscus Court Hotel', 'Tari Briggs', 'draft', '₦1,400,000, half to start, half when it goes live', '40 h', null, null, null, 'Guests report problems at the front desk, and maintenance reads them twice a day.'),
 ('Tee''s Kitchen', 'Teni Alabi', 'draft', '₦700,000, half upfront and half at the end', '60 h', null, null, null, 'Lunch orders are written on paper, and the kitchen runs out without knowing.'),
 ('Oakfield Events', 'Ife Oladele', 'draft', '', '44 h', null, null, null, 'They plan 12 events a month from one spreadsheet that everyone changes.'),
 ('Accra Fresh', 'Kojo Mensah', 'draft', '$12,000, half upfront', '5 h', null, null, null, 'Farmers ask by phone what is needed tomorrow, and a third of the harvest is sold too late.');
insert into d
select name || case when g > 12 then ' ' || (g / 12 + 1) else '' end, 'Client ' || g, 'sent', case when g % 9 = 0 then '£' || (g % 4 + 3) || ',500' when g % 7 = 0 then '$' || (g % 5 + 4) || ',000' else '₦' || (g % 5 + 1) || ',' || (g * 137 % 9) || '50,000' end || ', half upfront and half when it goes live',
  at + interval '9 min' + (g % 6) * interval '7 min', at + interval '7 min' + (g % 4) * interval '3 min', at + interval '2 min', at, 'They write everything on paper and lose track of it.'
from (select g, (array['Adire House', 'Kora Schools', 'Harbour Foods', 'Cedar Court Properties', 'Lantern Books', 'Coral Bay Hotel', 'Sunbird Pharmacy', 'Crestview Laundry', 'Stride House Gym', 'Greenline Pharmacy', 'Kano Textiles', 'Ibadan Motors'])[g % 12 + 1] as name,
  ((g * 5 % 29) + 1) * interval '1 day' + (g % 5) * interval '1 h' as at from generate_series(1, 42) g) s where extract(isodow from now() - at) < 6;
insert into public.proposals (owner_id, status, intake, revision, round, stage, stages, stage_since, submitted_at, created_at, updated_at)
select u.id, d.status, jsonb_build_object('company_name', company, 'client_name', client, 'client_email', 'delivered@resend.dev', 'salesperson_name', case u.k when 'admin' then 'Kemi Ojo' else 'Tunde Bakare' end, 'date_of_call', to_char(now() - made, 'YYYY-MM-DD'),
    'client_needs_summary', needs, 'project_scope', 'One page where staff log each order, and a daily list for every branch. Online payments are not included.', 'goals_and_objectives', 'By April nothing gets lost and nobody has to call to ask.',
    'recommended_services', E'Order page for staff\nDaily list for each branch\nTraining for 6 people', 'proposed_timeline', '4 weeks from signing', 'estimated_pricing', price),
  2, 1, 1, '[{"name": "Review", "from": null, "people": null}]', now() - asked, now() - asked, now() - made, now() - coalesce(sent, decided, asked, made)
from d join u on u.k = case when company = 'Hibiscus Court Hotel' then 'admin' else 'sales' end;
update public.proposals set inputs_hash = private.hash_inputs(id);
insert into public.section_versions (proposal_id, section, version, content, author_kind, author_id, source, inputs_hash, inputs, created_at)
select p.id, s.section, 1, s.content, 'ai', p.owner_id, 'draft', p.inputs_hash, private.written_from(p.id), p.created_at from public.proposals p, lateral (values
  ('introduction', 'Thank you for taking the time to speak with us, ' || split_part(p.client_name, ' ', 1) || E'. You told us:\n\n' || (p.intake ->> 'client_needs_summary') || E'\n\nA good outcome gives your team its time back.'),
  ('proposed_solution', 'We build one page where your staff log every order. Each branch gets its own list for the day, so nobody has to call to ask what is due.'),
  ('deliverables', E'- **Order page:** staff log an order in a few seconds.\n- **Daily list:** each branch sees what is due.\n- **Training:** two sessions for 6 people.'),
  ('timeline', 'The work runs in stages, so you can test it before it reaches every branch.'),
  ('pricing', 'The price covers the setup, the build, testing and training.'),
  ('next_steps', E'- You tell us that you are happy with this proposal.\n- We send an agreement to sign.\n- We book a first call.')) s (section, content);
insert into public.approval_asks (proposal_id, round, stage, user_id, asked_at) select p.id, 1, 1, u.id, p.submitted_at from public.proposals p join u on u.k = 'approver' where p.status = 'in_review';
insert into public.approvals (proposal_id, revision, round, stage, stage_name, decision, content, content_hash, decided_by, decided_at)
select p.id, 2, 1, 1, 'Review', 'approved', private.snapshot(p.id), private.fingerprint(private.snapshot(p.id)), u.id, now() - d.decided from d join public.proposals p on p.company_name = d.company join u on u.k = 'approver' where d.decided is not null;
insert into public.deliveries (proposal_id, approval_id, token, to_email, pdf_path, pdf_error, outcome, resend_id, attempts, first_attempt_at, last_attempt_at, sent_at, delivered_at, created_at)
select p.id, a.id, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), p.client_email, case when d.sent is not null then 'made-up.pdf' end, case when d.sent is null then 'made to fail for this preview' end,
  case when d.sent is not null then 'sent' end, case when d.sent is not null then p.id::text end, case when d.sent is null then 0 else 1 end, now() - d.sent, now() - d.sent, now() - d.sent, now() - d.sent, a.decided_at
from d join public.proposals p on p.company_name = d.company join public.approvals a on a.proposal_id = p.id;
insert into public.clients (client_name, company_name, email, saved_by, saved_at) select client, company, 'delivered@resend.dev', (select id from u where k = 'approver'), now() - decided from d where decided is not null;
insert into public.events (proposal_id, actor_id, type, level, summary, detail, created_at)
select p.id, case who when 'owner' then p.owner_id when 'approver' then (select id from u where k = 'approver') end, x.type, x.level, x.summary, x.detail, now() - x.at
from d join public.proposals p on p.company_name = d.company, lateral (values
  ('owner', 'proposal.created', 'info', 'Created the proposal', '{}'::jsonb, d.made), ('owner', 'ai.draft', 'info', 'Generated the full draft', '{}', d.made - interval '20 seconds'),
  ('owner', 'approval.requested', 'info', 'Sent for approval', '{}', d.asked), ('approver', 'approval.approved', 'info', 'Approved the proposal', '{}', d.decided),
  ('app', 'pdf.failed', 'error', 'The PDF could not be created. The approval is saved. Try again.', '{"step": "pdf"}', case when d.sent is null then d.decided end),
  ('owner', 'email.sent', 'info', 'Sent the proposal to delivered@resend.dev', '{}', d.sent)) x (who, type, level, summary, detail, at)
where x.at is not null order by x.at desc;
set session_replication_role = origin;
