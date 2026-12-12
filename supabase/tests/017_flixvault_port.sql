-- Features ported from Flixvault: strict ads + geo block + referrer retry, notification permission, reports of
-- channels, follower offset, plays log, admin reports, mark paid with amount, recommended plan, requests, push.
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
create function tests.as_service() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
create function tests.headers(ip text) returns void language plpgsql as $$
begin
  perform set_config('request.headers', json_build_object('cf-connecting-ip', ip)::text, true);
end $$;
grant usage on schema tests to authenticated;
grant execute on all functions in schema tests to authenticated;
create table tests.m (k text primary key, id uuid);
grant all on tests.m to authenticated;

insert into auth.users (id, email, is_anonymous) values
  ('00000000-0000-0000-0000-0000000017a0', 'owner17@x.test', false),
  ('00000000-0000-0000-0000-0000000017a1', 'u1@x.test', false),
  ('00000000-0000-0000-0000-0000000017a2', 'u2@x.test', false),
  ('00000000-0000-0000-0000-0000000017a3', 'u3@x.test', false),
  ('00000000-0000-0000-0000-0000000017a4', 'u4@x.test', false),
  ('00000000-0000-0000-0000-0000000017a5', 'u5@x.test', false),
  ('00000000-0000-0000-0000-0000000017a6', 'u6@x.test', false),
  ('00000000-0000-0000-0000-0000000017a7', 'content17@x.test', false);
insert into admins (user_id, role) values ('00000000-0000-0000-0000-0000000017a0', 'owner'),
  ('00000000-0000-0000-0000-0000000017a7', 'content');
update profiles set is_guest = false where id::text like '00000000-0000-0000-0000-0000000017a%' and id::text <> '00000000-0000-0000-0000-0000000017a6';
update meta_settings set app_id = '123456789012345' where true;

-- ===== C3 strict ads (new installs) =====
select tests.as_user('00000000-0000-0000-0000-0000000017a1');
select is(record_install('i17-play-handmade', 'play_ok', 'utm_source=meta&utm_campaign=x', 'secret-17-1111111111'), 'organic',
  'hand-made Play link with utm_source=meta is organic');
reset role;
select tests.as_user('00000000-0000-0000-0000-0000000017a2');
select is(record_install('i17-play-metaads', 'play_ok',
  'utm_source=apps.facebook.com&utm_campaign=fb4a&utm_content=%7B%22app%22%3A123456789012345%2C%22t%22%3A1%2C%22source%22%3A%7B%22data%22%3A%22x%22%2C%22nonce%22%3A%22y%22%7D%7D',
  'secret-17-2222222222'), 'ads', 'Meta app-install ad on Play (apps.facebook.com + Meta-written utm_content) is ads');
reset role;
select tests.as_user('00000000-0000-0000-0000-0000000017a3');
select is(record_install('i17-play-content', 'play_ok',
  'utm_campaign=x&utm_content=%7B%22app%22%3A123456789012345%2C%22t%22%3A1%2C%22source%22%3A%7B%22data%22%3A%22abc%22%7D%7D',
  'secret-17-3333333333'), 'ads', 'Meta-written referrer for this app is ads');
reset role;
-- changed by 20261125000015 (Flixvault rule): a bare apps.facebook.com / apps.instagram.com Play link can be hand-made,
-- so it no longer counts as ads on its own
select is(private.is_strict_ads_referrer('play_ok', 'utm_source=apps.facebook.com&utm_campaign=fb4a'), false,
  'bare apps.facebook.com Play link is organic');
select is(private.is_strict_ads_referrer('play_ok', 'utm_source=apps.instagram.com'), false,
  'bare apps.instagram.com Play link is organic');
select is(private.is_strict_ads_referrer('play_ok', 'utm_content=%7B%22app%22%3A999%2C%22source%22%3A%7B%7D%7D'), false,
  'Meta referrer of another app is not ads');
select is(private.is_strict_ads_referrer('apk_define', 'utm_source=meta&utm_campaign=apk_download'), true, 'ads APK is ads');
select is(private.is_strict_ads_referrer('non_play', 'utm_source=meta'), false, 'no referrer status, no ads');

