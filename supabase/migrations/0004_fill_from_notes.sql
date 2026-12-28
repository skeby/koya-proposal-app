-- Filling the form from pasted notes and files, before a proposal exists.

-- ---------- one place for the daily Claude limits ----------

-- The lock makes calls that start at the same moment count each other.
create function private.check_ai_limits(p_actor uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('koya-ai-limits'));
  if (select count(*) from public.ai_calls
      where actor_id = p_actor and created_at > now() - interval '1 day') >= 60 then
    perform private.fail('You have reached today''s limit of 60 Claude calls. It frees up over the next 24 hours.');
  end if;
  if (select count(*) >= 200 or coalesce(sum(cost_usd), 0) >= 5 from public.ai_calls
      where created_at > now() - interval '1 day') then
    perform private.fail('The app has reached its daily Claude limit. It frees up over the next 24 hours.');
  end if;
end $$;

create or replace function public.begin_run(p_actor uuid, p_id uuid, p_kind text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v public.proposals; v_run uuid := gen_random_uuid();
begin
  v := private.editable_proposal(p_actor, p_id);
  if private.blank(v.intake, 'client_name') or private.blank(v.intake, 'company_name')
     or private.blank(v.intake, 'client_email') or private.blank(v.intake, 'client_needs_summary') then
    perform private.fail('Add the client name, email, company and a summary of their needs first.');
  end if;
  perform private.check_ai_limits(p_actor);
  update public.proposals
  set run_id = v_run, run_kind = p_kind, run_started_at = now(), last_error = null
  where id = p_id;
  return v_run;
end $$;

-- ---------- a fill ----------

-- Written before Claude is called, at the most it could cost, so a call that is cut off
-- still counts and can be found. finish_fill replaces it with what happened.
create function public.begin_fill(p_actor uuid, p_model text, p_most numeric) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_call bigint;
begin
  perform private.need_role(p_actor, 'salesperson');
  perform private.check_ai_limits(p_actor);
  insert into public.ai_calls (actor_id, proposal_id, purpose, model, input_tokens, output_tokens, cost_usd, ok, error, duration_ms)
  values (p_actor, null, 'fill', p_model, 0, 0, p_most, false, 'did not finish', 0)
  returning id into v_call;
  return v_call;
end $$;

create function public.finish_fill(
  p_actor uuid, p_call bigint, p_in integer, p_out integer, p_cost numeric, p_ok boolean, p_error text, p_raw text, p_ms integer
) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.ai_calls
  set input_tokens = p_in, output_tokens = p_out, cost_usd = p_cost, ok = p_ok, error = left(p_raw, 500), duration_ms = p_ms
  where id = p_call and actor_id = p_actor and purpose = 'fill' and error = 'did not finish';
  if not found then return; end if;
  if not p_ok then
    perform private.log(null, p_actor, 'fill.failed', format('Filling the form from notes failed. %s', p_error),
      jsonb_build_object('step', 'claude', 'raw', left(p_raw, 500)), 'error');
  end if;
end $$;

-- A failed fill has no proposal yet, so the person it happened to can see it by name.
create policy "own events without a proposal" on public.events for select to authenticated
  using (proposal_id is null and actor_id = (select auth.uid()) and (select private.my_role()) is not null);

-- ---------- saving the proposal together with its notes ----------

-- All of it or none of it: a proposal never loses the notes it was filled from.
drop function public.create_proposal(uuid, jsonb);
create function public.create_proposal(p_actor uuid, p_intake jsonb, p_notes jsonb default '[]'::jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; n jsonb;
begin
  perform private.need_role(p_actor, 'salesperson');
  if (select count(*) from public.proposals
      where owner_id = p_actor and created_at > now() - interval '1 day') >= 50 then
    perform private.fail('You have reached 50 new proposals today. Try again tomorrow.');
  end if;
  insert into public.proposals (owner_id, intake) values (p_actor, p_intake) returning id into v_id;
  update public.proposals set inputs_hash = private.hash_inputs(v_id) where id = v_id;
  perform private.log(v_id, p_actor, 'proposal.created', 'Created the proposal');
  -- add_material holds the limits: 5 pieces and 60,000 characters.
  for n in select value from jsonb_array_elements(p_notes) loop
    perform public.add_material(p_actor, v_id, gen_random_uuid(), 'paste', left(n ->> 'name', 120), null, n ->> 'text', null);
  end loop;
  return v_id;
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
