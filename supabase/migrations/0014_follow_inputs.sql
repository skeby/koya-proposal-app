-- What happens to the text when the form changes. Each section keeps the form it was written from, so the app can
-- say what changed since. A changed name is swapped in the text in the same step as the form. Run this before the
-- code that needs it is live: the code before it works with these functions too.

alter table public.proposals add column old_names jsonb not null default '[]'::jsonb;
comment on column public.proposals.old_names is 'Names the form had before, as {field, was}. Text that still has one is flagged.';
alter table public.section_versions add column inputs jsonb, add column run_id uuid;
comment on column public.section_versions.inputs is 'The form when this was written, without the client''s address, and the ids of the files.';
comment on column public.section_versions.run_id is 'The run that wrote it, so saving the same answer twice stores it once.';
alter table public.section_versions drop constraint section_versions_source_check;
alter table public.section_versions add constraint section_versions_source_check check (source in ('draft', 'regenerate', 'edit', 'restore', 'rename'));

create or replace view public.current_sections with (security_invoker = true) as
  select distinct on (proposal_id, section)
    id, proposal_id, section, version, content, author_kind, author_id, source,
    instruction, inputs_hash, created_at, inputs
  from public.section_versions
  order by proposal_id, section, version desc;

create function private.written_from(p_id uuid) returns jsonb
language sql stable set search_path = '' as $$
  select (p.intake - 'client_email') || jsonb_build_object('material', coalesce((
    select string_agg(m.id::text, ',' order by m.id::text) from public.materials m where m.proposal_id = p.id), ''))
  from public.proposals p where p.id = p_id
$$;

-- For text that is up to date, the form it was written from is the form as it is now. Older text stays unknown.
update public.section_versions s set inputs = private.written_from(p.id)
from public.proposals p where s.proposal_id = p.id and s.inputs_hash = p.inputs_hash;

-- ---------- saving what the AI wrote ----------

create or replace function private.live_run(p_actor uuid, p_id uuid, p_run uuid) returns public.proposals
language plpgsql set search_path = '' as $$
declare v public.proposals;
begin
  v := private.own_proposal(p_actor, p_id);
  if v.run_id is distinct from p_run then
    perform private.fail('A newer draft was started, so this one was not saved. Reload the page to see the newest.');
  end if;
  return v;
end $$;

-- If the first save arrived but its answer got lost, the app asks again with the same run. That is not a second save.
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
    perform private.fail('The AI''s answer could not be used, so nothing was changed. Try again.');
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
    case when v_source = 'draft' then 'The AI wrote the full draft'
         else format('The AI rewrote %s', replace(v.run_kind, '_', ' ')) end,
    jsonb_build_object('instruction', nullif(btrim(p_instruction), '')));
end $$;

-- ---------- editing ----------

-- As before, and the new version says which form it goes with.
drop function private.add_version(uuid, uuid, text, integer, text, text, text, text);
create function private.add_version(p_actor uuid, p_id uuid, p_section text, p_base integer, p_content text, p_source text, p_note text, p_hash text, p_inputs jsonb)
returns void language plpgsql set search_path = '' as $$
declare v public.proposals; v_now integer;
begin
  v := private.editable_proposal(p_actor, p_id);
  select max(version) into v_now from public.section_versions
  where proposal_id = p_id and section = p_section;
  if v_now is null then perform private.fail('Generate the proposal first.'); end if;
  if v_now <> p_base then
    perform private.fail('This section changed since you opened it, so nothing was saved. Look at the newer version, then try again.');
  end if;
  insert into public.section_versions
    (proposal_id, section, version, content, author_kind, author_id, source, inputs_hash, inputs)
  values (p_id, p_section, v_now + 1, p_content, 'person', p_actor, p_source, p_hash, p_inputs);
  update public.proposals set last_error = null where id = p_id;
  perform private.touch(p_id);
  perform private.log(p_id, p_actor, 'section.' || p_source, p_note,
    jsonb_build_object('section', p_section, 'version', v_now + 1));
end $$;

