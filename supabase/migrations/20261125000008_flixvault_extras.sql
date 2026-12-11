-- Flixvault copy: features ported from Flixvault (gaps A6, B10, C1).
--
--  * A6  report a channel too, with optional details (flixvault_reports.channel_id / details) and Flixvault's
--        RPC report_content_in_app(p_post_id, p_channel_id, p_reason, p_details).
--  * B10 admin-set follower count for mirrored channels: flixvault_channels.followers_offset (the sync never
--        writes it); the app shows members_count + followers_offset. admin_set_followers(p_channel_id, p_shown).
--  * C1  SkyKeep's own plays log: flixvault-feed records every play (video / preview) with fv_record_play;
--        used by the dashboard (admin_analytics video_views / preview_views), admin_most_watched and the
--        app's "Most watched" tab (fv_explore p_tab = 'most_watched').

-- ---------------------------------------------------------------------------
-- A6: reports of posts and channels
-- ---------------------------------------------------------------------------
alter table public.flixvault_reports alter column post_id drop not null;
alter table public.flixvault_reports
  add column if not exists channel_id uuid,
  add column if not exists details text check (details is null or length(details) <= 1000);
alter table public.flixvault_reports drop constraint if exists flixvault_reports_target_check;
alter table public.flixvault_reports add constraint flixvault_reports_target_check
  check (post_id is not null or channel_id is not null);
create index if not exists flixvault_reports_channel_idx on public.flixvault_reports (channel_id);
create index if not exists flixvault_reports_user_idx on public.flixvault_reports (user_id, created_at desc);

