-- Every list reads one page at a time, and every number is counted in the database. Until now the app read up to 1,000 or 2,000 rows
-- and counted or searched in them, on every page. These functions are only for the server. Each one takes the person who asks and
-- gives back no more than that person may see.

-- ---------- finding rows quickly ----------

create index proposals_status on public.proposals (status, updated_at desc);
create index proposals_company on public.proposals (private.company_key(company_name));
create index deliveries_sent on public.deliveries (sent_at) where outcome = 'sent';
create index events_errors on public.events (id desc) where level = 'error';
create index events_alone on public.events (id desc) where proposal_id is null;
create index events_created on public.events (actor_id, created_at) where type = 'proposal.created';

create index profiles_role on public.profiles (role);

-- As before, but it looks up once which roles may approve, instead of checking every person. With 500 people that took two
-- thousandths of a second for each proposal, and a list asks it for every proposal that waits.
create or replace function private.pool(p_stage jsonb, p_except uuid[]) returns setof uuid
language sql stable rows 5 set search_path = '' as $$
  select p.id from public.profiles p
  where p.role = any (array(select r.key from public.roles r where 'approve_proposals' = any (r.permissions))) and p.id <> all (p_except)
    and (p_stage ->> 'people' is null or p_stage -> 'people' ? p.id::text)
$$;

-- ---------- proposals ----------

-- What is wrong with each proposal right now, as one word. openFailure in src/lib/dashboard.ts says it in a sentence, and a test
-- compares the two. A run or a send that went quiet was cut off.
create view private.proposal_state as
select p.id, p.owner_id, p.status, p.submitted_at, p.returned_at, p.updated_at,
  case
    when p.status = 'draft' and (p.last_error is not null or (p.run_id is not null and coalesce(p.run_started_at, '-infinity') <= now() - interval '4 minutes')) then 'run'
    when p.status = 'delivery_failed' then 'email'
    when p.status = 'sending' and coalesce(d.last_attempt_at, p.updated_at) < now() - interval '46 seconds' then 'sending'
    when p.status = 'approved' and d.pdf_path is null and d.pdf_error is not null then 'pdf'
  end as failure
from public.proposals p
left join lateral (
  select d.last_attempt_at, d.pdf_path, d.pdf_error from public.deliveries d
  where p.status in ('approved', 'sending') and d.proposal_id = p.id order by d.created_at desc limit 1) d on true;

-- The proposals one person may see: all of them, or their own.
create function private.seen(p_actor uuid) returns setof private.proposal_state
language sql stable set search_path = '' as $$
  select s.* from private.proposal_state s where (select private.has(p_actor, 'see_all_proposals'))
  union all
  select s.* from private.proposal_state s where not (select private.has(p_actor, 'see_all_proposals')) and s.owner_id = p_actor
$$;

-- What one person needs to act on. Others in a stage can decide too, but only whoever was asked has to.
create function private.needs(p_actor uuid) returns setof uuid
language sql stable rows 20 set search_path = '' as $$
  -- First what this person was asked, which is little, and only then whether they can still decide it, which takes longer.
  with asked as materialized (
    select p.id from public.proposals p join public.approval_asks a on a.proposal_id = p.id and a.round = p.round and a.stage = p.stage
    where p.status = 'in_review' and a.user_id = p_actor
  )
  select p.id from asked join public.proposals p on p.id = asked.id where p_actor in (select private.can_decide(p))
  union all
  select s.id from private.proposal_state s where s.owner_id = p_actor and (select private.has(p_actor, 'write_proposals'))
    and (s.status in ('approved', 'sending', 'delivery_failed') or s.returned_at is not null or s.failure = 'run')
$$;

-- The number in the sidebar.
create function public.waiting_count(p_actor uuid) returns integer
language sql stable security definer set search_path = '' as $$ select count(*)::integer from private.needs(p_actor) $$;

