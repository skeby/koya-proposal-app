-- "Palmgrove Dental" and "PALMGROVE  DENTAL LTD." with the same address are one client, not two.

-- A company's name without what people write differently: capitals, spaces, dots, apostrophes and "Ltd".
-- src/lib/clients.ts has the same rule for the pages, and a test compares the two.
create function private.company_key(p_name text) returns text
language sql immutable set search_path = '' as $$
  select case when bare = '' then lower(btrim(p_name)) else bare end from (
    select regexp_replace(btrim(regexp_replace(regexp_replace(lower(p_name), '[''’.]', '', 'g'), '[^[:alnum:]]+', ' ', 'g')),
      ' (ltd|limited|plc|inc|llc|nig|nigeria)( (ltd|limited|plc))?$', '')) n (bare)
$$;

-- If a company was saved twice under one address, the first one stays. Activity says what was taken out.
with gone as (
  delete from public.clients c using public.clients older
  where c.email = older.email and private.company_key(c.company_name) = private.company_key(older.company_name)
    and (older.saved_at, older.id) < (c.saved_at, c.id)
  returning c.id, c.client_name, c.company_name, c.email
)
select private.log(null, null, 'client.removed', format('Removed %s at %s from the clients, because %s was saved twice for this company',
  client_name, company_name, email)) from (select distinct on (id) * from gone) g;
drop index public.clients_once;
create unique index clients_once on public.clients (email, private.company_key(company_name));

create or replace function private.is_client(p_email text, p_company text) returns boolean
language sql stable set search_path = '' as $$
  select exists (select 1 from public.clients
    where email = lower(btrim(p_email)) and private.company_key(company_name) = private.company_key(p_company));
$$;

-- As before. True if the client is new. Saving one who is already there changes nothing.
create or replace function private.save_client(p_actor uuid, p_name text, p_company text, p_email text, p_proposal uuid)
returns boolean language plpgsql set search_path = '' as $$
begin
  insert into public.clients (client_name, company_name, email, saved_by)
  values (btrim(p_name), btrim(p_company), lower(btrim(p_email)), p_actor)
  on conflict (email, private.company_key(company_name)) do nothing;
  if not found then return false; end if;
  perform private.log(p_proposal, p_actor, 'client.saved',
    format('Saved %s at %s as a client. The app may email %s', btrim(p_name), btrim(p_company), lower(btrim(p_email))));
  return true;
end $$;

-- As before, and it says which name the client is saved under.
create or replace function public.add_client(p_actor uuid, p_name text, p_company text, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.need(p_actor, 'manage_clients');
  if coalesce(btrim(p_name), '') = '' or coalesce(btrim(p_company), '') = '' then
    perform private.fail('Enter the client''s name and company.');
  end if;
  if coalesce(lower(btrim(p_email)), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(btrim(p_email)) > 254 then
    perform private.fail('Enter a full email address, such as ada@example.com.');
  end if;
  if not private.save_client(p_actor, p_name, p_company, p_email, null) then
    perform private.fail(format('%s is already saved for %s.', lower(btrim(p_email)), (select c.company_name from public.clients c
      where c.email = lower(btrim(p_email)) and private.company_key(c.company_name) = private.company_key(p_company))));
  end if;
end $$;

-- ---------- saving the approval flow ----------

-- As before, with "where one". Supabase refuses an update without "where" when the app calls it, even on a table with one row.
create or replace function public.set_approval_flow(p_actor uuid, p_stages jsonb, p_version integer) returns void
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
  update public.approval_flow set stages = v_stages, version = version + 1 where one;
  perform private.log(null, p_actor, 'settings.approval_flow', 'Changed the approval flow to ' || (
    select string_agg(format('%s. %s (%s, %s)', e.i, e.stage ->> 'name',
      case when e.stage ->> 'from' is null then 'every proposal' else 'from ₦' || rtrim(to_char((e.stage ->> 'from')::numeric, 'FM999,999,999,999.99'), '.') end,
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