-- Flixvault's name and arguments. A Flixvault post / channel lands in flixvault_reports; SkyKeep's own post /
-- channel lands in support_requests (Admin › Requests, kind 'report'). Returns the reported post or channel id.
create or replace function public.report_content_in_app(p_post_id uuid, p_channel_id uuid, p_reason text,
  p_details text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_reason text := left(btrim(coalesce(p_reason, '')), 80);
  v_details text := nullif(left(btrim(coalesce(p_details, '')), 1000), '');
  v_ch uuid := p_channel_id;
begin
  if v_uid is null then raise exception 'please open the app again and retry'; end if;
  if v_reason = '' then raise exception 'choose a reason'; end if;
  if p_post_id is null and p_channel_id is null then raise exception 'nothing to report'; end if;
  if (select count(*) from public.flixvault_reports where user_id = v_uid and created_at > now() - interval '1 day')
     + (select count(*) from public.support_requests where user_id = v_uid and kind = 'report'
          and created_at > now() - interval '1 day') >= 20 then
    raise exception 'thanks — we already have your reports and are reviewing them';
  end if;

  if p_post_id is not null and exists (select 1 from public.flixvault_posts where id = p_post_id) then
    select channel_id into v_ch from public.flixvault_posts where id = p_post_id;
    insert into public.flixvault_reports (user_id, post_id, channel_id, reason, details)
    values (v_uid, p_post_id, v_ch, v_reason, v_details);
    return p_post_id;
  elsif p_post_id is null and exists (select 1 from public.flixvault_channels where id = p_channel_id) then
    insert into public.flixvault_reports (user_id, channel_id, reason, details)
    values (v_uid, p_channel_id, v_reason, v_details);
    return p_channel_id;
  elsif p_post_id is not null and exists (select 1 from public.posts where id = p_post_id) then
    insert into public.support_requests (user_id, kind, target_type, target_id, reason, details)
    values (v_uid, 'report', 'post', p_post_id, v_reason, v_details);
    return p_post_id;
  elsif p_post_id is null and exists (select 1 from public.channels where id = p_channel_id) then
    insert into public.support_requests (user_id, kind, target_type, target_id, reason, details)
    values (v_uid, 'report', 'channel', p_channel_id, v_reason, v_details);
    return p_channel_id;
  end if;
  raise exception 'this content is no longer available';
end $$;
revoke execute on function public.report_content_in_app(uuid, uuid, text, text) from public, anon;
grant execute on function public.report_content_in_app(uuid, uuid, text, text) to authenticated;

-- channel reports count too
create or replace function public.admin_flixvault_channel_stats()
returns table (channel_id uuid, follows bigint, blocks bigint, reports bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'Admins only' using errcode = '42501'; end if;
  return query
    select c.id,
           (select count(*) from public.flixvault_follows f where f.channel_id = c.id),
           (select count(*) from public.flixvault_blocks b where b.channel_id = c.id),
           (select count(*) from public.flixvault_reports r
             where r.channel_id = c.id
                or (r.channel_id is null and r.post_id in (select p.id from public.flixvault_posts p where p.channel_id = c.id)))
      from public.flixvault_channels c;
end $$;

-- ---------------------------------------------------------------------------
-- B10: followers shown = Flixvault's members_count + SkyKeep's offset
-- ---------------------------------------------------------------------------
alter table public.flixvault_channels add column if not exists followers_offset integer not null default 0;

create or replace function public.admin_set_followers(p_channel_id uuid, p_shown integer)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  if p_shown is null or p_shown < 0 or p_shown > 1000000000 then
    raise exception 'followers must be between 0 and 1,000,000,000';
  end if;
  update public.flixvault_channels set followers_offset = p_shown - members_count where id = p_channel_id;
  if not found then raise exception 'channel not found'; end if;
  return p_shown;
end $$;
-- the SkyKeep admin's name for the same call
create or replace function public.admin_flixvault_set_followers(p_channel_id uuid, p_shown integer)
returns integer language sql security definer set search_path = '' as $$
  select public.admin_set_followers(p_channel_id, p_shown)
$$;
revoke execute on function public.admin_set_followers(uuid, integer), public.admin_flixvault_set_followers(uuid, integer)
  from public, anon;
grant execute on function public.admin_set_followers(uuid, integer), public.admin_flixvault_set_followers(uuid, integer)
  to authenticated;

create or replace function public.fv_channels(p_sort text default 'trending', p_search text default null)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'name', c.name, 'description', c.description, 'category', c.category,
           'icon_url', c.icon_url, 'members_count', greatest(0, c.members_count + c.followers_offset), 'rating', c.rating,
           'created_at', c.created_at)
           order by
             case when p_sort = 'latest' then c.created_at end desc nulls last,
             case when p_sort = 'top' then c.rating end desc nulls last,
             c.members_count + c.followers_offset desc), '[]'::jsonb)
    from public.flixvault_channels c
    cross join lateral (
      select '%' || replace(replace(replace(btrim(coalesce(p_search, '')), '\', '\\'), '%', '\%'), '_', '\_') || '%' as pat) s
   where btrim(coalesce(p_search, '')) = ''
      or c.name ilike s.pat or c.description ilike s.pat or c.category ilike s.pat
$$;

create or replace function public.fv_channel(p_channel_id uuid, p_before timestamptz default null)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'channel', jsonb_build_object('id', c.id, 'name', c.name, 'description', c.description,
                 'category', c.category, 'icon_url', c.icon_url,
                 'members_count', greatest(0, c.members_count + c.followers_offset), 'rating', c.rating),
    'folders', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name,
                 'cover_url', f.cover_url, 'position', f.position) order by f.position)
                 from public.flixvault_folders f where f.channel_id = c.id), '[]'::jsonb),
    'posts', coalesce((select jsonb_agg(public.fv_post_json(p) order by p.published_at desc)
               from (select * from public.flixvault_posts p
                      where p.channel_id = c.id and (p_before is null or p.published_at < p_before)
                      order by p.published_at desc limit 50) p), '[]'::jsonb))
    from public.flixvault_channels c where c.id = p_channel_id
$$;

