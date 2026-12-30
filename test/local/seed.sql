insert into auth.users (email, password, raw_user_meta_data) values
 ('sales@koya.test','sales-local','{"full_name":"Tunde Bakare"}'), ('approver@koya.test','approver-local','{"full_name":"Ngozi Eze"}'),
 ('other@koya.test','other-local','{"full_name":"Sam Obi"}'),
 ('manager@koya.test','manager-local','{"full_name":"Femi Cole"}'), ('admin@koya.test','admin-local','{"full_name":"Kemi Ojo"}'),
 ('stranger@koya.test','stranger-local','{}') on conflict do nothing;
update public.profiles set role = case email when 'approver@koya.test' then 'approver' when 'manager@koya.test' then 'sales_manager' when 'admin@koya.test' then 'admin' else 'salesperson' end where email <> 'stranger@koya.test';
-- Most tests follow one approver from start to end, so the first stage is hers. test/e2e_flow.py starts from the real first flow.
update public.approval_flow set stages = jsonb_build_array(jsonb_build_object('name', 'Review', 'from', null, 'people', (select jsonb_agg(id) from public.profiles where email = 'approver@koya.test')));
