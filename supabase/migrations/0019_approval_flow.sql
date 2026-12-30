-- An admin decides which stages a proposal goes through and who decides each one. A stage can apply only from a certain price.
-- The app asks one person at a time. Until someone changes it there is one stage for every proposal, decided by anyone who can approve.

alter table public.roles drop constraint known_permissions;
alter table public.roles add constraint known_permissions check (permissions <@ array[
  'write_proposals', 'see_all_proposals', 'approve_proposals', 'manage_clients', 'delete_proposals', 'see_team', 'set_approval_flow', 'run_drills']);
update public.roles set permissions = array_append(permissions, 'set_approval_flow') where key = 'admin';

-- ---------- where it is kept ----------

-- One row. `stages` is a list in order, such as [{"name": "Review", "from": null, "people": null}].
-- No "from" is every proposal, and no "people" is anyone who can approve. `version` goes up with every change.
create table public.approval_flow (
  one boolean primary key default true check (one),
  version integer not null default 1,
  stages jsonb not null
);
insert into public.approval_flow (stages) values ('[{"name": "Review", "from": null, "people": null}]');
alter table public.approval_flow enable row level security;
revoke all on public.approval_flow from anon, authenticated;
grant all on public.approval_flow to service_role;

-- A proposal keeps the stages it was sent with, so a change of the flow does not touch what is already waiting.
-- `round` goes up each time it is sent for approval, so a decision from an old page can be told apart.
alter table public.proposals
  add column round integer not null default 0,
  add column stages jsonb,
  add column stage integer,
  add column stage_since timestamptz;
alter table public.approvals add column round integer, add column stage integer, add column stage_name text;

-- Who was asked to decide a stage. Others in the stage may decide too, but they are not told.
create table public.approval_asks (
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  round integer not null,
  stage integer not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  asked_at timestamptz not null default now(),
  primary key (proposal_id, round, stage, user_id)
);
create index on public.approval_asks (user_id, asked_at desc);
alter table public.approval_asks enable row level security;
revoke all on public.approval_asks from anon, authenticated;
grant all on public.approval_asks to service_role;

-- What waits right now was sent to everyone who can approve, so all of them count as asked.
update public.proposals set round = 1, stage = 1, stage_since = submitted_at, stages = (select stages from public.approval_flow) where status = 'in_review';
insert into public.approval_asks (proposal_id, round, stage, user_id, asked_at)
select p.id, 1, 1, a.id, p.submitted_at from public.proposals p cross join public.profiles a
where p.status = 'in_review' and a.id <> p.owner_id and private.has(a.id, 'approve_proposals');

-- ---------- which stages, and who ----------

-- The highest amount of a price in naira, from the line the form saves ("₦2,000,000 to ₦3,000,000, half upfront").
-- src/lib/proposal/price.ts writes it. What comes on top in the terms is added: "₦4,900,000 plus ₦4,900,000 on delivery" is 9,800,000.
-- Null means that it goes through every stage. That is for another currency, for a line that is not in that form ("₦6 million"),
-- and for terms with a higher amount than the price or a short one ("9m"), because then nobody can say what the total is.
create function private.naira(p_line text) returns numeric
language sql immutable set search_path = '' as $$
  select amount + coalesce((
    select sum(replace(more[1], ',', '')::numeric)
    from regexp_matches(p_line, '(?:\m(?:plus|another|additional|extra)|\+)[^\d%]{0,20}(\d[\d,]{3,}(?:\.\d+)?)', 'gi') more), 0)
  from (
    select greatest(replace(m[1], ',', '')::numeric, replace(m[2], ',', '')::numeric) as amount
    -- After the amount: nothing, a colon, a comma that does not go on with the number, or a word that writePrice lets follow.
    from regexp_match(btrim(p_line), '^(?:₦|NGN |N)(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?)(?: to ₦(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?))?(?=$|:|,(?!\d| ?(?:000|\d{3}(?:,|$)))| (?:per|an?|each|every|monthly|yearly|before|plus|excluding|including|excl|incl)(?![[:alnum:]]))') m
  ) price
  where not exists (select from regexp_matches(p_line, '(\d[\d,]*(?:\.\d+)?)(\s?(?:k|thousand|m|mn|mil|million|b|bn|billion)\M)?', 'gi') n
    where n[2] is not null or replace(n[1], ',', '')::numeric > amount)
