-- Audit fixes: one install, several accounts (ads status and the guest's plan follow the phone), sticky Gujarat,
-- safer referrer retry, manual push audience, no Meta events for admins.
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();

create schema tests;
create function tests.as_user(uid uuid, ip text default '203.0.113.9') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', uid::text, true);
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  perform set_config('request.headers', json_build_object('x-forwarded-for', ip)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
grant usage on schema tests to authenticated;

insert into private.geo_blocked_ranges (start_ip, end_ip, state) values ('198.51.100.0', '198.51.100.255', 'GJ');
insert into auth.users (id, email, is_anonymous) values
  ('00000000-0000-0000-0000-0000000022a0', 'owner22@x.test', false),
  ('00000000-0000-0000-0000-0000000022a1', null, true),              -- ads guest who buys
  ('00000000-0000-0000-0000-0000000022a2', 'old22@x.test', false),   -- existing account the guest logs in to
  ('00000000-0000-0000-0000-0000000022a3', null, true),              -- new guest after logout, same phone
  ('00000000-0000-0000-0000-0000000022a4', null, true),              -- organic guest, failed first read
  ('00000000-0000-0000-0000-0000000022a5', null, true),              -- another phone
  ('00000000-0000-0000-0000-0000000022a6', 'org22@x.test', false);   -- organic member
insert into admins (user_id, role) values ('00000000-0000-0000-0000-0000000022a0', 'owner');
update plans set active = false where true;
insert into plans (id, code, name, price_inr, duration_days) values ('00000000-0000-0000-0000-0000000022f1', 'm22', 'Gold22', 259, 30);
update app_mode set free_mode = false, plans_visible_for = 'everyone' where true;
update payment_settings set upi_id = 'shop@okaxis', payee_name = 'Shop', activation_mode = 'instant' where true;

-- ads guest installs the ads APK and buys
select tests.as_user('00000000-0000-0000-0000-0000000022a1');
select is(record_install('inst22aaaaaaaaaa', 'apk_define', 'utm_source=meta&utm_medium=paid_social', 'secret-22-aaaaaaaaaaaa'), 'ads', 'ads APK install');
create temp table o22 as select (create_order('00000000-0000-0000-0000-0000000022f1') ->> 'order_id')::uuid id;
grant all on o22 to authenticated;
select report_result((select id from o22), 'Status=SUCCESS&txnId=AB22TXN1&responseCode=00');
select is((my_status() ->> 'has_plan')::boolean, true, 'guest has the plan');
reset role;

-- the same phone logs in to an existing account: ads status and the plan follow
select tests.as_user('00000000-0000-0000-0000-0000000022a2');
select is((my_status() ->> 'has_ads_access')::boolean, false, 'existing account: nothing yet');
select is(record_install('inst22aaaaaaaaaa', 'apk_define', 'utm_source=meta&utm_medium=paid_social', 'secret-22-aaaaaaaaaaaa'), 'ads', 'same install, new account: ads');
select is((my_status() ->> 'has_ads_access')::boolean, true, 'logged-in account gets ads content');
select is((my_status() ->> 'has_plan')::boolean, true, 'the guest''s plan moved to the account');
reset role;
select is((select count(*)::int from subscriptions where user_id = '00000000-0000-0000-0000-0000000022a1'), 0, 'nothing left on the guest');

-- log out -> a new guest on the same phone is still ads, but does not take the account's plan
select tests.as_user('00000000-0000-0000-0000-0000000022a3');
select is(record_install('inst22aaaaaaaaaa', 'apk_define', 'utm_source=meta&utm_medium=paid_social', 'secret-22-aaaaaaaaaaaa'), 'ads', 'new guest on the same phone: ads');
select is((my_status() ->> 'has_ads_access')::boolean, true, 'new guest gets ads content');
select is((my_status() ->> 'has_plan')::boolean, false, 'a guest never takes a member''s plan');
reset role;

-- a wrong secret links nothing
select tests.as_user('00000000-0000-0000-0000-0000000022a5');
select throws_ok($$ select record_install('inst22aaaaaaaaaa', 'apk_define', 'utm_source=meta', 'wrong-secret-22-zzzzzzzz') $$, 'install secret mismatch');
select is((my_status() ->> 'has_ads_access')::boolean, false, 'no ads content without the phone''s secret');
reset role;

-- retry: an organic install cannot upgrade itself by claiming the ads APK later
select tests.as_user('00000000-0000-0000-0000-0000000022a4');
select is(record_install('inst22bbbbbbbbbb', 'not_available', '', 'secret-22-bbbbbbbbbbbb'), 'organic', 'failed first read: organic');
select is(record_install('inst22bbbbbbbbbb', 'apk_define', 'utm_source=meta', 'secret-22-bbbbbbbbbbbb'), 'organic', 'a later "ads APK" claim changes nothing');
reset role;
update installs set created_at = now() - interval '3 days' where install_id = 'inst22bbbbbbbbbb';
update meta_settings set app_id = '987654321' where true;
select tests.as_user('00000000-0000-0000-0000-0000000022a4');
select is(record_install('inst22bbbbbbbbbb', 'play_ok',
  'utm_source=apps.facebook.com&utm_content=%7B%22app%22%3A987654321%2C%22t%22%3A1%2C%22source%22%3A%7B%22data%22%3A%22x%22%7D%7D',
  'secret-22-bbbbbbbbbbbb'), 'organic', 'a Play retry after 48 hours changes nothing');
reset role;

-- Gujarat sticks: seen once from Gujarat, organic from everywhere afterwards
select tests.as_user('00000000-0000-0000-0000-0000000022a3', '198.51.100.20');
select record_install('inst22aaaaaaaaaa', 'apk_define', 'utm_source=meta&utm_medium=paid_social', 'secret-22-aaaaaaaaaaaa');
reset role;
select tests.as_user('00000000-0000-0000-0000-0000000022a3', '203.0.113.9');
select is(fv_audience(), 'organic', 'seen in Gujarat once: organic from any IP afterwards');
reset role;
select is(private.fv_is_ads('00000000-0000-0000-0000-0000000022a3'), false, 'also for push and the feed function (no request IP)');

-- manual push that opens an ads-only video follows the video's audience
insert into flixvault_channels (id, name, audience) values ('00000000-0000-0000-0000-0000000022c1', 'Ads ch 22', 'ads');
insert into flixvault_posts (id, channel_id, title, audience, published_at) values ('00000000-0000-0000-0000-0000000022d1', '00000000-0000-0000-0000-0000000022c1', 'Ads post 22', 'ads', now());
insert into push_messages (title, type, target, audience) values ('Watch now', 'post', '00000000-0000-0000-0000-0000000022d1', 'all');
select is((select content_audience from push_messages where title = 'Watch now'), 'ads', 'push to an ads video is limited to ads users');
insert into push_messages (title, type, audience) values ('Hello all', 'none', 'all');
select is((select content_audience from push_messages where title = 'Hello all'), null, 'a plain message is not limited');

-- Meta: an admin's own activity is never reported
select is(private.meta_enqueue('ViewContent', '00000000-0000-0000-0000-0000000022a0', 'test22_admin', p_ads => true), false, 'admin events are not sent to Meta');

select * from finish();
rollback;