-- One proposal as a list shows it, with the names of its owner and of whoever was asked, and how its last email went.
create function private.list_row(p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'owner_id', p.owner_id, 'status', p.status, 'company_name', p.company_name, 'client_name', p.client_name,
    'updated_at', p.updated_at, 'submitted_at', p.submitted_at, 'returned_at', p.returned_at,
    'last_error', p.last_error, 'run_id', p.run_id, 'run_started_at', p.run_started_at, 'stage', p.stage, 'stages', p.stages,
    'owner', (select o.full_name from public.profiles o where o.id = p.owner_id),
    'asked', case when p.status = 'in_review' then to_jsonb(array(
      select w.full_name from public.approval_asks a join public.profiles w on w.id = a.user_id
      where a.proposal_id = p.id and a.round = p.round and a.stage = p.stage and a.user_id in (select private.can_decide(p)) order by a.asked_at)) else '[]' end,
    'delivery', (select jsonb_build_object('outcome', d.outcome, 'error', d.error, 'last_attempt_at', d.last_attempt_at, 'pdf_path', d.pdf_path, 'pdf_error', d.pdf_error)
      from public.deliveries d where d.proposal_id = p.id order by d.created_at desc limit 1))
  from public.proposals p where p.id = p_id
$$;

-- One page of the proposals this person may see, and how many there are under each filter. What needs them comes first, with the
-- longest wait on top. After that, the last changed one.
create function public.list_proposals(p_actor uuid, p_show text, p_skip integer, p_size integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  with seen as materialized (
    select s.id, s.status, s.failure, s.submitted_at, s.updated_at, n.id is not null as waiting
    from private.seen(p_actor) s left join private.needs(p_actor) n (id) on n.id = s.id
  ), page as (
    select id, waiting, row_number() over (order by waiting desc, case when waiting then submitted_at end, updated_at desc, id) as place
    from seen where case p_show when 'draft' then status = 'draft' when 'in_review' then status = 'in_review' when 'ready' then status = 'approved'
      when 'sent' then status = 'sent' when 'failed' then failure is not null else true end
    order by place offset greatest(p_skip, 0) limit least(greatest(p_size, 1), 100)
  )
  select jsonb_build_object(
    'counts', (select jsonb_build_object('all', count(*), 'draft', count(*) filter (where status = 'draft'), 'in_review', count(*) filter (where status = 'in_review'),
      'ready', count(*) filter (where status = 'approved'), 'sent', count(*) filter (where status = 'sent'), 'failed', count(*) filter (where failure is not null)) from seen),
    'rows', coalesce((select jsonb_agg(private.list_row(id) || jsonb_build_object('waiting', waiting) order by place) from page), '[]'))
$$;

-- What the dashboard shows: for each kind of step how many there are, since when, and the first eight. The kinds are: decide (asked
-- of this person), fix, change and send (their own), waiting (their own, with an approver), and other (a failure of someone else).
create function public.dashboard(p_actor uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with can as materialized (
    select private.has(p_actor, 'write_proposals') as writes, private.has(p_actor, 'see_all_proposals') as everyone
  ), seen as materialized (
    select s.* from private.seen(p_actor) s
  ), needs as materialized (
    select n.id from private.needs(p_actor) n (id)
  ), steps as (
    select s.id, coalesce(s.submitted_at, s.updated_at) as sent, s.updated_at, case
      when s.owner_id = p_actor and can.writes then case when s.failure is not null then 'fix' when s.status = 'draft' and s.returned_at is not null then 'change'
        when s.status = 'approved' then 'send' when s.status = 'in_review' then 'waiting' end
      when s.status = 'in_review' and s.id in (select id from needs) then 'decide'
      when s.failure is not null and can.everyone then 'other' end as kind
    from seen s, can
  ), placed as (
    select id, kind, sent, row_number() over (partition by kind order by case when kind in ('decide', 'waiting') then sent end, updated_at desc, id) as place
    from steps where kind is not null
  )
  select jsonb_build_object(
    'total', (select count(*) from seen),
    'status', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) as n from seen group by status) s),
    'steps', (select coalesce(jsonb_object_agg(kind, step), '{}') from (
      select kind, jsonb_build_object('total', count(*), 'oldest', min(sent), 'rows', jsonb_agg(private.list_row(id) || jsonb_build_object('waiting', kind <> 'waiting' and kind <> 'other',
        'comment', case when kind = 'change' then (select a.comment from public.approvals a where a.proposal_id = placed.id and a.decision = 'changes_requested' order by a.decided_at desc limit 1) end)
        order by place) filter (where place <= 8)) as step
      from placed group by kind) k),
    -- Each proposal counts once, however often it was sent. A bounce is not a send.
    'sent', (select jsonb_build_object('sent', count(distinct d.proposal_id), 'delivered', count(distinct d.proposal_id) filter (where d.delivered_at is not null))
      from public.deliveries d join public.proposals p on p.id = d.proposal_id, can
      where d.outcome = 'sent' and d.sent_at > now() - interval '30 days' and (can.everyone or p.owner_id = p_actor)),
    -- The same 24 hours as the daily limit.
    'spend', (select case when can.everyone then (select jsonb_build_object('calls', count(*), 'cost', coalesce(sum(cost_usd), 0)) from public.ai_calls where created_at > now() - interval '1 day') end from can))
