-- A proposal can be written without the AI. Until now the six sections only existed once a draft was generated, so while
-- writing was not available, a new proposal could not go on. The code puts the words of the form into the sections, and the
-- salesperson goes on from there in the same editor.
-- Run it after 0028 and before the code that needs it. The code before it works with it too.

-- "form": the words come straight from the form, and nobody has edited them yet.
alter table public.section_versions drop constraint section_versions_source_check;
alter table public.section_versions add constraint section_versions_source_check check (source in ('draft', 'regenerate', 'edit', 'restore', 'rename', 'form'));

create function public.start_by_hand(p_actor uuid, p_id uuid, p_revision integer, p_sections jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.proposals;
begin
  v := private.editable_proposal(p_actor, p_id);
  if v.revision <> p_revision then
    perform private.fail('This proposal changed a moment ago. Reload the page, then try again.');
  end if;
  if exists (select 1 from public.section_versions where proposal_id = p_id) then
    perform private.fail('This proposal has its sections already. Open one to edit it.');
  end if;
  if private.blank(v.intake, 'client_name') or private.blank(v.intake, 'company_name')
     or private.blank(v.intake, 'client_email') or private.blank(v.intake, 'client_needs_summary') then
    perform private.fail('Add the client name, email, company and a summary of their needs first.');
  end if;
  if (select array_agg(key order by key) from jsonb_each_text(p_sections) where btrim(value) <> '' and length(value) <= 12000)
     is distinct from array['deliverables', 'introduction', 'next_steps', 'pricing', 'proposed_solution', 'timeline'] then
    perform private.fail('The sections could not be filled in, so nothing was changed. Try again.');
  end if;
  insert into public.section_versions (proposal_id, section, version, content, author_kind, author_id, source, inputs_hash, inputs)
  select p_id, key, 1, btrim(value), 'person', p_actor, 'form', private.hash_inputs(p_id), private.written_from(p_id) from jsonb_each_text(p_sections);
  update public.proposals set run_id = null, run_kind = null, run_started_at = null, last_error = null where id = p_id;
  perform private.touch(p_id);
  perform private.log(p_id, p_actor, 'section.form', 'Filled the sections from the form, to write them by hand');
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
