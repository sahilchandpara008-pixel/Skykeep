-- Daily message "Still thinking about {title}? 🍿" like Flixvault: people who watched a preview of a video in the
-- last 7 days (and did not buy) are reminded of that video. Uses SkyKeep's own plays log (flixvault_plays).

alter table public.push_daily_msgs drop constraint if exists push_daily_msgs_source_check;
alter table public.push_daily_msgs add constraint push_daily_msgs_source_check
  check (source in ('trending', 'newest', 'premium', 'channel', 'plan', 'watched'));

create index if not exists flixvault_plays_user_preview_idx on public.flixvault_plays (user_id, created_at desc) where kind = 'preview';

create or replace function private.push_pick(p_uid uuid, p_src text, p_ads boolean, p_source text)
returns table (post_id uuid, title text, channel text, channel_id uuid, thumb text, views bigint, n_channel bigint)
language sql stable security definer set search_path = '' as $$
  with seen as (
    select pl.post_id, max(pl.created_at) at_ from public.flixvault_plays pl
     where p_source = 'watched' and pl.user_id = p_uid and pl.kind = 'preview' and pl.post_id is not null
       and pl.created_at > now() - interval '7 days'
     group by pl.post_id),
  vis as (
    select p.*, c.name cname, s.at_ seen_at
      from public.flixvault_posts p join public.flixvault_channels c on c.id = p.channel_id
      left join seen s on s.post_id = p.id
     where not p.hidden and not c.hidden
       and private.fv_aud_ok(p.audience, p_src, p_ads) and private.fv_aud_ok(c.audience, p_src, p_ads)
       and (p_source <> 'watched' or s.at_ is not null)
       and not exists (select 1 from public.flixvault_blocks b where b.user_id = p_uid and b.channel_id = p.channel_id)
       and not exists (select 1 from public.push_messages m
                        where m.target_user = p_uid and m.ref_post = p.id and m.created_at > now() - interval '7 days')),
  pick as (
    select v.* from vis v
     where p_source not in ('premium', 'watched') or exists (select 1 from public.flixvault_items i where i.post_id = v.id and i.is_premium)
     order by case p_source when 'newest' then extract(epoch from v.published_at)
                            when 'watched' then extract(epoch from v.seen_at)
                            else v.view_count::float8 end desc nulls last,
              case when p_source = 'channel' then random() else 0 end
     limit 1)
  select k.id, k.title, k.cname, k.channel_id,
         (select i.thumb_url from public.flixvault_items i where i.post_id = k.id order by i.position limit 1),
         k.view_count,
         (select count(*) from vis v2 where v2.channel_id = k.channel_id)
    from pick k
$$;
revoke execute on function private.push_pick(uuid, text, boolean, text) from public, anon, authenticated;

-- "watched" is a Premium offer: only for people who may see plans (like 'plan' and 'premium')
do $$
declare d text;
begin
  select pg_get_functiondef('private.push_automations()'::regprocedure) into d;
  if position('x.source not in (''plan'', ''premium'')' in d) > 0 then
    execute replace(d, 'x.source not in (''plan'', ''premium'')', 'x.source not in (''plan'', ''premium'', ''watched'')');
  end if;
end $$;

-- Flixvault's message list: "Still thinking about …" is number 7, the channel message moves to 8
do $$
begin
  if not exists (select 1 from public.push_daily_msgs where source = 'watched') then
    update public.push_daily_msgs set pos = pos + 1 where pos >= 7;
    insert into public.push_daily_msgs (pos, title, body, source, enabled)
    values (7, 'Still thinking about {title}? 🍿', 'You watched the preview. Get the full video with Premium.', 'watched', true);
  end if;
end $$;