$$;

-- What Claude cost for one proposal. The server has checked that the person may see it.
create function public.proposal_spend(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('calls', count(*), 'cost', coalesce(sum(cost_usd), 0)) from public.ai_calls where proposal_id = p_id
$$;

-- Whether a colleague has a proposal for the same company and address. It says only that there is one.
create function public.colleague_has_one(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.proposals p join public.proposals o on private.company_key(o.company_name) = private.company_key(p.company_name)
    where p.id = p_id and o.owner_id <> p.owner_id and o.client_email = p.client_email and private.company_key(p.company_name) <> '')
$$;

-- ---------- clients ----------

-- What a search looks in, kept with each client: company, name and address, and the company's name without "Ltd", dots and capitals.
alter table public.clients add column search text generated always as (
  lower(company_name || ' ' || client_name || ' ' || email) || ' ' || private.company_key(company_name)) stored;
create index clients_by_company on public.clients (lower(company_name), id);
create index clients_company_key on public.clients (private.company_key(company_name));

-- One page of the clients that have every word of the text somewhere, with how many there are in all. An empty text finds everyone.
-- Companies that start with the text come first, then those with it in the name, then the rest. The id at the end keeps the order
-- the same from page to page when two companies have the same name.
create function public.find_clients(p_text text, p_skip integer, p_size integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  with asked as materialized (
    select lower(btrim(coalesce(p_text, ''))) as text, private.company_key(coalesce(p_text, '')) as company,
      -- Each word as a pattern. What means "anything" in a pattern is an ordinary character here.
      array(select '%' || regexp_replace(w, '([\\%_])', '\\\1', 'g') || '%' from regexp_split_to_table(lower(btrim(coalesce(p_text, ''))), '\s+') w where w <> '') as words
  ), hits as materialized (
    select c.id, lower(c.company_name) as name,
      case when starts_with(c.search, a.text) then 0 when position(a.text in lower(c.company_name)) > 0 then 1 else 2 end as rank
    from public.clients c, asked a
    -- "Adire House Ltd" also finds "Adire House".
    where c.search like all (a.words) or (a.company <> '' and position(a.company in c.search) > 0)
  ), page as (
    select id, rank, name from hits order by rank, name, id offset greatest(p_skip, 0) limit least(greatest(p_size, 1), 100)
  )
  select jsonb_build_object('total', (select count(*) from hits), 'rows', coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'client_name', c.client_name, 'company_name', c.company_name, 'email', c.email,
      'saved_at', c.saved_at, 'by', w.full_name) order by p.rank, p.name, p.id)
    from page p join public.clients c on c.id = p.id join public.profiles w on w.id = c.saved_by), '[]'))
$$;

