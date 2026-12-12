-- Expired orders are counted with cancelled ("did not finish") in Payment success and Plan summary.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();

create schema tests;
create function tests.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
grant usage on schema tests to authenticated;

insert into auth.users (id, email, is_anonymous) values
  ('00000000-0000-0000-0000-0000000025a0', 'owner25@x.test', false),
  ('00000000-0000-0000-0000-0000000025a1', 'u25@x.test', false);
insert into admins (user_id, role) values ('00000000-0000-0000-0000-0000000025a0', 'owner');
insert into plans (id, code, name, price_inr, duration_days) values ('00000000-0000-0000-0000-0000000025f1', 'm25', 'Gold25', 259, 30);

-- far in the past, so the date range holds only these orders. A new order always starts as pending (orders_snapshot),
-- so the final states are set afterwards.
insert into payment_orders (user_id, plan_id, amount_paise, duration_days, reference, admin_note, created_at) values
  ('00000000-0000-0000-0000-0000000025a1', '00000000-0000-0000-0000-0000000025f1', 25900, 30, 'x', 't25 expired',   '2020-01-02T10:00:00Z'),
  ('00000000-0000-0000-0000-0000000025a1', '00000000-0000-0000-0000-0000000025f1', 25900, 30, 'x', 't25 expired',   '2020-01-02T11:00:00Z'),
  ('00000000-0000-0000-0000-0000000025a1', '00000000-0000-0000-0000-0000000025f1', 25900, 30, 'x', 't25 cancelled', '2020-01-02T12:00:00Z'),
  ('00000000-0000-0000-0000-0000000025a1', '00000000-0000-0000-0000-0000000025f1', 25900, 30, 'x', 't25 failed',    '2020-01-02T13:00:00Z');
update payment_orders set status = substr(admin_note, 5), admin_note = null where admin_note like 't25 %';
select is((select count(*)::int from payment_orders where status = 'expired' and created_at < '2020-01-05'), 2, 'two expired orders to report');

select tests.as_user('00000000-0000-0000-0000-0000000025a0');
create temp table f25 as select admin_payment_funnel('2020-01-01T00:00:00Z', '2020-01-05T00:00:00Z') as v;
select is((select (v -> 'orders' ->> 'total')::int from f25), 4, 'four orders started');
select is((select (v -> 'orders' ->> 'cancelled')::int from f25), 3, 'not completed = cancelled + expired');
select is((select (v -> 'orders' ->> 'failed')::int from f25), 1, 'failed unchanged');
select is((select sum((r ->> 'n')::int)::int from f25, jsonb_array_elements(v -> 'reasons') r), 4, 'every unfinished order has a reason line');
select is((select (r ->> 'n')::int from f25, jsonb_array_elements(v -> 'reasons') r where r ->> 'reason' like 'Cancelled (%'), 3,
  'expired orders share the cancelled reason');
select is((select failed from admin_plan_sales('2020-01-01T00:00:00Z', '2020-01-05T00:00:00Z') where plan_id = '00000000-0000-0000-0000-0000000025f1'), 4,
  'plan summary: failed + cancelled + expired');
reset role;

select * from finish();
rollback;
