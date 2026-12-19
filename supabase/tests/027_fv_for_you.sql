-- "For you": the seeded shuffle of fv_explore. Same seed -> same order (stable paging within one app-open);
-- different seed -> a different order (reshuffles on each open); every seed covers the same posts; paging across
-- pages of one seed never duplicates or drops a post.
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
grant usage on schema tests to authenticated;

-- An organic member and a channel with 12 visible ('all' audience) posts. The title carries a token so we can
-- also prove search still works in the for_you tab.
insert into auth.users (id, email, is_anonymous) values
  ('00000000-0000-0000-0000-0000000022f1', 'foryou22@x.test', false);
insert into private.user_sources values ('00000000-0000-0000-0000-0000000022f1', 'organic') on conflict (user_id) do nothing;
update profiles set is_guest = false where id = '00000000-0000-0000-0000-0000000022f1';

select tests.as_service();
select flixvault_apply(jsonb_build_object(
  'channels', jsonb_build_array(jsonb_build_object('id', '00000000-0000-0000-0000-0000000022c1',
     'name', 'Shuffle Channel', 'audience', 'all', 'members_count', 100)),
  'posts', (select jsonb_agg(jsonb_build_object(
             'id', ('00000000-0000-0000-0000-0000000022' || lpad(g::text, 2, '0'))::uuid,
             'channel_id', '00000000-0000-0000-0000-0000000022c1',
             'title', 'foryoutok clip ' || g, 'audience', 'all',
             'published_at', now() - (g || ' minutes')::interval, 'view_count', g,
             'items', jsonb_build_array(jsonb_build_object(
               'id', ('00000000-0000-0000-0000-0000001022' || lpad(g::text, 2, '0'))::uuid, 'kind', 'video'))))
           from generate_series(1, 12) g)));
reset role;

select tests.as_user('00000000-0000-0000-0000-0000000022f1');

-- Every seed returns the same 12 posts, just in its own order.
select is(jsonb_array_length(fv_explore('for_you', 0, 12, 'foryoutok', 1)), 12, 'for_you returns all 12 visible posts');
select set_eq(
  $$ select value ->> 'id' from jsonb_array_elements(fv_explore('for_you', 0, 12, 'foryoutok', 1)) value $$,
  $$ select value ->> 'id' from jsonb_array_elements(fv_explore('for_you', 0, 12, 'foryoutok', 2)) value $$,
  'two seeds return the same set of 12 ids');

-- The shuffle actually reshuffles: across seeds 1..5 there is more than one distinct ordering.
select cmp_ok(
  (select count(distinct ids)::int from (
     select (select array_agg(v ->> 'id' order by o)
               from jsonb_array_elements(fv_explore('for_you', 0, 12, 'foryoutok', s)) with ordinality t(v, o)) as ids
       from generate_series(1, 5) s) z),
  '>', 1, 'the order differs for at least one seed pair (it reshuffles)');

-- Stable for a given seed: the same seed gives the same order twice.
select is(
  (select array_agg(v ->> 'id' order by o)
     from jsonb_array_elements(fv_explore('for_you', 0, 12, 'foryoutok', 7)) with ordinality t(v, o)),
  (select array_agg(v ->> 'id' order by o)
     from jsonb_array_elements(fv_explore('for_you', 0, 12, 'foryoutok', 7)) with ordinality t(v, o)),
  'the same seed gives the same order twice (stable)');

-- Paging within one seed: two pages of 6 cover all 12, with no duplicate and no gap.
select is(jsonb_array_length(fv_explore('for_you', 0, 6, 'foryoutok', 3)), 6, 'page 1 of seed 3 has 6');
select is(jsonb_array_length(fv_explore('for_you', 6, 6, 'foryoutok', 3)), 6, 'page 2 of seed 3 has 6');
select is(
  (select count(*)::int from (
     select v ->> 'id' as id from jsonb_array_elements(fv_explore('for_you', 0, 6, 'foryoutok', 3)) v
     union all
     select v ->> 'id' from jsonb_array_elements(fv_explore('for_you', 6, 6, 'foryoutok', 3)) v) u),
  12, 'the two pages return 12 rows in total (no gap)');
select is(
  (select count(distinct id)::int from (
     select v ->> 'id' as id from jsonb_array_elements(fv_explore('for_you', 0, 6, 'foryoutok', 3)) v
     union all
     select v ->> 'id' from jsonb_array_elements(fv_explore('for_you', 6, 6, 'foryoutok', 3)) v) u),
  12, 'the 12 across the two pages are all distinct (no duplicate)');

-- Search still filters inside for_you, and the 4-arg form (seed 0) still works for every tab.
select is(jsonb_array_length(fv_explore('for_you', 0, 12, 'nomatchxyz', 1)), 0, 'search filters the for_you tab');
select is(jsonb_array_length(fv_explore('for_you', 0, 12, 'foryoutok')), 12, '4-arg for_you (seed 0) returns the 12');
select is(jsonb_array_length(fv_explore('latest', 0, 12, 'foryoutok')), 12, 'the other tabs still work via the 4-arg');

select * from finish();
rollback;