$$;

-- The stages of the flow that this price goes through. A price that is not in naira goes through all of them, because nothing is converted.
create function private.stages_for(p_intake jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_agg(s.stage order by s.i)
  from public.approval_flow f, jsonb_array_elements(f.stages) with ordinality s (stage, i),
    (select private.naira(p_intake ->> 'estimated_pricing') as amount) price
  where s.stage ->> 'from' is null or price.amount is null or price.amount >= (s.stage ->> 'from')::numeric
$$;

-- Everyone who may decide a stage, apart from some people. "rows 5" is for the planner: with its own guess of 1,000 it
-- compiles each of these small queries first, which takes a hundred times longer than running them.
create function private.pool(p_stage jsonb, p_except uuid[]) returns setof uuid
language sql stable rows 5 set search_path = '' as $$
  select p.id from public.profiles p
  where private.has(p.id, 'approve_proposals') and p.id <> all (p_except)
    and (p_stage ->> 'people' is null or p_stage -> 'people' ? p.id::text)
$$;

-- Each stage needs a different person. That works out if every group of stages has at least as many people as it has stages,
-- so this lists every group from one stage on, with its size and everyone who could decide something in it.
create function private.groups(p_stages jsonb, p_first integer, p_except uuid[]) returns table (size bigint, people uuid[])
language sql stable rows 5 set search_path = '' as $$
  with stage as materialized (
    select s.i::integer as i, person.id from jsonb_array_elements(p_stages) with ordinality s (stage, i)
    left join lateral private.pool(s.stage, p_except) person (id) on true
    where s.i >= p_first
  )
  select count(distinct stage.i), array_remove(array_agg(distinct stage.id), null)
  from generate_series(1, (1 << greatest(jsonb_array_length(p_stages) - p_first + 1, 0)) - 1) chosen (bits)
  join stage on (chosen.bits >> (stage.i - p_first)) & 1 = 1
  group by chosen.bits
$$;

-- Who can decide one stage. If a group of later stages has only as many people as stages, those people are kept for it.
create function private.deciders(p_stages jsonb, p_stage integer, p_except uuid[]) returns setof uuid
language sql stable rows 5 set search_path = '' as $$
  select person.id from private.pool(p_stages -> (p_stage - 1), p_except) person (id)
  where not exists (
    select 1 from private.groups(p_stages, p_stage + 1, p_except) g where person.id = any (g.people) and cardinality(g.people) <= g.size)
$$;

-- The same for a proposal that waits: never its author, nor anyone who approved an earlier stage of this round.
create function private.can_decide(v public.proposals) returns setof uuid
language sql stable rows 5 set search_path = '' as $$
  select d.id from private.deciders(v.stages, v.stage,
    array(select v.owner_id union select a.decided_by from public.approvals a where a.proposal_id = v.id and a.round = v.round)) d (id)
  where v.status = 'in_review'
$$;

-- "2. Management", for a message.
create function private.stage_label(v public.proposals) returns text
language sql immutable set search_path = '' as $$ select format('%s. %s', v.stage, v.stages -> (v.stage - 1) ->> 'name') $$;

-- Asks one more person to decide the stage a proposal is in, and returns who. Null if everyone was asked.
-- First whoever decided this stage before, because they know the proposal. Then whoever has the least waiting, then whoever was asked longest ago.
create function private.ask(p_id uuid) returns uuid
language plpgsql set search_path = '' as $$
declare v public.proposals; v_who uuid;
begin
  select * into v from public.proposals where id = p_id;
  select p.id into v_who from private.can_decide(v) c (id) join public.profiles p on p.id = c.id
  where not exists (select 1 from public.approval_asks a where a.proposal_id = v.id and a.round = v.round and a.stage = v.stage and a.user_id = c.id)
  order by
    exists (select 1 from public.approvals a where a.proposal_id = v.id and a.decided_by = c.id and a.stage_name = v.stages -> (v.stage - 1) ->> 'name') desc,
    (select count(*) from public.approval_asks a join public.proposals o on o.id = a.proposal_id and o.round = a.round and o.stage = a.stage
      where a.user_id = c.id and o.status = 'in_review'),
    (select max(a.asked_at) from public.approval_asks a where a.user_id = c.id) nulls first,
    p.full_name
  limit 1;
  if v_who is not null then
    insert into public.approval_asks (proposal_id, round, stage, user_id, asked_at) values (v.id, v.round, v.stage, v_who, clock_timestamp());
  end if;
  return v_who;
end $$;

-- Tells one person that a proposal waits for them. The note names the stage when there is more than one.
create function private.tell(v public.proposals, p_person uuid, p_kind text) returns void
language sql set search_path = '' as $$
  insert into public.notifications (user_id, proposal_id, kind, actor_id, note)
  values (p_person, v.id, p_kind, case when p_kind = 'submitted' then v.owner_id end,
    case when jsonb_array_length(v.stages) > 1 then format('%s of %s, %s', v.stage, jsonb_array_length(v.stages), v.stages -> (v.stage - 1) ->> 'name') end)
$$;

-- Nobody can decide the stage a proposal is in. Its author hears that, and whoever can change the flow.
create function private.tell_stuck(v public.proposals) returns void
language sql set search_path = '' as $$
  select private.tell(v, p.id, 'stuck') from public.profiles p where p.id = v.owner_id or private.has(p.id, 'set_approval_flow')
$$;

-- ---------- for the pages ----------

-- Who was asked and can still decide, for each of these proposals that waits: {"<proposal>": ["<person>"]}.
create function public.waiting_for(p_ids jsonb) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(p.id, array(
    select a.user_id from public.approval_asks a where a.proposal_id = p.id and a.round = p.round and a.stage = p.stage
      and a.user_id in (select private.can_decide(p)) order by a.asked_at)), '{}')
  from public.proposals p where p.status = 'in_review' and p_ids ? p.id::text
