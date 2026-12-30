-- Search on the lists of proposals and activity, the same way as on the clients: every word has to be there somewhere, in any order.
-- Both functions get one more argument at the end that may be left out, so the app that is online keeps working on this.

-- Each word as a pattern. What means "anything" in a pattern is an ordinary character here. No words: an empty list, which fits everything.
create function private.patterns(p_text text) returns text[]
language sql immutable set search_path = '' as $$
  select array(select '%' || regexp_replace(w, '([\\%_])', '\\\1', 'g') || '%' from regexp_split_to_table(lower(btrim(coalesce(p_text, ''))), '\s+') w where w <> '')
$$;

-- What a search for a proposal looks in, kept with each one: company, client and address, and the company without "Ltd", dots and capitals.
alter table public.proposals add column search text generated always as (
  lower(coalesce(intake ->> 'company_name', '') || ' ' || coalesce(intake ->> 'client_name', '') || ' ' || coalesce(intake ->> 'client_email', ''))
  || ' ' || private.company_key(coalesce(intake ->> 'company_name', ''))) stored;

drop function public.list_proposals(uuid, text, integer, integer);
-- The words are worked out once, in a select of their own. Without it that happens for every row, which took seconds.
-- As before, and with a text only the proposals that have it, in what was kept above or in the salesperson's name. The numbers under
-- the filters then count those too.
create function public.list_proposals(p_actor uuid, p_show text, p_skip integer, p_size integer, p_text text default '') returns jsonb
language sql stable security definer set search_path = '' as $$
  with found as materialized (
    select p.id from public.proposals p join public.profiles o on o.id = p.owner_id
    where btrim(coalesce(p_text, '')) <> '' and (p.search || ' ' || lower(o.full_name) like all ((select private.patterns(p_text))::text[])
      or ((select private.company_key(p_text)) <> '' and position((select private.company_key(p_text)) in p.search) > 0))
  ), seen as materialized (
    select s.id, s.status, s.failure, s.submitted_at, s.updated_at, n.id is not null as waiting
    from private.seen(p_actor) s left join private.needs(p_actor) n (id) on n.id = s.id
    where btrim(coalesce(p_text, '')) = '' or s.id in (select id from found)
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

drop function public.list_events(uuid, uuid, boolean, integer, integer);
-- As before, and with a text only the entries that have it: in what happened, in the company and client it is about, or in who did it.
create function public.list_events(p_actor uuid, p_proposal uuid, p_failures boolean, p_skip integer, p_size integer, p_text text default '') returns jsonb
language sql stable security definer set search_path = '' as $$
  with visible as not materialized (
    select e.id, e.summary, e.actor_id, e.proposal_id from public.events e
    where (select private.has(p_actor, 'see_all_proposals')) and (p_proposal is null or e.proposal_id = p_proposal) and (not p_failures or e.level = 'error')
    union all
    select e.id, e.summary, e.actor_id, e.proposal_id from public.proposals p join public.events e on e.proposal_id = p.id
    where not (select private.has(p_actor, 'see_all_proposals')) and p.owner_id = p_actor and (p_proposal is null or p.id = p_proposal) and (not p_failures or e.level = 'error')
    union all
    select e.id, e.summary, e.actor_id, e.proposal_id from public.events e
    where not (select private.has(p_actor, 'see_all_proposals')) and p_proposal is null and e.proposal_id is null
      and (e.actor_id = p_actor or e.detail ->> 'owner_id' = p_actor::text) and (not p_failures or e.level = 'error')
  ), found as materialized (
    select v.id from visible v left join public.proposals p on p.id = v.proposal_id left join public.profiles a on a.id = v.actor_id
    where btrim(coalesce(p_text, '')) <> '' and lower(v.summary) || ' ' || coalesce(p.search, '') || ' ' || lower(coalesce(a.full_name, '')) like all ((select private.patterns(p_text))::text[])
  ), hits as not materialized (
    select id from visible where btrim(coalesce(p_text, '')) = ''
    union all
    select id from found
  )
  select jsonb_build_object('total', (select count(*) from hits), 'rows', coalesce((
    select jsonb_agg(to_jsonb(e) || jsonb_build_object('actor', a.full_name, 'company', p.company_name) order by e.id desc)
    from (select id from hits order by id desc offset greatest(p_skip, 0) limit least(greatest(p_size, 1), 100)) page
    join public.events e on e.id = page.id left join public.profiles a on a.id = e.actor_id left join public.proposals p on p.id = e.proposal_id), '[]'))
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
