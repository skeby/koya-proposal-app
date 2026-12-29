-- One salesperson account is shared by everyone who tries the app, so 60 calls a day was too few.
-- The limits for the whole app stay at 200 calls and $5 a day.
create or replace function private.check_ai_limits(p_actor uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('koya-ai-limits'));
  if (select count(*) from public.ai_calls
      where actor_id = p_actor and created_at > now() - interval '1 day') >= 120 then
    perform private.fail('You have reached today''s limit of 120 Claude calls. It frees up over the next 24 hours.');
  end if;
  if (select count(*) >= 200 or coalesce(sum(cost_usd), 0) >= 5 from public.ai_calls
      where created_at > now() - interval '1 day') then
    perform private.fail('The app has reached its daily Claude limit. It frees up over the next 24 hours.');
  end if;
end $$;