-- ===== C2 geo block =====
select tests.as_user('00000000-0000-0000-0000-0000000017a4');
select tests.headers('1.23.80.5');
select is(record_install('i17-gujarat', 'apk_define', 'utm_source=meta', 'secret-17-4444444444'), 'ads', 'Gujarat ads install keeps its source');
select is(fv_audience(), 'organic', 'but gets no Flixvault ads content');
select is(geo_blocked(), true, 'geo_blocked() for the app');
select tests.headers('8.8.8.8');
reset role;
select is((select geo_state from installs where install_id = 'i17-gujarat'), 'GJ', 'state saved');
select tests.as_user('00000000-0000-0000-0000-0000000017a2');
select is(fv_audience(), 'ads', 'ads install elsewhere gets ads content');
reset role;

-- ===== A16 referrer retry =====
select tests.as_user('00000000-0000-0000-0000-0000000017a5');
select is(record_install('i17-retry', 'not_available', '', 'secret-17-5555555555'), 'organic', 'failed read: organic');
select is(record_install('i17-retry', 'play_ok',
  'utm_source=apps.facebook.com&utm_campaign=fb4a&utm_content=%7B%22app%22%3A123456789012345%2C%22t%22%3A1%2C%22source%22%3A%7B%22data%22%3A%22x%22%2C%22nonce%22%3A%22y%22%7D%7D', 'secret-17-5555555555'), 'ads',
  'successful later read upgrades the same install');
select is(record_install('i17-retry', 'play_ok', 'utm_source=google-play', 'secret-17-5555555555'), 'ads', 'a third read changes nothing');
reset role;
select tests.as_user('00000000-0000-0000-0000-0000000017a1');
-- a real Meta referrer (a bare apps.facebook.com link would be organic anyway, proving nothing)
select is(record_install('i17-play-handmade', 'play_ok',
  'utm_source=apps.facebook.com&utm_campaign=fb4a&utm_content=%7B%22app%22%3A123456789012345%2C%22t%22%3A1%2C%22source%22%3A%7B%22data%22%3A%22x%22%2C%22nonce%22%3A%22y%22%7D%7D', 'secret-17-1111111111'), 'organic',
  'a successful first read is never replaced');
reset role;
select throws_ok($$ update private.user_sources set source = 'ads' where user_id = '00000000-0000-0000-0000-0000000017a1' $$,
  'user source is immutable');

-- ===== A14 / C6 notification permission =====
select tests.as_user('00000000-0000-0000-0000-0000000017a2');
select record_notif_status('i17-play-metaads', 'allowed');
select record_notif_status('i17-retry', 'denied');   -- not this user's install: ignored
reset role;
select tests.as_user('00000000-0000-0000-0000-0000000017a5'); select record_notif_status('i17-retry', 'denied'); reset role;
select tests.as_user('00000000-0000-0000-0000-0000000017a0');
select is((admin_notif_stats() -> 'all' ->> 'allowed')::int, 1, 'notif stats: allowed');
select is((admin_notif_stats() -> 'ads' ->> 'denied')::int, 1, 'notif stats: denied among ads installs');
select is((admin_notif_stats() -> 'organic' ->> 'unknown')::int, 1, 'notif stats: organic unknown');
reset role;
select tests.as_user('00000000-0000-0000-0000-0000000017a7');
select throws_ok($$ select admin_notif_stats() $$, '42501', null, 'owner only');
reset role;

