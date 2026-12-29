-- Run this after the version with roles and clients is live. Nothing uses these any more.
drop function public.add_recipient(uuid, text);
drop function public.remove_recipient(uuid, text);
drop table public.allowed_recipients;
drop function private.need_role(uuid, text);