-- ---------------------------------------------------------------------------
-- C1: SkyKeep's plays log
-- ---------------------------------------------------------------------------
create table if not exists public.flixvault_plays (
  id         bigint generated always as identity primary key,
  user_id    uuid references auth.users (id) on delete set null,
  item_id    uuid not null,
  post_id    uuid,
  channel_id uuid,
  kind       text not null check (kind in ('video', 'preview')),
  created_at timestamptz not null default now()
);
create index if not exists flixvault_plays_time_idx on public.flixvault_plays (created_at);
create index if not exists flixvault_plays_user_idx on public.flixvault_plays (user_id, created_at desc);
create index if not exists flixvault_plays_post_idx on public.flixvault_plays (post_id, created_at);
alter table public.flixvault_plays enable row level security;
create policy flixvault_plays_admin on public.flixvault_plays for select to authenticated using ((select public.is_admin()));
revoke all on public.flixvault_plays from anon, authenticated;
grant select on public.flixvault_plays to authenticated;

alter table public.flixvault_posts add column if not exists sk_play_count bigint not null default 0;

-- Called by flixvault-feed (with the user's session) after Flixvault signed a play link.
-- The same user / item / kind within 10 minutes counts once.
create or replace function public.fv_record_play(p_item_id uuid, p_kind text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_post uuid; v_ch uuid;
begin
  if v_uid is null or p_kind not in ('video', 'preview') then return false; end if;
  select i.post_id, p.channel_id into v_post, v_ch
    from public.flixvault_items i join public.flixvault_posts p on p.id = i.post_id where i.id = p_item_id;
  if v_post is null then return false; end if;
  if exists (select 1 from public.flixvault_plays x where x.user_id = v_uid and x.created_at > now() - interval '10 minutes'
               and x.item_id = p_item_id and x.kind = p_kind) then
    return false;
  end if;
  insert into public.flixvault_plays (user_id, item_id, post_id, channel_id, kind) values (v_uid, p_item_id, v_post, v_ch, p_kind);
  update public.flixvault_posts set sk_play_count = sk_play_count + 1 where id = v_post;
  return true;
end $$;
revoke execute on function public.fv_record_play(uuid, text) from public, anon;
grant execute on function public.fv_record_play(uuid, text) to authenticated;

-- "Most watched": SkyKeep plays first, Flixvault's view count as the tie-breaker
create or replace function public.fv_explore(p_tab text default 'all', p_offset int default 0,
  p_limit int default 30, p_search text default null)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(public.fv_post_json(x.p) order by x.ord), '[]'::jsonb)
    from (
      select p, row_number() over (order by
               case when p_tab = 'popular'      then p.like_count end desc nulls last,
               case when p_tab = 'most_watched' then p.sk_play_count end desc nulls last,
               case when p_tab = 'most_watched' then p.view_count end desc nulls last,
               p.published_at desc) ord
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
         p.published_at desc
       limit greatest(1, least(coalesce(p_limit, 30), 100)) offset greatest(0, coalesce(p_offset, 0))
    ) x
$$;

-- Admin: most played Flixvault posts in SkyKeep for a date range (null = all time)
create or replace function public.admin_most_watched(p_from timestamptz default null, p_to timestamptz default null,
  p_limit int default 20)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('post_id', x.post_id, 'title', p.title, 'channel_id', p.channel_id,
             'channel', c.name, 'plays', x.plays, 'video_plays', x.video_plays, 'preview_plays', x.preview_plays,
             'viewers', x.viewers) order by x.plays desc)
    from (select pl.post_id, count(*) plays, count(*) filter (where pl.kind = 'video') video_plays,
                 count(*) filter (where pl.kind = 'preview') preview_plays, count(distinct pl.user_id) viewers
            from public.flixvault_plays pl
           where (p_from is null or pl.created_at >= p_from) and (p_to is null or pl.created_at < p_to)
             and pl.post_id is not null
           group by pl.post_id order by 2 desc limit greatest(1, least(coalesce(p_limit, 20), 100))) x
    join public.flixvault_posts p on p.id = x.post_id
    left join public.flixvault_channels c on c.id = p.channel_id), '[]'::jsonb);
end $$;
revoke execute on function public.admin_most_watched(timestamptz, timestamptz, int) from public, anon;
grant execute on function public.admin_most_watched(timestamptz, timestamptz, int) to authenticated;
