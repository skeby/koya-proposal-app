insert into auth.users (email, password, raw_user_meta_data) values
 ('sales@koya.test','sales-local','{"full_name":"Tunde Bakare"}'), ('approver@koya.test','approver-local','{"full_name":"Ngozi Eze"}'),
 ('other@koya.test','other-local','{"full_name":"Sam Obi"}'),
 ('manager@koya.test','manager-local','{"full_name":"Femi Cole"}'), ('admin@koya.test','admin-local','{"full_name":"Kemi Ojo"}'),
 ('stranger@koya.test','stranger-local','{}') on conflict do nothing;
update public.profiles set role = case email when 'approver@koya.test' then 'approver' when 'manager@koya.test' then 'sales_manager' when 'admin@koya.test' then 'admin' else 'salesperson' end where email <> 'stranger@koya.test';
