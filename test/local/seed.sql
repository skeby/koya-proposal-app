insert into auth.users (email, password, raw_user_meta_data) values
 ('sales@koya.test','sales-local','{"full_name":"Tunde Bakare"}'), ('approver@koya.test','approver-local','{"full_name":"Ngozi Eze"}'),
 ('other@koya.test','other-local','{"full_name":"Sam Obi"}'),
 ('stranger@koya.test','stranger-local','{}') on conflict do nothing;
update public.profiles set role = case when email='approver@koya.test' then 'approver' else 'salesperson' end where email <> 'stranger@koya.test';
