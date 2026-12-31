-- A stage can start from an amount in more than one currency: "from" is the amount in naira, as before, and "also" holds the others,
-- such as {"USD": 3000}. Nothing is converted, because a rate that changes every day could change who has to approve. A price in a
-- currency without an amount still goes through the stage. Flows and proposals saved before this have no "also" and work as they did.
-- Run it before the code that needs it. The version before it goes on working.

-- How a price in this currency starts, the same as in src/lib/proposal/price.ts. Null for any other text.
create function private.mark(p_code text) returns text
language sql immutable set search_path = '' as $$
  select case p_code when 'NGN' then '₦' when 'USD' then '$' when 'GBP' then '£' when 'EUR' then '€' when 'GHS' then 'GHS ' when 'KES' then 'KES ' when 'ZAR' then 'ZAR ' when 'XOF' then 'XOF ' end
$$;

-- The currency that a sign or a word in a price stands for.
create function private.currency(p_word text) returns text
language sql immutable set search_path = '' as $$
  select case
    when w in ('₦', 'n', '=n=', '#', 'ngn', 'naira') then 'NGN'
    when w in ('$', 'usd') or w like 'dollar%' then 'USD'
    when w in ('£', 'gbp') or w like 'pound%' then 'GBP'
    when w in ('€', 'eur') or w like 'euro%' then 'EUR'
    when w in ('₵', 'ghs') or w like 'cedi%' then 'GHS'
    when w in ('kes', 'ksh') or w like 'shilling%' then 'KES'
    when w in ('r', 'zar') or w like 'rand%' then 'ZAR'
    when w in ('xof', 'cfa') or w like 'franc%' then 'XOF' end
  from lower(btrim(p_word)) w
$$;

-- The currency and the highest amount of a price, from the line the form saves ("$2,000 to $3,000, half upfront").
-- src/lib/proposal/price.ts writes it. What comes on top in the terms is added: "₦4,900,000 plus ₦4,900,000 on delivery" is 9,800,000.
-- No row means that it goes through every stage. That is for a line that is not in that form ("₦6 million"), for terms with a
-- higher amount than the price or a short one ("9m"), and for two currencies in one price, because then nobody can say what the total is.
-- "rows 1" is for the planner: with its own guess of 1,000 it compiles the small query below first, which takes a hundred times longer.
create function private.price_of(p_line text) returns table (currency text, amount numeric)
language sql immutable rows 1 set search_path = '' as $$
  select price.currency, price.amount + coalesce((
    select sum(replace(more[1], ',', '')::numeric)
    from regexp_matches(p_line, '(?:\m(?:plus|another|additional|extra)|\+)[^\d%]{0,20}(\d[\d,]{3,}(?:\.\d+)?)', 'gi') more), 0)
  from (
    select private.currency(m[1]) as currency, greatest(replace(m[2], ',', '')::numeric, replace(m[4], ',', '')::numeric) as amount
    -- After the amount: nothing, a colon, a comma that does not go on with the number, or a word that writePrice lets follow.
    from regexp_match(btrim(p_line), '^(₦|\$|£|€|NGN |N|GHS |KES |ZAR |XOF )(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?)(?: to (₦|\$|£|€|GHS |KES |ZAR |XOF )(\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?))?(?=$|:|,(?!\d| ?(?:000|\d{3}(?:,|$)))| (?:per|an?|each|every|monthly|yearly|before|plus|excluding|including|excl|incl)(?![[:alnum:]]))') m
    where m is not null and (m[3] is null or private.currency(m[3]) = private.currency(m[1]))
  ) price
  where not exists (select from regexp_matches(p_line, '(\d[\d,]*(?:\.\d+)?)(\s?(?:k|thousand|m|mn|mil|million|b|bn|billion)\M)?', 'gi') n
      where n[2] is not null or replace(n[1], ',', '')::numeric > price.amount)
    and not exists (select from regexp_matches(p_line, '(₦|\$|£|€|₵|=N=|#(?=\d)|\m[NR](?=\s?\d)|(?<![[:alpha:]])(?:NGN|USD|GBP|EUR|GHS|KES|KSh|ZAR|XOF|CFA|naira|dollars?|pounds?|euros?|cedis?|shillings?|rands?|francs?)(?![[:alpha:]]))', 'gi') c
      where private.currency(c[1]) <> price.currency)
$$;

