-- "For you": the app's default Explore tab. A per-app-open seed reshuffles the visible videos every time the
-- user opens the app, so new uploads from other channels keep surfacing instead of the same order every time.
--
-- fv_explore gains a 5-arg form with p_seed. For p_tab = 'for_you' it orders the visible posts by a deterministic
-- per-seed shuffle (hashtextextended(id, seed)): the order is stable for one seed (so paging within a single
-- app-open never repeats or drops a video) but different for a different seed (so each open reshuffles). RLS on
-- flixvault_posts still decides which rows the caller may see (ads / organic / Gujarat), so nothing here touches
-- audience logic. The other tabs keep their existing ordering and ignore the seed.
--
-- Shuffle method chosen: a pure seeded shuffle (hashtextextended(p.id::text, p_seed)) — the simplest option that
-- stays a clear reshuffle on every open. A final `p.id` tiebreak makes the order a total order, so paging across
-- pages of one seed can never duplicate or miss a post even when hashes or published_at collide.

create or replace function public.fv_explore(p_tab text, p_offset int, p_limit int, p_search text, p_seed int)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(public.fv_post_json(x.p) order by x.ord), '[]'::jsonb)
    from (
      select p, row_number() over (order by
               case when p_tab = 'popular'      then p.like_count end desc nulls last,
               case when p_tab = 'most_watched' then p.sk_play_count end desc nulls last,
               case when p_tab = 'most_watched' then p.view_count end desc nulls last,
               case when p_tab = 'for_you'      then pg_catalog.hashtextextended(p.id::text, p_seed) end asc nulls last,
               p.published_at desc, p.id) ord
        from public.flixvault_posts p
        cross join lateral (
          select '%' || replace(replace(replace(btrim(coalesce(p_search, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat) s
       where btrim(coalesce(p_search, '')) = ''
          or p.title ilike s.pat or p.caption ilike s.pat
          or exists (select 1 from public.flixvault_channels c where c.id = p.channel_id and c.name ilike s.pat)
       order by
         case when p_tab = 'popular'      then p.like_count end desc nulls last,
         case when p_tab = 'most_watched' then p.sk_play_count end desc nulls last,
         case when p_tab = 'most_watched' then p.view_count end desc nulls last,
         case when p_tab = 'for_you'      then pg_catalog.hashtextextended(p.id::text, p_seed) end asc nulls last,
         p.published_at desc, p.id
       limit greatest(1, least(coalesce(p_limit, 30), 100)) offset greatest(0, coalesce(p_offset, 0))
    ) x
$$;

-- The 4-arg form stays (All / Latest / Popular / Most watched, search), now a thin wrapper with seed 0.
create or replace function public.fv_explore(p_tab text default 'all', p_offset int default 0,
  p_limit int default 30, p_search text default null)
returns jsonb language sql stable set search_path = '' as $$
  select public.fv_explore(p_tab, p_offset, p_limit, p_search, 0)
$$;

revoke execute on function public.fv_explore(text, int, int, text, int) from public, anon;
grant execute on function public.fv_explore(text, int, int, text, int) to authenticated;