$$;

-- Whether there are enough people for the flow as it is now. Someone may have left since it was saved.
create function public.flow_has_people() returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.approval_flow f, private.groups(f.stages, 1, '{}') g where cardinality(g.people) < g.size)
$$;

-- Before sending: the stages this proposal will go through, who can decide each one, and whether there are enough people.
create function public.approval_plan(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'version', (select version from public.approval_flow),
    'stages', (select jsonb_agg(jsonb_build_object('name', s.stage -> 'name', 'from', s.stage -> 'from',
      'people', array(select private.deciders(plan.stages, s.i::integer, array[p.owner_id]))) order by s.i)
      from jsonb_array_elements(plan.stages) with ordinality s (stage, i)),
    'enough', not exists (select 1 from private.groups(plan.stages, 1, array[p.owner_id]) g where cardinality(g.people) < g.size))
  from public.proposals p, private.stages_for(p.intake) plan (stages) where p.id = p_id
$$;

-- While it waits: who can decide this stage now, and who of them was asked.
create function public.approval_state(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('can', array(select private.can_decide(p)),
    'asked', array(select a.user_id from public.approval_asks a where a.proposal_id = p.id and a.round = p.round and a.stage = p.stage
      and a.user_id in (select private.can_decide(p)) order by a.asked_at))
  from public.proposals p where p.id = p_id
$$;

-- ---------- setting the flow ----------

create function public.set_approval_flow(p_actor uuid, p_stages jsonb, p_version integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.approval_flow; s record; v_stages jsonb := '[]'; v_name text; v_from numeric; v_people jsonb; v_short bigint;
begin
  perform private.need(p_actor, 'set_approval_flow');
  select * into v from public.approval_flow for update;
  if v.version <> p_version then
    perform private.fail('Someone else changed the approval flow while this page was open, so your changes were not saved.');
  end if;
  if jsonb_typeof(p_stages) is distinct from 'array' or jsonb_array_length(p_stages) not between 1 and 8 then
    perform private.fail('The flow needs 1 to 8 stages.');
  end if;
  for s in select stage, i from jsonb_array_elements(p_stages) with ordinality x (stage, i) order by i loop
    v_name := btrim(coalesce(s.stage ->> 'name', ''));
    if v_name = '' or char_length(v_name) > 40 then perform private.fail(format('Give stage %s a name of up to 40 characters.', s.i)); end if;
    if exists (select 1 from jsonb_array_elements(v_stages) e where lower(e ->> 'name') = lower(v_name)) then
      perform private.fail(format('Two stages are called “%s”. Give each one its own name.', v_name));
    end if;
    v_from := (s.stage ->> 'from')::numeric;
    if s.i = 1 and v_from is not null then perform private.fail('The first stage has to cover every proposal, so that no price is left without an approver.'); end if;
    if v_from <= 0 or v_from > 100000000000 then perform private.fail(format('Enter an amount above zero for “%s”.', v_name)); end if;
    v_people := nullif(s.stage -> 'people', 'null');
    if v_people is not null then
      select coalesce(jsonb_agg(distinct p.id), '[]') into v_people from jsonb_array_elements_text(v_people) e (id)
        join public.profiles p on p.id::text = e.id where private.has(p.id, 'approve_proposals');
      if v_people = '[]' then perform private.fail(format('Choose at least one person for “%s”.', v_name)); end if;
    end if;
    v_stages := v_stages || jsonb_build_object('name', v_name, 'from', v_from, 'people', v_people);
  end loop;
  -- Saving a flow that no proposal could finish would stop all the work.
  select max(g.size) into v_short from private.groups(v_stages, 1, '{}') g where cardinality(g.people) < g.size;
  if v_short is not null then
    perform private.fail('Each stage needs a different person, and there are not enough people for these stages. Choose more people, or take a stage out.');
  end if;
  if v_stages = v.stages then return; end if;
  update public.approval_flow set stages = v_stages, version = version + 1;
  perform private.log(null, p_actor, 'settings.approval_flow', 'Changed the approval flow to ' || (
    select string_agg(format('%s. %s (%s, %s)', e.i, e.stage ->> 'name',
      case when e.stage ->> 'from' is null then 'every proposal' else 'from ₦' || rtrim(to_char((e.stage ->> 'from')::numeric, 'FM999,999,999,999.99'), '.') end,
      coalesce((select string_agg(p.full_name, ', ' order by p.full_name) from public.profiles p where e.stage -> 'people' ? p.id::text), 'anyone who can approve')), '; ' order by e.i)
    from jsonb_array_elements(v_stages) with ordinality e (stage, i)), jsonb_build_object('was', v.stages, 'now', v_stages));
end $$;

-- ---------- sending for approval and deciding ----------

-- As before, and it now starts the first stage. `p_flow` is the version of the flow the salesperson was shown.
drop function public.submit_proposal(uuid, uuid, integer, integer);
create function public.submit_proposal(p_actor uuid, p_id uuid, p_revision integer, p_warnings integer, p_flow integer default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.proposals; v_missing text[]; v_stages jsonb;
begin
  v := private.editable_proposal(p_actor, p_id);
  if v.revision <> p_revision then
    perform private.fail('This proposal changed since you opened it. Reload the page and check it again.');
  end if;
  select array_agg(label order by ord) into v_missing from (values
    (1, 'client_name', 'client name'), (2, 'client_email', 'client email'),
    (3, 'company_name', 'company'), (4, 'date_of_call', 'date of call'),
    (5, 'salesperson_name', 'salesperson'), (6, 'client_needs_summary', 'client needs'),
    (7, 'project_scope', 'project scope'), (8, 'goals_and_objectives', 'goals'),
    (9, 'recommended_services', 'services or deliverables'),
    (10, 'proposed_timeline', 'timeline'), (11, 'estimated_pricing', 'pricing')
  ) f (ord, key, label) where private.blank(v.intake, f.key);
  if v_missing is not null then
    perform private.fail('Still to confirm: ' || array_to_string(v_missing, ', ') || '. Fill these in before sending it for approval.');
  end if;
  if (select count(*) from public.current_sections where proposal_id = p_id) <> 6 then
    perform private.fail('Generate all six sections first.');
  end if;
  -- The lock keeps the flow as it is until this is saved.
  perform 1 from public.approval_flow where p_flow is null or version = p_flow for share;
  if not found then perform private.fail('The approval stages changed while this page was open. Look at who has to approve now, then send it again.'); end if;
  v_stages := private.stages_for(v.intake);
  if exists (select 1 from private.groups(v_stages, 1, array[p_actor]) g where cardinality(g.people) < g.size) then
    perform private.fail(case when jsonb_array_length(v_stages) = 1 then 'Nobody else can approve this proposal at the moment. Ask whoever runs the app.'
      else format('This proposal goes through %s stages, each with a different person, and there are not enough people who can approve it. Ask whoever runs the app.', jsonb_array_length(v_stages)) end);
  end if;
  update public.proposals
  set status = 'in_review', submitted_at = now(), returned_at = null, updated_at = now(),
    round = round + 1, stages = v_stages, stage = 1, stage_since = now(),
    run_id = null, run_kind = null, run_started_at = null, last_error = null
  where id = p_id;
  perform private.ask(p_id);
  perform private.log(p_id, p_actor, 'approval.requested', 'Sent for approval',
    jsonb_build_object('revision', v.revision, 'warnings_checked', p_warnings));
end $$;

-- As before, for one stage. Only the last one approves the proposal: it makes the delivery, saves the client and returns the delivery's id.
drop function public.decide_proposal(uuid, uuid, integer, text, text, boolean);
create function public.decide_proposal(
  p_actor uuid, p_id uuid, p_revision integer, p_decision text, p_comment text, p_save_client boolean default false,
  p_round integer default null, p_stage integer default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v public.proposals; v_content jsonb; v_approval uuid; v_delivery uuid; v_asked uuid; v_last record; v_final boolean;
begin
  perform private.need(p_actor, 'approve_proposals');
  select * into v from public.proposals where id = p_id for update;
  if not found then perform private.fail('This proposal does not exist.'); end if;
  if v.owner_id = p_actor then
    perform private.fail('You cannot approve your own proposal. Another approver has to decide.');
  end if;
  if v.status <> 'in_review' then
    select a.decision, pr.full_name into v_last from public.approvals a
      join public.profiles pr on pr.id = a.decided_by
      where a.proposal_id = p_id order by a.decided_at desc limit 1;
    if v_last.full_name is not null and v.status in ('approved', 'sending', 'sent', 'delivery_failed') then
      perform private.fail(format('%s already approved this proposal.', v_last.full_name));
    end if;
    perform private.fail('This proposal is no longer waiting for approval. It was decided or withdrawn.');
  end if;
  if exists (select 1 from public.approvals where proposal_id = p_id and round = v.round and decided_by = p_actor) then
    perform private.fail(format('You already approved this proposal. It now waits for someone else at %s.', private.stage_label(v)));
  end if;
  -- An old page may show an older version, an earlier stage, or the round before it was withdrawn and sent again.
  if v.revision <> p_revision or p_round is distinct from v.round or p_stage is distinct from v.stage then
    if v.revision <> p_revision or p_round is not null or jsonb_array_length(v.stages) > 1 then
      perform private.fail('This proposal changed since you opened it. Reload the page and read it again.');
    end if;
  end if;
  if not exists (select 1 from private.can_decide(v) c (id) where c.id = p_actor) then
    perform private.fail(format(case when exists (select 1 from private.pool(v.stages -> (v.stage - 1), '{}') c (id) where c.id = p_actor)
      then 'You are needed for a later stage, so someone else has to decide %s.' else 'You are not one of the people who decide %s.' end, private.stage_label(v)));
  end if;
  if p_decision = 'changes_requested' and coalesce(btrim(p_comment), '') = '' then
    perform private.fail('Say what needs to change.');
  end if;
  v_final := v.stage = jsonb_array_length(v.stages);
  -- A new client's address has to be confirmed by the last approver, not only shown to them.
  if p_decision = 'approved' and v_final and p_save_client is not true and not private.is_client(v.client_email, v.company_name) then
    perform private.fail(format('%s at %s is a new client. Confirm that the app may email %s before you approve.',
      v.client_name, v.company_name, v.client_email));
  end if;

  v_content := private.snapshot(p_id);
  insert into public.approvals (proposal_id, revision, round, stage, stage_name, decision, comment, content, content_hash, decided_by)
  values (p_id, v.revision, v.round, v.stage, v.stages -> (v.stage - 1) ->> 'name', p_decision, nullif(btrim(p_comment), ''), v_content,
    private.fingerprint(v_content), p_actor)
  returning id into v_approval;

  if p_decision = 'changes_requested' then
    update public.proposals set status = 'draft', submitted_at = null, returned_at = now(), updated_at = now() where id = p_id;
    perform private.log(p_id, p_actor, 'approval.changes_requested', 'Asked for changes',
      jsonb_build_object('revision', v.revision, 'comment', btrim(p_comment)));
  elsif not v_final then
    update public.proposals set stage = stage + 1, stage_since = now(), updated_at = now() where id = p_id;
    v_asked := private.ask(p_id);
    perform private.log(p_id, p_actor, 'approval.stage', format('Approved stage %s of %s, %s', v.stage, jsonb_array_length(v.stages), v.stages -> (v.stage - 1) ->> 'name'),
      jsonb_build_object('revision', v.revision));
    if v_asked is null then perform private.tell_stuck(p) from public.proposals p where p.id = p_id; end if;
  else
    insert into public.deliveries (proposal_id, approval_id, token, to_email)
    values (p_id, v_approval,
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), v.client_email)
    returning id into v_delivery;
    update public.proposals set status = 'approved', updated_at = now() where id = p_id;
    perform private.log(p_id, p_actor, 'approval.approved', 'Approved the proposal',
      jsonb_build_object('revision', v.revision, 'comment', nullif(btrim(p_comment), '')));
    perform private.save_client(p_actor, v.client_name, v.company_name, v.client_email, p_id);
  end if;
  return v_delivery;
end $$;

-- ---------- telling people ----------

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check
  check (kind in ('submitted', 'approved', 'changes_requested', 'not_delivered', 'pdf_failed', 'reminder', 'stuck'));

-- As before, but only the person who is asked hears about it, at each stage.
create or replace function private.notify() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v public.proposals;
begin
  select * into v from public.proposals where id = new.proposal_id;
  if not found then return new; end if;
  -- What was asked of the approvers is answered, or taken back, so nobody is still told that it waits for them.
  if new.type in ('approval.stage', 'approval.approved', 'approval.changes_requested', 'approval.withdrawn') then
    delete from public.notifications where proposal_id = v.id and kind in ('submitted', 'reminder', 'stuck');
  end if;
  if new.type = 'approval.requested' then
    -- The author has dealt with what was asked of them.
    update public.notifications set read_at = now() where proposal_id = v.id and user_id = v.owner_id and read_at is null;
  end if;
  if new.type in ('approval.requested', 'approval.stage') then
    perform private.tell(v, a.user_id, 'submitted') from public.approval_asks a where a.proposal_id = v.id and a.round = v.round and a.stage = v.stage;
  elsif new.type in ('approval.approved', 'approval.changes_requested') then
    insert into public.notifications (user_id, proposal_id, kind, actor_id, note)
    values (v.owner_id, v.id, replace(new.type, 'approval.', ''), new.actor_id, left(new.detail ->> 'comment', 2000));
  elsif new.type in ('email.bounced', 'email.failed', 'email.suppressed') and new.actor_id is null
    -- A late bounce of an older version says nothing about the one the client has.
    and v.status = 'delivery_failed' then
    insert into public.notifications (user_id, proposal_id, kind) values (v.owner_id, v.id, 'not_delivered');
  elsif new.type = 'pdf.failed' and new.actor_id is distinct from v.owner_id then
    insert into public.notifications (user_id, proposal_id, kind) values (v.owner_id, v.id, 'pdf_failed');
  end if;
  return new;
end $$;

-- As before, and on working days it also asks the next person when a stage has waited for more than a day, or when
-- nobody who was asked can still decide. If nobody at all can, the author and the admins hear that. `tell` lists what has something to email.
create or replace function public.daily_check() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v public.proposals; v_waiting jsonb := '[]'; v_tell uuid[] := '{}'; v_remind boolean; v_late boolean; v_reminded uuid[]; v_next uuid;
begin
  perform pg_advisory_xact_lock(hashtext('koya-daily-check'));
  -- The scheduler may call twice, and a second reminder on the same day helps nobody.
  v_remind := extract(isodow from now() at time zone 'Africa/Lagos') < 6
    and not exists (select 1 from private.daily_runs where at > now() - interval '12 hours');
  -- Yesterday's reminder is replaced, so they do not pile up.
  if v_remind then delete from public.notifications where kind in ('reminder', 'stuck'); end if;
  -- One that is being decided at this moment is left alone.
  for v in select * from public.proposals where status = 'in_review' order by stage_since for update skip locked loop
    v_late := v.stage_since < now() - interval '1 day';
    if v_late then v_waiting := v_waiting || jsonb_build_object('id', v.id, 'company', v.company_name, 'since', v.stage_since); end if;
    if not v_remind then continue; end if;
    v_reminded := array(select a.user_id from public.approval_asks a where a.proposal_id = v.id and a.round = v.round and a.stage = v.stage
      and a.user_id in (select private.can_decide(v)));
    if not v_late and cardinality(v_reminded) > 0 then continue; end if;
    perform private.tell(v, person, 'reminder') from unnest(v_reminded) person where v_late;
    v_next := private.ask(v.id);
    if v_next is not null then perform private.tell(v, v_next, 'submitted');
    elsif cardinality(v_reminded) = 0 then perform private.tell_stuck(v); end if;
    v_tell := v_tell || v.id;
  end loop;
  insert into private.daily_runs (waiting) values (jsonb_array_length(v_waiting));
  delete from private.daily_runs where at < now() - interval '90 days';
  return jsonb_build_object('waiting', v_waiting, 'reminded', v_remind, 'tell', to_jsonb(v_tell));
end $$;

-- As before, with the new kind.
create or replace function public.take_notification_emails(p_proposal uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_left integer; v_rows jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('koya-notification-emails'));
  delete from private.notification_emails where at < now() - interval '1 day';
  select 40 - count(*) into v_left from private.notification_emails;
  with due as (
    select n.id from public.notifications n join public.profiles p on p.id = n.user_id
    where n.proposal_id = p_proposal and n.emailed_at is null and n.read_at is null and n.created_at > now() - interval '1 hour'
      and n.kind in ('submitted', 'approved', 'changes_requested', 'not_delivered', 'reminder', 'stuck')
      and p.notify_by_email and p.role is not null
    order by n.id limit greatest(v_left, 0) for update of n skip locked
  ), taken as (
    update public.notifications n set emailed_at = now() from due where n.id = due.id returning n.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'note', t.note, 'to', p.email,
    'actor', a.full_name, 'company', pr.company_name, 'proposal_id', t.proposal_id) order by t.id), '[]'::jsonb) into v_rows
  from taken t join public.profiles p on p.id = t.user_id join public.proposals pr on pr.id = t.proposal_id
  left join public.profiles a on a.id = t.actor_id;
  insert into private.notification_emails select now() from jsonb_array_elements(v_rows);
  return v_rows;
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