-- "₦5,000,000 or $3,000", for the log.
create function private.limits_in_words(p_stage jsonb) returns text
language sql immutable set search_path = '' as $$
  select string_agg(private.mark(l.code) || rtrim(to_char(l.amount, 'FM999,999,999,999.99'), '.'), ' or ' order by l.i)
  from (select code, i, case when code = 'NGN' then p_stage ->> 'from' else p_stage -> 'also' ->> code end::numeric as amount
    from unnest(array['NGN', 'USD', 'GBP', 'EUR', 'GHS', 'KES', 'ZAR', 'XOF']) with ordinality c (code, i)) l
  where l.amount is not null
$$;

-- The stages of the flow that this price goes through: all of them if the price cannot be read for certain, and each one that has no
-- amount for its currency.
create or replace function private.stages_for(p_intake jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_agg(s.stage order by s.i)
  from public.approval_flow f cross join lateral jsonb_array_elements(f.stages) with ordinality s (stage, i)
    left join private.price_of(p_intake ->> 'estimated_pricing') price on true
  where s.stage ->> 'from' is null
    or coalesce(price.amount >= (case when price.currency = 'NGN' then s.stage ->> 'from' else s.stage -> 'also' ->> price.currency end)::numeric, true)
$$;
drop function private.naira(text);

-- As before, with the amounts in other currencies, so the page can say why a stage is there.
create or replace function public.approval_plan(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'version', (select version from public.approval_flow),
    'stages', (select jsonb_agg(jsonb_build_object('name', s.stage -> 'name', 'from', s.stage -> 'from', 'also', coalesce(s.stage -> 'also', '{}'),
      'people', array(select private.deciders(plan.stages, s.i::integer, array[p.owner_id]))) order by s.i)
      from jsonb_array_elements(plan.stages) with ordinality s (stage, i)),
    'enough', not exists (select 1 from private.groups(plan.stages, 1, array[p.owner_id]) g where cardinality(g.people) < g.size))
  from public.proposals p, private.stages_for(p.intake) plan (stages) where p.id = p_id
$$;

-- As before, with the amounts in other currencies.
create or replace function public.set_approval_flow(p_actor uuid, p_stages jsonb, p_version integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.approval_flow; s record; v_stages jsonb := '[]'; v_name text; v_from numeric; v_also jsonb; v_people jsonb; v_short bigint;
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
    -- Amounts in other currencies only belong to a stage that has one in naira.
    v_also := case when v_from is null then '{}' else coalesce(nullif(s.stage -> 'also', 'null'), '{}') end;
    if jsonb_typeof(v_also) <> 'object' or exists (select 1 from jsonb_each(v_also) a where jsonb_typeof(a.value) <> 'number' or a.key = 'NGN' or private.mark(a.key) is null) then
      perform private.fail(format('Check the amounts for “%s”.', v_name));
    end if;
    if exists (select 1 from jsonb_each_text(v_also) a where a.value::numeric <= 0 or a.value::numeric > 100000000000) then
      perform private.fail(format('Enter an amount above zero for “%s”.', v_name));
    end if;
    v_people := nullif(s.stage -> 'people', 'null');
    if v_people is not null then
      select coalesce(jsonb_agg(distinct p.id), '[]') into v_people from jsonb_array_elements_text(v_people) e (id)
        join public.profiles p on p.id::text = e.id where private.has(p.id, 'approve_proposals');
      if v_people = '[]' then perform private.fail(format('Choose at least one person for “%s”.', v_name)); end if;
    end if;
    v_stages := v_stages || (jsonb_build_object('name', v_name, 'from', v_from, 'people', v_people)
      || case when v_also = '{}' then '{}' else jsonb_build_object('also', v_also) end);
  end loop;
  -- Saving a flow that no proposal could finish would stop all the work.
  select max(g.size) into v_short from private.groups(v_stages, 1, '{}') g where cardinality(g.people) < g.size;
  if v_short is not null then
    perform private.fail('Each stage needs a different person, and there are not enough people for these stages. Choose more people, or take a stage out.');
  end if;
  if v_stages = v.stages then return; end if;
  update public.approval_flow set stages = v_stages, version = version + 1 where one;
  perform private.log(null, p_actor, 'settings.approval_flow', 'Changed the approval flow to ' || (
    select string_agg(format('%s. %s (%s, %s)', e.i, e.stage ->> 'name',
      case when e.stage ->> 'from' is null then 'every proposal' else 'from ' || private.limits_in_words(e.stage) end,
      coalesce((select string_agg(p.full_name, ', ' order by p.full_name) from public.profiles p where e.stage -> 'people' ? p.id::text), 'anyone who can approve')), '; ' order by e.i)
    from jsonb_array_elements(v_stages) with ordinality e (stage, i)), jsonb_build_object('was', v.stages, 'now', v_stages));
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
