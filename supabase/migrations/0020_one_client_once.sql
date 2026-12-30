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