-- What the form and the approver need to know about a client. Whether the address is saved for this company. If not, other addresses that are,
-- because a new one next to them may be a typing mistake. And the proposals for this company that the person may see: those not
-- sent yet first, then the last changed.
create function public.client_check(p_actor uuid, p_email text, p_company text, p_except uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  with asked as (select private.company_key(coalesce(p_company, '')) as company, private.is_client(p_email, p_company) as saved),
  same as materialized (
    select p.id, p.company_name, p.status, p.updated_at, p.owner_id from public.proposals p, asked
    where asked.company <> '' and private.company_key(p.company_name) = asked.company and p.id is distinct from p_except
      and (p.owner_id = p_actor or (select private.has(p_actor, 'see_all_proposals')))
  )
  select jsonb_build_object('saved', asked.saved,
    'others', case when asked.saved then '[]' else to_jsonb(array(
      select c.email from public.clients c where private.company_key(c.company_name) = asked.company order by c.saved_at desc, c.id limit 3)) end,
    'known', (select count(*) from same),
    'same', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'company', f.company_name, 'status', f.status, 'updated', f.updated_at, 'owner', o.full_name) order by f.status = 'sent', f.updated_at desc, f.id)
      from (select * from same order by status = 'sent', updated_at desc, id limit 5) f join public.profiles o on o.id = f.owner_id), '[]'))
  from asked
$$;

-- ---------- the log and the bell ----------

-- The entries this person may see, the same as the read rule of the table: of the proposals they may see, and of what has no
-- proposal their own, or all of it.
create function public.list_events(p_actor uuid, p_proposal uuid, p_failures boolean, p_skip integer, p_size integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  with hits as not materialized (
    select e.id from public.events e
    where (select private.has(p_actor, 'see_all_proposals')) and (p_proposal is null or e.proposal_id = p_proposal) and (not p_failures or e.level = 'error')
    union all
    select e.id from public.proposals p join public.events e on e.proposal_id = p.id
    where not (select private.has(p_actor, 'see_all_proposals')) and p.owner_id = p_actor and (p_proposal is null or p.id = p_proposal) and (not p_failures or e.level = 'error')
    union all
    select e.id from public.events e
    where not (select private.has(p_actor, 'see_all_proposals')) and p_proposal is null and e.proposal_id is null
      and (e.actor_id = p_actor or e.detail ->> 'owner_id' = p_actor::text) and (not p_failures or e.level = 'error')
  )
  select jsonb_build_object('total', (select count(*) from hits), 'rows', coalesce((
    select jsonb_agg(to_jsonb(e) || jsonb_build_object('actor', a.full_name, 'company', p.company_name) order by e.id desc)
    from (select id from hits order by id desc offset greatest(p_skip, 0) limit least(greatest(p_size, 1), 100)) page
    join public.events e on e.id = page.id left join public.profiles a on a.id = e.actor_id left join public.proposals p on p.id = e.proposal_id), '[]'))
$$;

-- Asked by every open page, about three times a minute: this person's newest notifications, and the newest log entry they may see,
-- which tells the page that something changed.
create function public.pulse(p_actor uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'notices', coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'proposal_id', n.proposal_id, 'kind', n.kind, 'note', n.note, 'created_at', n.created_at, 'read_at', n.read_at,
        'company', p.company_name, 'actor', a.full_name) order by n.id desc)
      from (select * from public.notifications where user_id = p_actor order by id desc limit 20) n
      join public.proposals p on p.id = n.proposal_id and (p.owner_id = p_actor or (select private.has(p_actor, 'see_all_proposals')))
      left join public.profiles a on a.id = n.actor_id), '[]'),
    'latest', coalesce(case when private.has(p_actor, 'see_all_proposals') then (select max(id) from public.events) else greatest(
      (select max(last.id) from public.proposals p, lateral (select e.id from public.events e where e.proposal_id = p.id order by e.id desc limit 1) last where p.owner_id = p_actor),
      (select max(e.id) from public.events e where e.proposal_id is null and (e.actor_id = p_actor or e.detail ->> 'owner_id' = p_actor::text))) end, 0))