-- ===== Flixvault copy: reports, followers, plays =====
select tests.as_service();
select flixvault_apply(jsonb_build_object(
  'channels', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-0000000017c1', 'name', 'Movies', 'audience', 'all', 'members_count', 100)),
  'posts', jsonb_build_array(
    jsonb_build_object('id', '00000000-0000-0000-0000-0000000017d1', 'channel_id', '00000000-0000-0000-0000-0000000017c1', 'title', 'One',
      'audience', 'all', 'published_at', now() - interval '2 hours', 'view_count', 900,
      'items', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-0000000017e1', 'kind', 'video', 'thumb_url', 'https://img.test/1.jpg'))),
    jsonb_build_object('id', '00000000-0000-0000-0000-0000000017d2', 'channel_id', '00000000-0000-0000-0000-0000000017c1', 'title', 'Two',
      'audience', 'all', 'published_at', now() - interval '1 hour', 'view_count', 5,
      'items', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-0000000017e2', 'kind', 'video'))))));
reset role;

select tests.as_user('00000000-0000-0000-0000-0000000017a1');
select lives_ok($$ select report_content_in_app(null, '00000000-0000-0000-0000-0000000017c1', 'Spam', 'whole channel is spam') $$, 'report a channel');
select lives_ok($$ select report_content_in_app('00000000-0000-0000-0000-0000000017d1', null, 'Violence') $$, 'report a post');
select lives_ok($$ insert into flixvault_reports (post_id, reason) values ('00000000-0000-0000-0000-0000000017d2', 'Other') $$, 'old direct insert still works');
select throws_ok($$ select report_content_in_app(null, null, 'Spam') $$, 'nothing to report');
select is(fv_record_play('00000000-0000-0000-0000-0000000017e2', 'preview'), true, 'play logged');
select is(fv_record_play('00000000-0000-0000-0000-0000000017e2', 'preview'), false, 'same play within 10 minutes counts once');
select is(fv_record_play('00000000-0000-0000-0000-0000000017e2', 'video'), true, 'full video logged');
select is(fv_explore('most_watched') -> 0 ->> 'title', 'Two', 'most watched uses SkyKeep plays');
select is((select count(*)::int from flixvault_plays), 0, 'plays log hidden from apps');
reset role;
select is((select channel_id from flixvault_reports where post_id = '00000000-0000-0000-0000-0000000017d1'), '00000000-0000-0000-0000-0000000017c1'::uuid,
  'post report remembers its channel');
select is((select details from flixvault_reports where post_id is null), 'whole channel is spam', 'details saved');

select tests.as_user('00000000-0000-0000-0000-0000000017a7');
select is(admin_flixvault_set_followers('00000000-0000-0000-0000-0000000017c1', 1500), 1500, 'any admin sets followers');
select is((select reports from admin_flixvault_channel_stats() where channel_id = '00000000-0000-0000-0000-0000000017c1'), 3::bigint,
  'channel stats count channel and post reports');
select is((admin_analytics() ->> 'preview_views')::int, 1, 'dashboard preview views');
select is((admin_analytics() ->> 'video_views')::int, 1, 'dashboard video views');
select is(admin_analytics() ->> 'revenue_paise', null, 'no money for content admins');
select is(admin_most_watched() -> 0 ->> 'plays', '2', 'most watched for admin');
reset role;
select tests.as_user('00000000-0000-0000-0000-0000000017a1');
select is((fv_channels() -> 0 ->> 'members_count')::int, 1500, 'app shows the admin number');
reset role;
-- a sync with a new Flixvault number keeps the offset
select tests.as_service();
select flixvault_apply(jsonb_build_object(
  'channels', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-0000000017c1', 'name', 'Movies', 'audience', 'all', 'members_count', 110)),
  'posts', '[]'::jsonb));
reset role;
select is((select followers_offset from flixvault_channels where id = '00000000-0000-0000-0000-0000000017c1'), 1400, 'sync never writes the offset');
select tests.as_user('00000000-0000-0000-0000-0000000017a1');
select is((fv_channel('00000000-0000-0000-0000-0000000017c1') -> 'channel' ->> 'members_count')::int, 1510, 'shown = members_count + offset');
reset role;

-- ===== payments: mark paid with amount, reports =====
update plans set active = false where true;
insert into plans (id, code, name, price_inr, duration_days) values
  ('00000000-0000-0000-0000-0000000017f1', 'p17_month', 'Month', 199, 30),
  ('00000000-0000-0000-0000-0000000017f2', 'p17_year', 'Year', 999, 365);
update app_mode set free_mode = false, plans_visible_for = 'everyone' where true;
update payment_settings set upi_id = 'shop@okaxis', payee_name = 'Shop', activation_mode = 'manual' where true;
select tests.as_user('00000000-0000-0000-0000-0000000017a2');
insert into tests.m select 'o1', (create_order('00000000-0000-0000-0000-0000000017f1') ->> 'order_id')::uuid;
insert into tests.m select 'o2', (create_order('00000000-0000-0000-0000-0000000017f2') ->> 'order_id')::uuid;
reset role;
select tests.as_user('00000000-0000-0000-0000-0000000017a0');
select throws_ok($$ select admin_mark_paid((select id from tests.m where k = 'o1'), '111122223333', 99) $$,
  'amount does not match the order (expected ₹199.00)');
select lives_ok($$ select admin_mark_paid((select id from tests.m where k = 'o1'), '111122223333', 199) $$, 'mark paid with the right amount');
select is(admin_mark_payment_paid((select id from tests.m where k = 'o2'), '111122224444', 999.00) ->> 'status', 'paid', 'Flixvault name');
select is((select status from payment_orders where id = (select id from tests.m where k = 'o1')), 'paid', 'order paid');
select is((admin_analytics() ->> 'purchases')::int, 2, 'dashboard purchases');
select is((admin_analytics() ->> 'revenue_paise')::int, 119800, 'owner sees revenue');
select ok(admin_analytics() ?& array['installs','installs_ads','installs_organic','installs_ads_content','installs_ads_geo','users',
  'registered','guests','new_subscribers','purchases','active_subscribers','channels_requested','channels_approved',
  'channels_rejected','channels_pending','posts_published','video_views','preview_views','daily'], 'dashboard keys');
select is((admin_analytics(now() - interval '1 day') -> 'daily' -> -1 ->> 'purchases')::int, 2, 'today in the series');
select is((select buyers from attribution_report() where source = 'ads' and campaign = 'fb4a'), 1::bigint, 'campaign buyers');
select is((admin_payment_funnel() -> 'groups' -> 'ads' ->> 'paid')::int, 1, 'funnel paid');
select is((admin_payment_funnel() -> 'orders' ->> 'approved')::int, 2, 'funnel orders');
select is((select purchases from admin_plan_sales() where plan_id = '00000000-0000-0000-0000-0000000017f2'), 1, 'per-plan sales');
select is((select purchases from admin_buyers()), 2, 'buyers list');
select is((select count(*)::int from admin_buyers(2)), 1, 'repeat buyers');
select is((admin_user_stats() ->> 'paying_customers')::int, 1, 'user stats');
select is((select count(*)::int from admin_payment_orders_page('paid')), 2, 'orders page: paid');
select is((select total_count from admin_payment_orders_page('paid', p_limit => 1)), 2::bigint, 'orders page: total count');
select is((select user_purchases from admin_payment_orders_page('all', '00000000-0000-0000-0000-0000000017f1')), 2, 'filter by plan');
select is((admin_payment_orders_totals('paid') ->> 'received_paise')::int, 119800, 'orders totals');
select is((select count(*)::int from admin_payment_orders_page('verify_today')), 0, 'mark paid is bank verified');
-- users
select is((select spent_paise from admin_users(p_filter => 'paying')), 119800::bigint, 'users: total paid');
select is((select count(*)::int from admin_users(p_filter => 'never_paid', p_sort => 'name')), 5, 'users: never paid');
select is((select count(*)::int from admin_users(p_search => '00000000-0000-0000-0000-0000000017a7', p_limit => 1)), 1, 'admin found by exact id');
select is((select count(*)::int from admin_users('u2@x.test', null, null, null, 200, 0)), 1, 'old 6-argument call works');
select is((select total_count from admin_users(p_filter => 'all', p_limit => 2, p_offset => 0) limit 1), 6::bigint, 'users: total count for paging');
-- recommended plan
select lives_ok($$ select admin_set_recommended_plan('00000000-0000-0000-0000-0000000017f2') $$, 'recommend a plan');
select lives_ok($$ select admin_set_recommended_plan('00000000-0000-0000-0000-0000000017f1') $$, 'recommend another');
select is((select count(*)::int from plans where recommended), 1, 'one recommended plan');
reset role;
select tests.as_user('00000000-0000-0000-0000-0000000017a1');
select is(plan_offers() ->> 'recommended_plan_id', '00000000-0000-0000-0000-0000000017f1', 'app sees the recommended plan');
reset role;

-- ===== requests =====
insert into support_requests (id, kind, details, email) values ('00000000-0000-0000-0000-0000000017b1', 'deletion', 'please delete', 'x@y.test');
select tests.as_user('00000000-0000-0000-0000-0000000017a0');
select is((select count(*)::int from admin_support_requests('open', 'deletion', 'x@y')), 1, 'search requests');
select lives_ok($$ select admin_close_support_request('00000000-0000-0000-0000-0000000017b1', 'closed', 'deleted on 1 Dec') $$, 'close with a note');
select is((select note from support_requests where id = '00000000-0000-0000-0000-0000000017b1'), 'deleted on 1 Dec', 'note saved');
select ok((select closed_at is not null from support_requests where id = '00000000-0000-0000-0000-0000000017b1'), 'closed time saved');
select is(admin_open_support_requests(), (select count(*)::int from support_requests where status = 'open'), 'open requests badge');
reset role;

-- ===== push =====
select tests.as_user('00000000-0000-0000-0000-0000000017a0'); select register_push_token('i17-owner', 'tok17-owner-aaaaaaaaaaaaaaaa'); reset role;
select tests.as_user('00000000-0000-0000-0000-0000000017a2'); select register_push_token('i17-play-metaads', 'tok17-u2-bbbbbbbbbbbbbbbbbbbb'); reset role;
select tests.as_user('00000000-0000-0000-0000-0000000017a5'); select register_push_token('i17-retry', 'tok17-u5-cccccccccccccccccccc'); reset role;
select tests.as_user('00000000-0000-0000-0000-0000000017a1'); select register_push_token('tok17-u1-dddddddddddddddddddd'); reset role;
select tests.as_user('00000000-0000-0000-0000-0000000017a3'); select register_push_token('i17-play-handmade', 'tok17-u3-eeeeeeeeeeeeeeeeeeee'); reset role;
select is((select install_id from push_tokens where token = 'tok17-u3-eeeeeeeeeeeeeeeeeeee'), null, 'another account''s install is not linked');
insert into flixvault_follows (user_id, channel_id) values ('00000000-0000-0000-0000-0000000017a1', '00000000-0000-0000-0000-0000000017c1');

select tests.as_user('00000000-0000-0000-0000-0000000017a0');
select is(admin_push_reach('all'), 4, 'reach: phones that did not say no (u5 denied)');
select is(admin_push_reach('test'), 1, 'test: my phone');
select is(admin_push_reach('members'), 1, 'members: followers');
select is(admin_push_reach('channels', array['00000000-0000-0000-0000-0000000017c1']::uuid[]), 1, 'picked channels');
select is(admin_push_reach('never_bought'), 2, 'never bought: no admins, no buyers');
select is(admin_push_reach('logged_in'), 4, 'logged in');
select throws_ok($$ select admin_push_create('Hi', '', null, 'home', null, null, 'channels', '{}'::uuid[], null::timestamptz) $$, 'pick at least one channel');
insert into tests.m values
  ('test', admin_push_create('Test', 'b', 'https://img.test/x.jpg', 'channel', '00000000-0000-0000-0000-0000000017c1', null, 'test', '{}'::uuid[], null::timestamptz)),
  ('fans', admin_push_create('Fans', null, null, 'post', '00000000-0000-0000-0000-0000000017d1', null, 'channels', null::timestamptz,
                             array['00000000-0000-0000-0000-0000000017c1']::uuid[])),
  ('all', admin_push_create('All', null, null, 'none', null, null, 'all'));
select lives_ok($$ select admin_push_kick() $$, 'send now');
reset role;
select is((select recipients from push_messages where id = (select id from tests.m where k = 'test')), 1, 'test message: owner only');
select is((select type from push_messages where id = (select id from tests.m where k = 'test')), 'channel', 'tap opens a channel');
select is((select recipients from push_messages where id = (select id from tests.m where k = 'fans')), 1, 'channel followers');
select is((select recipients from push_messages where id = (select id from tests.m where k = 'all')), 4, 'everyone who allowed');
select tests.as_service();
create temp table claimed as select * from push_claim(1000);
select push_finish((select jsonb_agg(jsonb_build_object('id', id, 'ok', true)) from claimed));
reset role;
select tests.as_user('00000000-0000-0000-0000-0000000017a2');
select push_opened((select id from tests.m where k = 'all'), 'i17-play-metaads');
select push_opened((select id from tests.m where k = 'all'), 'i17-play-metaads');
reset role;
select is((select opened from push_messages where id = (select id from tests.m where k = 'all')), 1, 'a tap counts once per phone');
-- a paid order right after a message is credited to it
update push_messages set auto = true, kind = 'come_back', dedupe_key = 'cb3:x' where id = (select id from tests.m where k = 'all');
update payment_orders set paid_at = case when plan_id = '00000000-0000-0000-0000-0000000017f2' then now() + interval '1 hour'
  else now() - interval '2 days' end where user_id = '00000000-0000-0000-0000-0000000017a2';
select tests.as_user('00000000-0000-0000-0000-0000000017a0');
select is((select count(*)::int from jsonb_array_elements(admin_push_auto_report()) x where x ->> 'kind' = 'come_back_3'), 1, 'third come-back reported apart');
select is((select (x ->> 'paid')::int from jsonb_array_elements(admin_push_auto_report()) x where x ->> 'kind' = 'come_back_3'), 1, 'paid within 24 h');
select is((select (x ->> 'revenue')::int from jsonb_array_elements(admin_push_auto_report()) x where x ->> 'kind' = 'come_back_3'), 999, 'revenue of the first paid order');
select ok(admin_push_overview() ?& array['settings','reachable','tokens','my_phones','autos','messages'], 'overview keys');
select ok((admin_push_overview() -> 'autos') @> '[{"kind":"come_back","delay3":14}]', 'third come-back in autos');
select is(jsonb_array_length(admin_push_overview() -> 'autos'), 8, 'still eight SkyKeep automations');
select is((admin_push_auto_get() -> 'kinds' -> 'new_videos' ->> 'nv_mode'), 'all', 'new video mode');
select is((admin_push_auto_get() -> 'channels' -> 0 ->> 'members')::int, 1, 'channel followers');
select lives_ok($$ select admin_push_auto_save3('come_back', true, 'Back', 'b', 'Back 2', 'b2', 'Back 3', 'b3', 3, 6, 12) $$, 'save three come-back messages');
select throws_ok($$ select admin_push_auto_save3('come_back', true, 'Back', 'b', 'Back 2', 'b2', 'Back 3', 'b3', 3, 6, 5) $$, 'the 3rd message must come after the 2nd');
select lives_ok($$ select admin_push_auto_save3('come_back', true, 'Back', 'b', 'Back 2', 'b2', 'Back 3', 'b3') $$, 'eight-argument save');
select lives_ok($$ select admin_push_channel_mode('00000000-0000-0000-0000-0000000017c1', 'off') $$, 'channel off');
select lives_ok($$ select admin_push_quiet_save(false, 3, 9) $$, 'quiet hours off');
select is(admin_push_schedule_get() ->> 'quiet_on', 'false', 'schedule: quiet off');
select lives_ok($$ select admin_push_nonbuyer_save(true, 'ads', 10, '{20,8}', '[]') $$, 'daily messages: ads only');
reset role;
select is((select daily_audience from push_settings), 'ads', 'daily audience saved');
select is(private.push_quiet((select s from push_settings s where id = 1), 5), false, 'quiet hours switched off');

-- new videos: a channel switched off is not announced
update push_settings set auto_enabled = true, auto_seen_at = now() - interval '1 day', daily_cap = 5 where id = 1;
update flixvault_posts set first_seen_at = now() where true;
select tests.as_service();
select flixvault_apply(jsonb_build_object(
  'channels', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-0000000017c1', 'name', 'Movies', 'audience', 'all'),
                                jsonb_build_object('id', '00000000-0000-0000-0000-0000000017c2', 'name', 'Fan Club', 'audience', 'all')),
  'posts', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-0000000017d3', 'channel_id', '00000000-0000-0000-0000-0000000017c1',
      'title', 'Off channel', 'audience', 'all', 'published_at', now()),
    jsonb_build_object('id', '00000000-0000-0000-0000-0000000017d4', 'channel_id', '00000000-0000-0000-0000-0000000017c2',
      'title', 'Members video', 'audience', 'all', 'published_at', now() - interval '1 minute'))));
reset role;
insert into push_channel_auto values ('00000000-0000-0000-0000-0000000017c2', 'members');
select tests.as_service(); select push_tick(); reset role;
select is((select title from push_messages where kind = 'new_videos'), 'New in Fan Club', 'off channel skipped');
select is((select audience || ':' || channel_ids[1] from push_messages where kind = 'new_videos'),
  'channels:00000000-0000-0000-0000-0000000017c2', 'members mode goes to that channel''s followers');

select * from finish();
rollback;
