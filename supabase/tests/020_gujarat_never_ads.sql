-- Gujarat rule comes first: no ads content for a Gujarat user in any case (ads APK, ads source, approval, plan,
-- admin in the app); Maharashtra keeps the first-install rule; everyone else unchanged.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();

insert into private.geo_blocked_ranges (start_ip, end_ip, state) values
  ('198.51.100.0', '198.51.100.255', 'GJ'), ('192.0.2.0', '192.0.2.255', 'MH');

insert into auth.users (id, email, is_anonymous) values
  ('00000000-0000-0000-0000-0000000020a1', 'ads-gj@x.test', false),     -- ads install flagged GJ
  ('00000000-0000-0000-0000-0000000020a2', 'ads-gjip@x.test', false),   -- old ads install, GJ IP, no flag
  ('00000000-0000-0000-0000-0000000020a3', 'ads-ok@x.test', false),     -- ads install elsewhere
  ('00000000-0000-0000-0000-0000000020a4', 'ads-later@x.test', false),  -- ads elsewhere, later install from GJ
  ('00000000-0000-0000-0000-0000000020a5', 'admin-gj@x.test', false),   -- admin with a GJ install
  ('00000000-0000-0000-0000-0000000020a6', 'ads-mh@x.test', false);     -- ads install flagged MH

insert into private.user_sources (user_id, source) values
  ('00000000-0000-0000-0000-0000000020a1', 'ads'), ('00000000-0000-0000-0000-0000000020a2', 'ads'),
  ('00000000-0000-0000-0000-0000000020a3', 'ads'), ('00000000-0000-0000-0000-0000000020a4', 'ads'),
  ('00000000-0000-0000-0000-0000000020a6', 'ads')
  on conflict (user_id) do update set source = excluded.source;
update profiles set ads_access_status = 'approved' where id = '00000000-0000-0000-0000-0000000020a1';
insert into admins (user_id, role) values ('00000000-0000-0000-0000-0000000020a5', 'owner');

-- ads installs come from the ads APK (built-in Meta referrer), so only the Gujarat rule decides
insert into installs (install_id, user_id, source, secret_hash, geo_state, geo_blocked, client_ip, created_at, referrer_status, raw_referrer) values
  ('inst20a1aaaaaaaa', '00000000-0000-0000-0000-0000000020a1', 'ads', 'h1', 'GJ', true, null, now() - interval '3 days', 'apk', 'utm_source=meta&utm_medium=paid_social'),
  ('inst20a2aaaaaaaa', '00000000-0000-0000-0000-0000000020a2', 'ads', 'h2', null, false, '198.51.100.7', now() - interval '3 days', 'apk', 'utm_source=meta&utm_medium=paid_social'),
  ('inst20a3aaaaaaaa', '00000000-0000-0000-0000-0000000020a3', 'ads', 'h3', null, false, '203.0.113.9', now() - interval '3 days', 'apk', 'utm_source=meta&utm_medium=paid_social'),
  ('inst20a4aaaaaaaa', '00000000-0000-0000-0000-0000000020a4', 'ads', 'h4', null, false, '203.0.113.10', now() - interval '3 days', 'apk', 'utm_source=meta&utm_medium=paid_social'),
  ('inst20a4bbbbbbbb', '00000000-0000-0000-0000-0000000020a4', 'ads', 'h5', 'GJ', true, null, now(), 'apk', 'utm_source=meta&utm_medium=paid_social'),
  ('inst20a5aaaaaaaa', '00000000-0000-0000-0000-0000000020a5', 'organic', 'h6', 'GJ', true, null, now(), null, null),
  ('inst20a6aaaaaaaa', '00000000-0000-0000-0000-0000000020a6', 'ads', 'h7', 'MH', true, null, now() - interval '3 days', 'apk', 'utm_source=meta&utm_medium=paid_social');

select is(private.fv_is_ads('00000000-0000-0000-0000-0000000020a1'), false, 'GJ ads user (even approved): no ads content');
select is(private.fv_is_ads('00000000-0000-0000-0000-0000000020a2'), false, 'old install with a GJ IP: no ads content');
select is(private.fv_is_ads('00000000-0000-0000-0000-0000000020a3'), true, 'ads user outside GJ keeps ads content');
select is(private.fv_is_ads('00000000-0000-0000-0000-0000000020a4'), false, 'any later install from GJ: no ads content');
select is(private.fv_is_ads('00000000-0000-0000-0000-0000000020a5'), false, 'rule comes first, even for an admin in the app');
select is(has_ads_access('00000000-0000-0000-0000-0000000020a1'), false, 'no ads access flag for a GJ user');
select is(can_see_audience('ads', '00000000-0000-0000-0000-0000000020a1'), false, 'native ads channels hidden for GJ');
select is(can_see_audience('organic', '00000000-0000-0000-0000-0000000020a1'), true, 'GJ ads user gets organic channels');
select is(can_see_audience('ads', '00000000-0000-0000-0000-0000000020a3'), true, 'native ads channels kept outside GJ');

-- 20261125000015: a Maharashtra-flagged first install now means no ads content anywhere (was Flixvault only)
select is(private.fv_is_ads('00000000-0000-0000-0000-0000000020a6'), false, 'MH-flagged ads user: no Flixvault ads content');
select is(has_ads_access('00000000-0000-0000-0000-0000000020a6'), false, 'MH-flagged ads user: no ads access flag');
select is(can_see_audience('ads', '00000000-0000-0000-0000-0000000020a6'), false, 'native ads channels hidden for MH-flagged');
select is(can_see_audience('organic', '00000000-0000-0000-0000-0000000020a6'), true, 'MH-flagged ads user gets organic channels');

-- the request being served from a GJ IP also counts
select set_config('request.headers', json_build_object('x-forwarded-for', '198.51.100.20')::text, true);
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000020a3', 'role', 'authenticated')::text, true);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000020a3', true);
select is(fv_audience(), 'organic', 'ads user opening the app from a GJ IP gets organic content');
select is(my_status() ->> 'source', 'organic', 'app is told organic');
select is(my_status() ->> 'has_ads_access', 'false', 'app has no ads access');
select set_config('request.headers', json_build_object('x-forwarded-for', '203.0.113.9')::text, true);
select is(fv_audience(), 'ads', 'same user from outside GJ: ads content again');

select * from finish();
rollback;
