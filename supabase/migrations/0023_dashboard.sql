-- The new dashboard: what the proposals in each step are worth, what was sent each day, how long each step takes, and the latest entries
-- of the log. It only adds to what the function gives back, apart from the cost of writing, which moves to Activity. The app that is
-- online keeps working on this.

-- The currency and the amount of a price, from the line the form saves (src/lib/proposal/price.ts writes it). Of a range it is the lower
-- amount, so a total never promises more than is sure. What comes on top in the terms is left out. Null if there is no clear price.
create function private.worth(p_line text) returns text[]
language sql immutable set search_path = '' as $$
  select array[case when btrim(m[1]) in ('N', 'NGN') then '₦' else btrim(m[1]) end, replace(m[2], ',', '')]
  from regexp_match(btrim(p_line), '^(₦|NGN |N|\$|£|€|GHS |KES |ZAR |XOF )(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?)(?=$|:|,(?!\d| ?(?:000|\d{3}(?:,|$)))| (?:to|per|an?|each|every|monthly|yearly|before|plus|excluding|including|excl|incl)(?![[:alnum:]]))') m
$$;
alter table public.proposals
  add column worth_in text generated always as ((private.worth(intake ->> 'estimated_pricing'))[1]) stored,
  add column worth numeric generated always as ((private.worth(intake ->> 'estimated_pricing'))[2]::numeric) stored;

-- The last 30 days in Lagos, with today as the last one.
create function private.month_start() returns timestamptz
language sql stable set search_path = '' as $$ select ((now() at time zone 'Africa/Lagos')::date - 29)::timestamp at time zone 'Africa/Lagos' $$;

-- The newest entries of the log that a person may see, by the same rules as list_events. The ten newest are always among them.
create function private.latest(p_actor uuid) returns setof bigint
language sql stable rows 20 set search_path = '' as $$
  (select e.id from public.events e where (select private.has(p_actor, 'see_all_proposals')) order by e.id desc limit 10)
  union all
  select l.id from public.proposals p, lateral (select e.id from public.events e where e.proposal_id = p.id order by e.id desc limit 10) l
  where not (select private.has(p_actor, 'see_all_proposals')) and p.owner_id = p_actor
  union all
  (select e.id from public.events e where not (select private.has(p_actor, 'see_all_proposals')) and e.proposal_id is null
    and (e.actor_id = p_actor or e.detail ->> 'owner_id' = p_actor::text) order by e.id desc limit 10)
$$;

-- As before, with the price.
-- One proposal as a list shows it, with the names of its owner and of whoever was asked, and how its last email went.
create or replace function private.list_row(p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'owner_id', p.owner_id, 'status', p.status, 'company_name', p.company_name, 'client_name', p.client_name,
    'updated_at', p.updated_at, 'submitted_at', p.submitted_at, 'returned_at', p.returned_at,
    'price', p.intake ->> 'estimated_pricing', 'last_error', p.last_error, 'run_id', p.run_id, 'run_started_at', p.run_started_at, 'stage', p.stage, 'stages', p.stages,
    'owner', (select o.full_name from public.profiles o where o.id = p.owner_id),
    'asked', case when p.status = 'in_review' then to_jsonb(array(
      select w.full_name from public.approval_asks a join public.profiles w on w.id = a.user_id
      where a.proposal_id = p.id and a.round = p.round and a.stage = p.stage and a.user_id in (select private.can_decide(p)) order by a.asked_at)) else '[]' end,
    'delivery', (select jsonb_build_object('outcome', d.outcome, 'error', d.error, 'last_attempt_at', d.last_attempt_at, 'pdf_path', d.pdf_path, 'pdf_error', d.pdf_error)
      from public.deliveries d where d.proposal_id = p.id order by d.created_at desc limit 1))
  from public.proposals p where p.id = p_id
$$;