$$;

-- ---------- words ----------

-- "The AI" sounded like a colleague. The texts now say what happens. As before, except for the words.

create or replace function private.check_ai_limits(p_actor uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('koya-ai-limits'));
  if (select count(*) from public.ai_calls where actor_id = p_actor and created_at > now() - interval '1 day')
     + (select count(*) from public.proposals p where p.owner_id = p_actor and private.run_is_live(p)) >= 120 then
    perform private.fail('You have reached today''s limit of 120 drafts, rewrites and checks. It frees up over the next 24 hours.');
  end if;
  if (select count(*) >= 200 or coalesce(sum(cost_usd), 0) >= 5 from public.ai_calls where created_at > now() - interval '1 day')
     or (select count(*) from public.ai_calls where created_at > now() - interval '1 day')
        + (select count(*) from public.proposals p where private.run_is_live(p)) >= 200 then
    perform private.fail('The app has reached its daily limit for writing. It frees up over the next 24 hours.');
  end if;
end $$;

create or replace function public.save_run(p_actor uuid, p_id uuid, p_run uuid, p_sections jsonb, p_instruction text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.proposals; s record; v_source text; v_inputs jsonb;
begin
  perform private.own_proposal(p_actor, p_id);
  if exists (select 1 from public.section_versions where proposal_id = p_id and run_id = p_run) then return; end if;
  v := private.live_run(p_actor, p_id, p_run);
  v_source := case when v.run_kind = 'draft' then 'draft' else 'regenerate' end;
  if v_source = 'regenerate' and (
    (select count(*) from jsonb_object_keys(p_sections)) <> 1
    or not p_sections ? v.run_kind) then
    perform private.fail('The text that came back could not be used, so nothing was changed. Try again.');
  end if;
  v_inputs := private.written_from(p_id);
  for s in select key, value from jsonb_each_text(p_sections) loop
    insert into public.section_versions
      (proposal_id, section, version, content, author_kind, author_id, source, instruction, inputs_hash, inputs, run_id)
    select p_id, s.key, coalesce(max(version), 0) + 1, s.value, 'ai', p_actor, v_source,
      nullif(btrim(p_instruction), ''), v.inputs_hash, v_inputs, p_run
    from public.section_versions where proposal_id = p_id and section = s.key;
  end loop;
  update public.proposals
  set run_id = null, run_kind = null, run_started_at = null, last_error = null where id = p_id;
  perform private.touch(p_id);
  perform private.log(p_id, p_actor, 'ai.' || v_source,
    case when v_source = 'draft' then 'Generated the full draft'
         else format('Rewrote %s', replace(v.run_kind, '_', ' ')) end,
    jsonb_build_object('instruction', nullif(btrim(p_instruction), '')));
end $$;

create or replace function public.set_drill(p_actor uuid, p_step text, p_on boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need(p_actor, 'run_drills');
  if p_on then
    insert into public.failure_drills (step, set_by) values (p_step, p_actor) on conflict do nothing;
    perform private.log(null, p_actor, 'settings.drill', format('Set the next %s step to fail once', case p_step when 'ai' then 'writing' when 'pdf' then 'PDF' else p_step end));
  else
    delete from public.failure_drills where step = p_step;
  end if;
end $$;

-- The log keeps every entry, with who and when. Only the app's own words change, never what a person typed.
update public.events set summary = regexp_replace(regexp_replace(summary, '^The AI wrote the full draft', 'Generated the full draft'), '^The AI rewrote ', 'Rewrote ')
where type in ('ai.draft', 'ai.regenerate') and summary like 'The AI %';
update public.events set summary = replace(summary, 'next AI step', 'next writing step') where type = 'settings.drill';
update public.events set summary = replace(summary, 'The AI could not be reached (failure drill)', 'Writing is not available right now (failure drill)') where type = 'ai.failed';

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
