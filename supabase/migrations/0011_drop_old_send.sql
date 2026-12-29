-- Run after the app that uses the new begin_send and settle_send is live. The old ones are replaced by them.
drop function public.begin_send(uuid, uuid, uuid, boolean);
drop function public.mark_sent(uuid, uuid, uuid);
