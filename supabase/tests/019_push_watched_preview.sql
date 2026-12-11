-- Daily "Still thinking about {title}?" message: picks the video the user last previewed (Flixvault's list).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select no_plan();

insert into auth.users (id, email, is_anonymous) values ('00000000-0000-0000-0000-0000000019a1', null, true);
select flixvault_apply(jsonb_build_object(
  'channels', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-0000000019c1', 'name', 'Movies', 'audience', 'all')),
  'posts', jsonb_build_array(
    jsonb_build_object('id', '00000000-0000-0000-0000-0000000019d1', 'channel_id', '00000000-0000-0000-0000-0000000019c1', 'title', 'Seen Film',
      'audience', 'all', 'published_at', now() - interval '3 days', 'view_count', 5,
      'items', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-0000000019e1', 'kind', 'video', 'is_premium', true))),
    jsonb_build_object('id', '00000000-0000-0000-0000-0000000019d2', 'channel_id', '00000000-0000-0000-0000-0000000019c1', 'title', 'Other Film',
      'audience', 'all', 'published_at', now(), 'view_count', 900,
      'items', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-0000000019e2', 'kind', 'video', 'is_premium', true))))));

select is((select title from push_daily_msgs where pos = 7), 'Still thinking about {title}? 🍿', 'Flixvault message 7 added');
select is((select source from push_daily_msgs where pos = 8), 'channel', 'channel message moved to 8');
select is((select count(*)::int from private.push_pick('00000000-0000-0000-0000-0000000019a1', 'organic', false, 'watched')), 0,
  'nothing previewed: no "still thinking" message');
insert into flixvault_plays (user_id, item_id, post_id, channel_id, kind)
values ('00000000-0000-0000-0000-0000000019a1', '00000000-0000-0000-0000-0000000019e1', '00000000-0000-0000-0000-0000000019d1',
        '00000000-0000-0000-0000-0000000019c1', 'preview');
select is((select title from private.push_pick('00000000-0000-0000-0000-0000000019a1', 'organic', false, 'watched')), 'Seen Film',
  'the previewed video is picked, not the most watched one');
select is((select title from private.push_pick('00000000-0000-0000-0000-0000000019a1', 'organic', false, 'trending')), 'Other Film',
  'other sources unchanged');

select * from finish();
rollback;
