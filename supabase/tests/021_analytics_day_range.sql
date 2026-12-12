-- Dashboard chart: "Today" is one day, "Last 7 days" is seven (the exclusive end must not add a day).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();

insert into auth.users (id, email, is_anonymous) values ('00000000-0000-0000-0000-0000000021a0', 'owner21@x.test', false);
insert into admins (user_id, role) values ('00000000-0000-0000-0000-0000000021a0', 'owner');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000021a0', true);
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000021a0', 'role', 'authenticated')::text, true);
set local role authenticated;

-- 12 Dec 2026 in India = 11 Dec 18:30 UTC .. 12 Dec 18:30 UTC
select is(jsonb_array_length(admin_analytics('2026-12-11T18:30:00Z', '2026-12-12T18:30:00Z') -> 'daily'), 1, 'Today: one day');
select is(admin_analytics('2026-12-11T18:30:00Z', '2026-12-12T18:30:00Z') -> 'daily' -> 0 ->> 'day', '2026-12-12', 'Today is the picked day');
select is(jsonb_array_length(admin_analytics('2026-12-05T18:30:00Z', '2026-12-12T18:30:00Z') -> 'daily'), 7, 'Last 7 days: seven days');

reset role;
select * from finish();
rollback;