-- What the dashboard shows: for each kind of step how many there are, since when, and the first eight. The kinds are: decide (asked
-- of this person), fix, change and send (their own), waiting (their own, with an approver), and other (a failure of someone else).
create or replace function public.dashboard(p_actor uuid) returns jsonb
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
  ), month as materialized (
    -- Every proposal sent in the last 30 days, once, on the day it was last sent. A bounce is not a send.
    select distinct on (d.proposal_id) d.sent_at, d.delivered_at, p.worth_in, p.worth
    from public.deliveries d join public.proposals p on p.id = d.proposal_id, can
    where d.outcome = 'sent' and d.sent_at >= private.month_start() and (can.everyone or p.owner_id = p_actor)
    order by d.proposal_id, d.sent_at desc
  ), days as (
    select day, worth_in, count(*) as n, sum(worth) as sum from (select (sent_at at time zone 'Africa/Lagos')::date as day, worth_in, worth from month) m group by day, worth_in
  ), took as (
    -- How long each step took, for proposals that reached the client for the first time in those 30 days. A new version later is not counted:
    -- its time would run from the very first day.
    select extract(epoch from asked.at - p.created_at) as write, extract(epoch from a.decided_at - asked.at) as approve, extract(epoch from d.sent_at - a.decided_at) as send,
      extract(epoch from d.sent_at - p.created_at) as total
    from public.deliveries d join public.proposals p on p.id = d.proposal_id join public.approvals a on a.id = d.approval_id,
      lateral (select min(e.created_at) as at from public.events e where e.proposal_id = p.id and e.type = 'approval.requested') asked, can
    where d.outcome = 'sent' and d.sent_at >= private.month_start() and (can.everyone or p.owner_id = p_actor) and asked.at is not null
      and not exists (select from public.deliveries o where o.proposal_id = d.proposal_id and o.sent_at < d.sent_at)
  )
  select jsonb_build_object(
    'total', (select count(*) from seen),
    'status', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) as n from seen group by status) s),
    'steps', (select coalesce(jsonb_object_agg(kind, step), '{}') from (
      select kind, jsonb_build_object('total', count(*), 'oldest', min(sent), 'rows', jsonb_agg(private.list_row(id) || jsonb_build_object('waiting', kind <> 'waiting' and kind <> 'other',
        'comment', case when kind = 'change' then (select a.comment from public.approvals a where a.proposal_id = placed.id and a.decision = 'changes_requested' order by a.decided_at desc limit 1) end)
        order by place) filter (where place <= 8)) as step
      from placed group by kind) k),
    -- How many went wrong, for each kind of failure.
    'failed', (select coalesce(jsonb_object_agg(failure, n), '{}') from (select failure, count(*) as n from seen where failure is not null group by failure) f),
    -- Since when the one that waits longest is in review, whoever has to decide it.
    'reviewed', (select min(submitted_at) from seen where status = 'in_review'),
    'sent', (select jsonb_build_object('sent', count(*), 'delivered', count(delivered_at)) from month),
    -- What the proposals in each status are worth, for each currency on its own. Nothing is converted. Those without a price have no currency.
    'worth', (select coalesce(jsonb_agg(jsonb_build_object('status', status, 'in', worth_in, 'n', n, 'sum', sum)), '[]') from (
      select p.status, p.worth_in, count(*) as n, sum(p.worth) as sum from public.proposals p, can where p.status <> 'sent' and (can.everyone or p.owner_id = p_actor) group by p.status, p.worth_in) w),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', day, 'in', worth_in, 'n', n, 'sum', sum) order by day), '[]') from days),
    -- The middle value and not the average: one proposal that waited over a weekend would hide how long it usually takes.
    'took', (select jsonb_build_object('n', count(*), 'write', percentile_cont(0.5) within group (order by write), 'approve', percentile_cont(0.5) within group (order by approve),
      'send', percentile_cont(0.5) within group (order by send), 'total', percentile_cont(0.5) within group (order by total)) from took),
    'latest', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'proposal_id', e.proposal_id, 'type', e.type, 'level', e.level, 'summary', e.summary, 'created_at', e.created_at,
        'actor_id', e.actor_id, 'actor', a.full_name, 'company', p.company_name) order by e.id desc), '[]')
      from (select id from private.latest(p_actor) l (id) order by id desc limit 10) newest join public.events e on e.id = newest.id
      left join public.profiles a on a.id = e.actor_id left join public.proposals p on p.id = e.proposal_id))
$$;

-- What writing cost in the last 24 hours, the same time as the daily limit. For whoever runs the app.
create function public.day_spend(p_actor uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when private.has(p_actor, 'run_drills') then
    (select jsonb_build_object('calls', count(*), 'cost', coalesce(sum(cost_usd), 0)) from public.ai_calls where created_at > now() - interval '1 day') end
$$;

-- Supabase opens new functions in this schema to browsers, so this is repeated in every migration.
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;
revoke all on all functions in schema private from anon;
revoke all on all functions in schema private from public;
grant execute on function private.my_role() to authenticated;
grant execute on function private.can_see(uuid) to authenticated;
grant execute on all functions in schema private to service_role;
grant execute on function private.i_can(text) to authenticated;
