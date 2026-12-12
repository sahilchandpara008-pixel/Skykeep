-- The Play review account only ever gets organic content, even from an ads install, with a plan, or as an admin.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();

insert into auth.users (id, email, is_anonymous) values
  ('00000000-0000-0000-0000-0000000026a1', 'PlayReview@skykeep.vercel.app', false),
  ('00000000-0000-0000-0000-0000000026a2', 'other26@x.test', false);
insert into private.user_sources (user_id, source) values
  ('00000000-0000-0000-0000-0000000026a1', 'ads'), ('00000000-0000-0000-0000-0000000026a2', 'ads')
  on conflict (user_id) do update set source = excluded.source;
insert into installs (install_id, user_id, source, secret_hash, referrer_status, raw_referrer) values
  ('inst26aaaaaaaaaa', '00000000-0000-0000-0000-0000000026a1', 'ads', 'h1', 'apk', 'utm_source=meta&utm_medium=paid_social'),
  ('inst26bbbbbbbbbb', '00000000-0000-0000-0000-0000000026a2', 'ads', 'h2', 'apk', 'utm_source=meta&utm_medium=paid_social');

select is(private.fv_is_ads('00000000-0000-0000-0000-0000000026a2'), true, 'a normal ads user gets ads content');
select is(private.fv_is_ads('00000000-0000-0000-0000-0000000026a1'), false, 'review account: no ads content from an ads install');
select is(has_ads_access('00000000-0000-0000-0000-0000000026a1'), false, 'review account: no ads access');
select is(can_see_audience('ads', '00000000-0000-0000-0000-0000000026a1'), false, 'review account: ads channels hidden');
select is(can_see_audience('organic', '00000000-0000-0000-0000-0000000026a1'), true, 'review account: organic channels shown');
insert into admins (user_id, role) values ('00000000-0000-0000-0000-0000000026a1', 'owner');
select is(private.fv_is_ads('00000000-0000-0000-0000-0000000026a1'), false, 'review account: not even as an admin');

select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000026a1', 'role', 'authenticated')::text, true);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000026a1', true);
select is(fv_audience(), 'organic', 'review account: the app asks for organic content');
select is(my_status() ->> 'source', 'organic', 'review account: the app is told organic');

select * from finish();
rollback;