-- Changing a word does not mean that the section was compared with the new scope, so it stays marked. Saving the same
-- text again does: that is what the button "It still fits" sends.
create or replace function public.edit_section(p_actor uuid, p_id uuid, p_section text, p_base integer, p_content text) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.current_sections; v_same boolean;
begin
  if coalesce(btrim(p_content), '') = '' then perform private.fail('A section cannot be empty.'); end if;
  perform private.own_proposal(p_actor, p_id);
  select * into c from public.current_sections where proposal_id = p_id and section = p_section;
  v_same := btrim(p_content) = c.content;
  perform private.add_version(p_actor, p_id, p_section, p_base, btrim(p_content), 'edit',
    format(case when v_same then 'Confirmed that %s still fits' else 'Edited %s' end, replace(p_section, '_', ' ')),
    case when v_same then private.hash_inputs(p_id) else c.inputs_hash end,
    case when v_same then private.written_from(p_id) else c.inputs end);
end $$;

create or replace function public.restore_section(p_actor uuid, p_id uuid, p_section text, p_base integer, p_version integer) returns void
language plpgsql security definer set search_path = '' as $$
declare s public.section_versions;
begin
  select * into s from public.section_versions
  where proposal_id = p_id and section = p_section and version = p_version;
  if not found then perform private.fail('That version does not exist.'); end if;
  perform private.add_version(p_actor, p_id, p_section, p_base, s.content, 'restore',
    format('Restored version %s of %s', p_version, replace(p_section, '_', ' ')), s.inputs_hash, s.inputs);
end $$;

-- ---------- changing the form ----------

-- `p_texts` holds the sections in which the app swapped a changed name, worked out from the same revision. They are saved
-- together with the form or not at all. The old text stays in the history.
drop function public.update_intake(uuid, uuid, jsonb, integer);
create function public.update_intake(p_actor uuid, p_id uuid, p_intake jsonb, p_revision integer, p_texts jsonb default '{}'::jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.proposals; v_changed text[]; v_hash text; s record; c public.current_sections; v_named text[] := '{}';
begin
  v := private.editable_proposal(p_actor, p_id);
  if v.revision <> p_revision then
    perform private.fail('This proposal changed in another tab. Reload the page, then make your change again.');
  end if;
  select array_agg(k order by k) into v_changed
  from jsonb_object_keys(p_intake) k where p_intake ->> k is distinct from v.intake ->> k;
  if v_changed is null then return; end if;
  update public.proposals set intake = p_intake, old_names = (
    select coalesce(jsonb_agg(x order by n), '[]'::jsonb) from (
      select x, max(n) n from (
        select x, n from jsonb_array_elements(v.old_names) with ordinality o(x, n)
        union all
        select jsonb_build_object('field', k, 'was', v.intake ->> k), 1000 from unnest(array['company_name', 'client_name', 'salesperson_name']) k
        where k = any (v_changed) and btrim(coalesce(v.intake ->> k, '')) <> ''
      ) every group by x order by max(n) desc limit 20
    ) kept) where id = p_id;
  v_hash := private.hash_inputs(p_id);
  for s in select key, value from jsonb_each_text(p_texts) order by key loop
    select * into c from public.current_sections where proposal_id = p_id and section = s.key;
    if not found or c.content = s.value or btrim(s.value) = '' then continue; end if;
    insert into public.section_versions
      (proposal_id, section, version, content, author_kind, author_id, source, inputs_hash, inputs)
    values (p_id, s.key, c.version + 1, s.value, c.author_kind, p_actor, 'rename',
      case when c.inputs_hash = v.inputs_hash then v_hash else c.inputs_hash end, c.inputs);
    v_named := v_named || replace(s.key, '_', ' ');
  end loop;
  perform private.touch(p_id);
  perform private.log(p_id, p_actor, 'inputs.changed', 'Changed the inputs',
    jsonb_build_object('fields', to_jsonb(v_changed)));
  if cardinality(v_named) > 0 then
    perform private.log(p_id, p_actor, 'section.rename', format('Updated the name in %s', array_to_string(v_named, ', ')));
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
