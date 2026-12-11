-- Meta ROAS chain: website ad click -> ads app install (same IP, 48 h) -> every app event carries the click ids;
-- Play build (com.skykeep.play) app context accepted; Purchase only after a verified payment, with value in INR.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();

create schema tests;
create function tests.as_user(uid uuid, ip text default null) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', coalesce(json_build_object('x-forwarded-for', ip, 'user-agent', 'Android 14')::text, '{}'), true);
  perform set_config('role', 'authenticated', true);
end $$;
grant usage on schema tests to authenticated;
create table tests.o (k text primary key, id uuid);
grant all on tests.o to authenticated;

insert into auth.users (id, email, is_anonymous) values
  ('00000000-0000-0000-0000-0000000018a0', 'owner18@x.test', false),
  ('00000000-0000-0000-0000-0000000018a1', null, true),   -- clicked a Meta ad, installed the ads APK (Play build context)
  ('00000000-0000-0000-0000-0000000018a2', null, true);   -- organic install from the same network
insert into admins (user_id, role) values ('00000000-0000-0000-0000-0000000018a0', 'owner');
update plans set active = false where true;
insert into plans (id, code, name, price_inr, duration_days) values ('00000000-0000-0000-0000-0000000018f1', 'm18_gold', 'Gold', 259, 30);
update app_mode set free_mode = false, plans_visible_for = 'everyone' where true;
update payment_settings set upi_id = 'shop@okaxis', payee_name = 'Shop', activation_mode = 'instant' where true;
update meta_settings set enabled = true, pixel_id = '1234567890', website_url = 'https://skykeep-web.vercel.app' where true;
update private.meta_secrets set capi_token = 'EAAtest18' where true;

-- website: the Meta ad click lands on /get and taps Download (server route passes IP / browser)
select is(record_web_attribution('Lead', '00000000-0000-0000-0000-00000018b001', true, '203.0.113.50', 'Chrome Android',
  'https://skykeep-web.vercel.app/get?fbclid=abc', 'fb.1.1700000000.abc', 'fb.1.1700000000.999'), true, 'download tap stored');

-- the ads app opens from the same network
select tests.as_user('00000000-0000-0000-0000-0000000018a1', '203.0.113.50');
select is(record_install('inst18aaaaaaaaaa', 'apk_define', 'utm_source=meta&utm_medium=paid_social', 'secret-18-aaaaaaaaaaaa'), 'ads', 'ads APK install');
select is(set_measurement_preferences(true, true, jsonb_build_object('install_id', 'inst18aaaaaaaaaa', 'extinfo',
  '["a2","com.skykeep.play","10","1.0.3","14","Pixel 8","en_IN","IST","Jio","1080","2400","2.6","8","128","64","Asia/Kolkata"]'::jsonb)) ->> 'advertising',
  'true', 'Play build app context accepted');
insert into tests.o select 'order', (create_order('00000000-0000-0000-0000-0000000018f1') ->> 'order_id')::uuid;
select report_result((select id from tests.o where k = 'order'), 'Status=SUCCESS&txnId=AB18&responseCode=00');
reset role;

-- organic install from the same network is not linked to the ad click
select tests.as_user('00000000-0000-0000-0000-0000000018a2', '203.0.113.50');
select is(record_install('inst18bbbbbbbbbb', 'non_play', '', 'secret-18-bbbbbbbbbbbb'), 'organic', 'organic install');
reset role;

select is((select fbc from installs where install_id = 'inst18aaaaaaaaaa'), 'fb.1.1700000000.abc', 'ads install linked to the ad click');
select is((select install_id from ad_clicks where event_id = '00000000-0000-0000-0000-00000018b001'), 'inst18aaaaaaaaaa', 'click marked as used');
select is((select fbc from installs where install_id = 'inst18bbbbbbbbbb'), null, 'organic install not linked');

-- owner verifies the payment
select tests.as_user('00000000-0000-0000-0000-0000000018a0');
select lives_ok($$ select admin_mark_paid((select id from tests.o where k = 'order'), '412345678918', 259) $$, 'owner marks paid with the right amount');
reset role;

select is((select string_agg(event_name, ',' order by event_name) from meta_events where user_id = '00000000-0000-0000-0000-0000000018a1'),
  'InitiateCheckout,MobileAppInstall,Purchase', 'install, checkout and purchase queued');
select is((select count(*)::int from meta_events where user_id = '00000000-0000-0000-0000-0000000018a1'
            and fbc = 'fb.1.1700000000.abc' and fbp = 'fb.1.1700000000.999'), 3, 'every app event carries the ad click ids');
select is((select value_inr::numeric from meta_events where user_id = '00000000-0000-0000-0000-0000000018a1' and event_name = 'Purchase'),
  259::numeric, 'purchase value in INR');
select ok((select app_data -> 'extinfo' ->> 1 = 'com.skykeep.play' and client_ip = '203.0.113.50'
             from meta_events where user_id = '00000000-0000-0000-0000-0000000018a1' and event_name = 'Purchase'), 'app context and IP on the purchase');
select is((select count(*)::int from meta_events where user_id = '00000000-0000-0000-0000-0000000018a2'), 0, 'organic users never sent to Meta');

select * from finish();
rollback;
