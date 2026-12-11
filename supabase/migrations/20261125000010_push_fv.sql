-- Push notifications: Flixvault's features and RPC names on SkyKeep's push tables (gaps B5, C4, C5).
-- SkyKeep's own push RPCs (admin_push_create 8-arg, admin_push_overview, admin_push_auto_save, admin_push_daily_save,
-- admin_push_settings_save, register_push_token(text), push_opened(uuid)) keep working.
--
--  * Audiences (manual messages): all, ads, organic, premium, free / not_premium, members (follows any channel),
--    channels (follows one of the picked channels), guests, logged_in, never_bought, test (only the owner's phones).
--  * Phones whose app reported "Don't allow" (installs.notif_status = 'denied') are skipped (test messages excepted);
--    phones that never reported are still sent to.
--  * Tap opens: home (stored as type 'none'), post, channel, premium, url. Image: https URL (bucket 'downloads', push/...).
--  * Each delivery remembers its user, phone, send and tap time: per-message and per-kind "paid within 24 h" and
--    revenue (orders with status 'paid' within 24 h after the message reached the phone), tap rate, reachable phones.
--  * New-video messages per channel: off / members (followers only) / all, at most once per N hours per channel.
--  * Come back: three messages (4, 7, 14 days by default). Daily messages: optional "ads installs only".
--  * Quiet hours can be switched off (quiet_on). All hour logic is India time.

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------
alter table public.push_tokens add column if not exists install_id text;
create unique index if not exists push_tokens_install_idx on public.push_tokens (install_id) where install_id is not null;

alter table public.push_messages
  add column if not exists channel_ids uuid[] not null default '{}',
  add column if not exists content_audience text check (content_audience in ('ads', 'organic'));
alter table public.push_messages drop constraint if exists push_messages_audience_check;
alter table public.push_messages add constraint push_messages_audience_check
  check (audience in ('all', 'ads', 'organic', 'premium', 'free', 'not_premium', 'members', 'channels',
                      'guests', 'logged_in', 'never_bought', 'test'));

alter table public.push_deliveries
  add column if not exists user_id uuid,
  add column if not exists install_id text,
  add column if not exists sent_at timestamptz,
  add column if not exists opened_at timestamptz;
create index if not exists push_deliveries_sent_idx on public.push_deliveries (sent_at) where status = 'sent';
create index if not exists push_deliveries_user_idx on public.push_deliveries (user_id, message_id);

alter table public.push_auto
  add column if not exists title3 text,
  add column if not exists body3 text,
  add column if not exists delay3 int,
  add column if not exists nv_mode text not null default 'all' check (nv_mode in ('members', 'all')),
  add column if not exists interval_hours int not null default 4 check (interval_hours between 1 and 48),
  add column if not exists video_post_id uuid;
insert into public.push_auto (kind, enabled, title, body)
values ('new_videos', false, 'New in {channel}', '{title}. Tap to watch.')  -- same texts and state as Flixvault (off)
on conflict (kind) do nothing;
-- new-video announcements follow push_settings.auto_enabled; Flixvault has them off
update public.push_settings set auto_enabled = false where id = 1;
update public.push_auto
   set delay1 = case when delay1 = 5 then 4 else delay1 end,
       delay2 = case when delay2 = 14 then 7 else delay2 end,
       delay3 = coalesce(delay3, 14),
       title3 = coalesce(title3, 'We kept your spot 🍿'),
       body3 = coalesce(body3, 'Start with {title}. {count} new videos are waiting.')
 where kind = 'come_back' and title3 is null;

alter table public.push_settings
  add column if not exists quiet_on boolean not null default true,
  add column if not exists daily_audience text not null default 'all' check (daily_audience in ('all', 'ads'));

create table if not exists public.push_channel_auto (
  channel_id uuid primary key references public.flixvault_channels (id) on delete cascade,
  mode       text not null check (mode in ('off', 'members', 'all'))
);
alter table public.push_channel_auto enable row level security;
revoke all on public.push_channel_auto from anon, authenticated;

create index if not exists flixvault_follows_user_idx on public.flixvault_follows (user_id);
create index if not exists channel_members_user_idx on public.channel_members (user_id);

-- Push images: the admin uploads to the public bucket 'downloads' under push/ (owner write policy already exists).

-- ---------------------------------------------------------------------------
-- Who gets a message
-- ---------------------------------------------------------------------------
create or replace function private.push_quiet(s public.push_settings, p_hour int)
returns boolean language sql immutable set search_path = '' as $$
  select case when not coalesce(s.quiet_on, true) or s.quiet_start = s.quiet_end then false
              when s.quiet_start < s.quiet_end then p_hour >= s.quiet_start and p_hour < s.quiet_end
              else p_hour >= s.quiet_start or p_hour < s.quiet_end end
$$;

create or replace function private.push_recipients(p_audience text, p_channel_ids uuid[], p_content text,
  p_owner uuid, p_target_user uuid)
returns table (token text, user_id uuid, install_id text)
language sql stable security definer set search_path = '' as $$
  select t.token, t.user_id, t.install_id
    from public.push_tokens t
    left join public.installs i on i.install_id = t.install_id
    left join public.profiles p on p.id = t.user_id
   where t.updated_at > now() - interval '60 days'
     and case
       when p_audience = 'test' then t.user_id = p_owner
       when p_target_user is not null then t.user_id = p_target_user and i.notif_status is distinct from 'denied'
       else i.notif_status is distinct from 'denied'
        and (p_content is null or private.fv_aud_ok(p_content, null, private.fv_is_ads(t.user_id)))
        and case p_audience
          when 'all'          then true
          when 'ads'          then private.fv_is_ads(t.user_id)
          when 'organic'      then public.source_of(t.user_id) = 'organic'
          when 'premium'      then public.has_active_plan(t.user_id)
          when 'free'         then not public.has_active_plan(t.user_id)
          when 'not_premium'  then not public.has_active_plan(t.user_id)
          when 'members'      then exists (select 1 from public.flixvault_follows f where f.user_id = t.user_id)
                                or exists (select 1 from public.channel_members cm where cm.user_id = t.user_id)
          when 'channels'     then exists (select 1 from public.flixvault_follows f
                                            where f.user_id = t.user_id and f.channel_id = any (coalesce(p_channel_ids, '{}')))
                                or exists (select 1 from public.channel_members cm
                                            where cm.user_id = t.user_id and cm.channel_id = any (coalesce(p_channel_ids, '{}')))
          when 'guests'       then coalesce(p.is_guest, true)
          when 'logged_in'    then p.is_guest = false
          when 'never_bought' then not exists (select 1 from public.payment_orders o where o.user_id = t.user_id and o.status = 'paid')
                                and not exists (select 1 from public.subscriptions s where s.user_id = t.user_id)
                                and not public.is_admin(t.user_id)
          else false end
     end
$$;

create or replace function public.push_fanout(p_message uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare m public.push_messages; n int;
begin
  select * into m from public.push_messages where id = p_message and status = 'queued' for update;
  if not found then return 0; end if;
  insert into public.push_deliveries (message_id, token, user_id, install_id)
  select m.id, r.token, r.user_id, r.install_id
    from private.push_recipients(m.audience, m.channel_ids, m.content_audience, m.created_by, m.target_user) r;
  get diagnostics n = row_count;
  update public.push_messages set status = case when n = 0 then 'sent' else 'sending' end, recipients = n where id = m.id;
  return n;
end $$;

create or replace function public.push_finish(p_results jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  with r as (
    select (x->>'id')::bigint id, coalesce((x->>'ok')::boolean, false) ok,
           coalesce((x->>'retry')::boolean, false) retry, left(x->>'error', 300) err
      from jsonb_array_elements(coalesce(p_results, '[]')) x)
  update public.push_deliveries d
     set status = case when r.ok then 'sent' when r.retry and d.tries < 3 then 'queued' else 'failed' end,
         error = r.err, updated_at = now(), sent_at = case when r.ok then now() else d.sent_at end
    from r where d.id = r.id;

  delete from public.push_tokens t
   using public.push_deliveries d, jsonb_array_elements(coalesce(p_results, '[]')) x
   where coalesce((x->>'unregistered')::boolean, false) and d.id = (x->>'id')::bigint and t.token = d.token;

  update public.push_messages m
     set sent = s.sent, failed = s.failed, status = case when s.open = 0 then 'sent' else m.status end
    from (select d.message_id,
                 count(*) filter (where d.status = 'sent') sent,
                 count(*) filter (where d.status = 'failed') failed,
                 count(*) filter (where d.status in ('queued', 'sending')) open
            from public.push_deliveries d
           where d.message_id in (select dd.message_id from public.push_deliveries dd
                                   join jsonb_array_elements(coalesce(p_results, '[]')) x on dd.id = (x->>'id')::bigint)
           group by d.message_id) s
   where m.id = s.message_id and m.status = 'sending';
end $$;

-- ---------------------------------------------------------------------------
-- App side (Flixvault's arguments; SkyKeep install ids are text)
-- ---------------------------------------------------------------------------
create or replace function public.register_push_token(p_install_id text, p_token text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_token text := btrim(coalesce(p_token, ''));
begin
  if auth.uid() is null or length(v_token) not between 20 and 4096 then return; end if;
  if coalesce(p_install_id, '') = '' or exists (select 1 from public.installs i
       where i.install_id = p_install_id and i.user_id is distinct from auth.uid() and i.user_id is not null) then
    -- not this account's install: keep the token without the phone link
    perform public.register_push_token(v_token);
    return;
  end if;
  delete from public.push_tokens where install_id = p_install_id and token <> v_token;
  insert into public.push_tokens (token, user_id, install_id, updated_at) values (v_token, auth.uid(), p_install_id, now())
  on conflict (token) do update set user_id = excluded.user_id, install_id = excluded.install_id, updated_at = now();
end $$;

-- a tap, counted once per phone
create or replace function public.push_opened(p_message_id uuid, p_install_id text)
returns void language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if auth.uid() is null then return; end if;
  update public.push_deliveries d set opened_at = now()
   where d.id = (select x.id from public.push_deliveries x
                  where x.message_id = p_message_id and x.opened_at is null
                    and (x.install_id = p_install_id or x.user_id = auth.uid())
                  order by (x.install_id = p_install_id) desc nulls last limit 1);
  get diagnostics n = row_count;
  if n > 0 then update public.push_messages set opened = opened + 1 where id = p_message_id; end if;
end $$;

-- SkyKeep's old call: marks this user's delivery too (older deliveries without a user still count every tap)
create or replace function public.push_opened(p_mid uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if auth.uid() is null then return; end if;
  update public.push_deliveries d set opened_at = now()
   where d.id = (select x.id from public.push_deliveries x
                  where x.message_id = p_mid and x.user_id = auth.uid() and x.opened_at is null limit 1);
  get diagnostics n = row_count;
  if n > 0 or not exists (select 1 from public.push_deliveries x where x.message_id = p_mid and x.user_id = auth.uid()) then
    update public.push_messages set opened = opened + 1 where id = p_mid;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Per-user automations (every 5 minutes from push_tick): come back x3, welcome video, daily audience
-- ---------------------------------------------------------------------------
create or replace function private.push_automations()
returns int language plpgsql security definer set search_path = '' as $$
declare
  s public.push_settings; a public.push_auto; u record; o record; v record; m public.push_daily_msgs;
  v_ist timestamp := now() at time zone 'Asia/Kolkata'; v_hour int; quiet boolean; n int := 0;
  plans jsonb; vars jsonb; list public.push_daily_msgs[]; cnt int; i int; k int; plans_ok boolean; step int;
  vp uuid; vt text; vc text; vcid uuid; vth text; vv bigint; vn bigint;
begin
  select * into s from public.push_settings where id = 1;
  v_hour := extract(hour from v_ist)::int;
  quiet := private.push_quiet(s, v_hour);

  select jsonb_build_object(
    'trial_price', (select price_inr from public.plans where active order by price_inr, position limit 1),
    'trial_duration', (select private.push_duration(duration_days, duration_hours) from public.plans where active order by price_inr, position limit 1),
    'from_price', (select min(price_inr) from public.plans where active),
    'best_plan', (select name from public.plans where active order by duration_days desc, price_inr desc limit 1),
    'best_price', (select price_inr from public.plans where active order by duration_days desc, price_inr desc limit 1),
    'best_duration', (select private.push_duration(duration_days, duration_hours) from public.plans where active
                       order by duration_days desc, price_inr desc limit 1))
    into plans;

  -- ---- Payment kinds ----
  select * into a from public.push_auto where kind = 'payment_approved';
  if a.enabled then
    for o in select sb.id, sb.user_id, pl.name plan_name, sb.ends_at
               from public.subscriptions sb left join public.plans pl on pl.id = sb.plan_id
              where sb.kind = 'paid' and sb.status = 'active' and sb.ends_at > now()
                and sb.created_at > greatest(now() - interval '1 hour', a.enabled_at)
                and exists (select 1 from public.push_tokens t where t.user_id = sb.user_id) loop
      if private.push_user_msg('payment_approved', o.user_id, a.title, a.body,
           jsonb_build_object('plan', coalesce(o.plan_name, 'Premium'),
                              'end_date', to_char(o.ends_at at time zone 'Asia/Kolkata', 'DD Mon YYYY')),
           'none', null, null, null, 'pa:' || o.id) then n := n + 1; end if;
    end loop;
  end if;

  select * into a from public.push_auto where kind = 'payment_failed';
  if a.enabled then
    for o in select po.id, po.user_id, pl.name plan_name, po.amount_paise
               from public.payment_orders po left join public.plans pl on pl.id = po.plan_id
              where po.status = 'failed' and po.updated_at > greatest(now() - interval '1 hour', a.enabled_at)
                and po.user_id is not null and not public.has_active_plan(po.user_id)
                and exists (select 1 from public.push_tokens t where t.user_id = po.user_id) loop
      if private.push_user_msg('payment_failed', o.user_id, a.title, a.body,
           jsonb_build_object('plan', coalesce(o.plan_name, 'Premium'), 'price', o.amount_paise / 100),
           'premium', null, null, null, 'pf:' || o.id) then n := n + 1; end if;
    end loop;
  end if;

  select * into a from public.push_auto where kind = 'plan_ending';
  if a.enabled and not quiet then
    for o in select sb.id, sb.user_id, pl.name plan_name
               from public.subscriptions sb left join public.plans pl on pl.id = sb.plan_id
              where sb.status = 'active' and sb.ends_at between now() + interval '1 hour' and now() + interval '24 hours'
                and not exists (select 1 from public.subscriptions x where x.user_id = sb.user_id and x.status = 'active'
                                 and x.ends_at > sb.ends_at + interval '1 hour')
                and exists (select 1 from public.push_tokens t where t.user_id = sb.user_id) loop
      if private.push_user_msg('plan_ending', o.user_id, a.title, a.body,
           jsonb_build_object('plan', coalesce(o.plan_name, 'Premium')), 'premium', null, null, null, 'pe:' || o.id)
      then n := n + 1; end if;
    end loop;
  end if;

  -- ---- Marketing kinds (quiet hours, 2-hour gap, never admins) ----
  if quiet then return n; end if;

  for u in
    select t.user_id uid, min(t.created_at) first_token, au.created_at signed_up,
           public.source_of(t.user_id) src, private.fv_is_ads(t.user_id) ads,
           public.has_active_plan(t.user_id) premium, max(t.updated_at) last_active
      from public.push_tokens t join auth.users au on au.id = t.user_id
     where t.updated_at > now() - interval '60 days'
       and not exists (select 1 from public.admins ad where ad.user_id = t.user_id)
       and not exists (select 1 from public.push_messages pm where pm.target_user = t.user_id and pm.auto
                        and pm.kind not in ('payment_approved', 'payment_failed') and pm.created_at > now() - interval '2 hours')
     group by t.user_id, au.created_at
  loop
    plans_ok := private.push_plans_ok(u.src);

    -- Premium ended
    select * into a from public.push_auto where kind = 'plan_ended';
    if a.enabled and not u.premium and plans_ok then
      select sb.id, pl.name plan_name, sb.ends_at into o
        from public.subscriptions sb left join public.plans pl on pl.id = sb.plan_id
       where sb.user_id = u.uid and sb.status = 'active' and sb.ends_at < now() and sb.ends_at > now() - interval '30 days'
       order by sb.ends_at desc limit 1;
      if found then
        if o.ends_at > now() - interval '24 hours' and o.ends_at > a.enabled_at then
          if private.push_user_msg('plan_ended', u.uid, a.title, a.body, plans || jsonb_build_object('plan', coalesce(o.plan_name, 'Premium')),
               'premium', null, null, null, 'pd1:' || o.id) then n := n + 1; continue; end if;
        elsif o.ends_at between now() - make_interval(days => coalesce(a.delay2, 3)) - interval '24 hours'
                            and now() - make_interval(days => coalesce(a.delay2, 3)) then
          if private.push_user_msg('plan_ended', u.uid, coalesce(a.title2, a.title), coalesce(a.body2, a.body),
               plans || jsonb_build_object('plan', coalesce(o.plan_name, 'Premium')), 'premium', null, null, null, 'pd2:' || o.id)
          then n := n + 1; continue; end if;
        end if;
      end if;
    end if;

    -- Payment reminder
    select * into a from public.push_auto where kind = 'payment_reminder';
    if a.enabled and not u.premium and plans_ok then
      select po.id, po.status, pl.name plan_name, po.amount_paise, po.duration_days, po.duration_hours, po.created_at into o
        from public.payment_orders po left join public.plans pl on pl.id = po.plan_id
       where po.user_id = u.uid order by po.created_at desc limit 1;
      if found and o.status in ('pending', 'expired', 'cancelled') and o.created_at > a.enabled_at - interval '2 days' then
        vars := jsonb_build_object('plan', coalesce(o.plan_name, 'Premium'), 'price', o.amount_paise / 100,
                                   'duration', private.push_duration(o.duration_days, o.duration_hours));
        if o.created_at between now() - make_interval(hours => coalesce(a.delay1, 1)) - interval '6 hours'
                            and now() - make_interval(hours => coalesce(a.delay1, 1)) then
          if private.push_user_msg('payment_reminder', u.uid, a.title, a.body, vars, 'premium', null, null, null, 'pr1:' || o.id)
          then n := n + 1; continue; end if;
        elsif o.created_at between now() - make_interval(hours => coalesce(a.delay2, 24)) - interval '24 hours'
                               and now() - make_interval(hours => coalesce(a.delay2, 24)) then
          if private.push_user_msg('payment_reminder', u.uid, coalesce(a.title2, a.title), coalesce(a.body2, a.body), vars,
               'premium', null, null, null, 'pr2:' || o.id) then n := n + 1; continue; end if;
        end if;
      end if;
    end if;

    -- Welcome: the owner's chosen video (if this user may see it) or today's most watched
    select * into a from public.push_auto where kind = 'welcome';
    if a.enabled and u.first_token >= a.enabled_at - interval '1 minute'
       and u.first_token < now() - make_interval(hours => coalesce(a.delay1, 3))
       and u.first_token > now() - interval '3 days'
       and not exists (select 1 from public.push_messages pm where pm.target_user = u.uid and pm.kind = 'welcome') then
      vp := null; vt := null; vc := null; vth := null;
      if a.video_post_id is not null then
        select p.id, p.title, c.name,
               (select it.thumb_url from public.flixvault_items it where it.post_id = p.id order by it.position limit 1)
          into vp, vt, vc, vth
          from public.flixvault_posts p join public.flixvault_channels c on c.id = p.channel_id
         where p.id = a.video_post_id and not p.hidden and not c.hidden
           and private.fv_aud_ok(p.audience, u.src, u.ads) and private.fv_aud_ok(c.audience, u.src, u.ads)
           and not exists (select 1 from public.flixvault_blocks b where b.user_id = u.uid and b.channel_id = p.channel_id);
      end if;
      if vp is null then
        select x.post_id, x.title, x.channel, x.thumb into vp, vt, vc, vth from private.push_pick(u.uid, u.src, u.ads, 'trending') x;
      end if;
      if vp is not null and private.push_user_msg('welcome', u.uid, a.title, a.body,
           jsonb_build_object('title', vt, 'channel', vc), 'post', vp::text, vth, vp, 'wl:' || u.uid)
      then n := n + 1; continue; end if;
    end if;

    -- Come back: three steps (delay1 / delay2 / delay3 days without opening the app)
    select * into a from public.push_auto where kind = 'come_back';
    if a.enabled and u.last_active < now() - make_interval(days => coalesce(a.delay1, 4))
       and u.last_active > now() - interval '45 days' then
      select count(*) cnt, (array_agg(p.id order by p.published_at desc))[1] pid
        into o
        from public.flixvault_posts p join public.flixvault_channels c on c.id = p.channel_id
       where not p.hidden and not c.hidden and p.published_at > u.last_active
         and private.fv_aud_ok(p.audience, u.src, u.ads) and private.fv_aud_ok(c.audience, u.src, u.ads);
      if o.cnt >= 2 then
        select p.title, c.name channel,
               (select it.thumb_url from public.flixvault_items it where it.post_id = p.id order by it.position limit 1) thumb
          into v from public.flixvault_posts p join public.flixvault_channels c on c.id = p.channel_id where p.id = o.pid;
        vars := jsonb_build_object('title', v.title, 'channel', v.channel, 'count', o.cnt, 'more', o.cnt - 1);
        step := case
          when coalesce(a.title3, '') <> '' and u.last_active < now() - make_interval(days => coalesce(a.delay3, 14))
               -- switch-over: an absence that already got the old 2nd message at 14 days gets no 3rd
               and not exists (select 1 from public.push_messages pm
                                where pm.dedupe_key = 'cb2:' || u.uid || ':' || (u.last_active at time zone 'Asia/Kolkata')::date
                                  and pm.created_at > u.last_active + interval '13 days') then 3
          when u.last_active < now() - make_interval(days => coalesce(a.delay2, 7)) then 2
          else 1 end;
        if not exists (select 1 from public.push_messages pm
                        where pm.dedupe_key = 'cb' || step || ':' || u.uid || ':' || (u.last_active at time zone 'Asia/Kolkata')::date)
           and (step < 3 or u.last_active < now() - make_interval(days => coalesce(a.delay3, 14)))
           and private.push_user_msg('come_back', u.uid,
                 case step when 1 then a.title when 2 then coalesce(a.title2, a.title) else coalesce(a.title3, a.title2, a.title) end,
                 case step when 1 then a.body when 2 then coalesce(a.body2, a.body) else coalesce(a.body3, a.body2, a.body) end,
                 vars, 'post', o.pid::text, v.thumb, o.pid,
                 'cb' || step || ':' || u.uid || ':' || (u.last_active at time zone 'Asia/Kolkata')::date)
        then n := n + 1; continue; end if;
      end if;
    end if;

    -- Daily messages: free users in their first delay2 days, at the chosen IST hours (optionally ads installs only)
    select * into a from public.push_auto where kind = 'daily';
    if a.enabled and not u.premium and v_hour = any (s.daily_hours)
       and (coalesce(s.daily_audience, 'all') = 'all' or u.ads)
       and u.signed_up > now() - make_interval(days => coalesce(a.delay2, 14))
       and not exists (select 1 from public.push_messages pm
                        where pm.dedupe_key = 'dy:' || u.uid || ':' || to_char(v_ist, 'YYYY-MM-DD-HH24')) then
      select array_agg(x order by x.pos) into list from public.push_daily_msgs x
       where x.enabled and (x.source not in ('plan', 'premium') or plans_ok);
      cnt := coalesce(array_length(list, 1), 0);
      if cnt > 0 then
        i := (select count(*) from public.push_messages pm where pm.target_user = u.uid and pm.kind = 'daily')::int;
        for k in 0 .. cnt - 1 loop
          m := list[((i + k) % cnt) + 1];
          vp := null; vt := null; vc := null; vcid := null; vth := null; vv := 0; vn := 0;
          exit when m.source = 'plan';
          select x.post_id, x.title, x.channel, x.channel_id, x.thumb, x.views, x.n_channel
            into vp, vt, vc, vcid, vth, vv, vn from private.push_pick(u.uid, u.src, u.ads, m.source) x;
          exit when vp is not null;
          m := null;
        end loop;
        if m.pos is not null then
          vars := plans || case when vp is null then '{}'::jsonb else jsonb_build_object(
                    'title', vt, 'channel', vc, 'views', coalesce(vv, 0), 'count', coalesce(vn, 0)) end;
          if m.source = 'trending' and coalesce(vv, 0) < 20 then
            m.body := 'Today''s most watched on SkyKeep. Don''t miss it.';
          end if;
          if private.push_user_msg('daily', u.uid, m.title, m.body, vars,
               case m.source when 'plan' then 'premium' when 'channel' then 'channel' else 'post' end,
               case m.source when 'plan' then null when 'channel' then vcid::text else vp::text end,
               vth, vp, 'dy:' || u.uid || ':' || to_char(v_ist, 'YYYY-MM-DD-HH24'))
          then n := n + 1; end if;
        end if;
      end if;
    end if;
  end loop;
  return n;
end $$;

-- ---------------------------------------------------------------------------
-- Every minute: new-video messages per channel mode, automations, fan-out, wake the sender
-- ---------------------------------------------------------------------------
create or replace function public.push_tick()
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.push_settings; a public.push_auto; p record; quiet boolean; today_auto int; mid uuid; v_aud text;
begin
  if not pg_try_advisory_xact_lock(hashtext('skykeep_push_tick')) then return; end if;
  select * into s from public.push_settings where id = 1;

  -- 1) new-video announcement: channel mode off / members / all (default from new_videos), N hours per channel
  if s.auto_enabled and exists (select 1 from public.flixvault_posts where first_seen_at > s.auto_seen_at and not hidden) then
    select * into a from public.push_auto where kind = 'new_videos';
    quiet := private.push_quiet(s, extract(hour from now() at time zone 'Asia/Kolkata')::int);
    select count(*) into today_auto from public.push_messages
     where kind = 'new_videos' and created_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
    if not quiet and today_auto < s.daily_cap then
      select fp.id, fp.title, case when c.audience <> 'all' then c.audience else fp.audience end audience, c.id cid,
             c.name channel, coalesce(o.mode, a.nv_mode, 'all') mode,
             (select i.thumb_url from public.flixvault_items i where i.post_id = fp.id order by i.position limit 1) thumb
        into p
        from public.flixvault_posts fp join public.flixvault_channels c on c.id = fp.channel_id
        left join public.push_channel_auto o on o.channel_id = c.id
       where fp.first_seen_at > s.auto_seen_at and not fp.hidden and not c.hidden
         and coalesce(o.mode, a.nv_mode, 'all') <> 'off'
         and not exists (select 1 from public.push_messages pm join public.flixvault_posts p2 on p2.id = pm.ref_post
                          where pm.kind = 'new_videos' and p2.channel_id = c.id
                            and pm.created_at > now() - make_interval(hours => coalesce(a.interval_hours, 4)))
       order by fp.published_at desc limit 1;
      if found then
        v_aud := p.audience;
        insert into public.push_messages (kind, title, body, image, type, target, ref_post, audience, channel_ids,
                                          content_audience, auto)
        values ('new_videos',
                left(coalesce(nullif(btrim(private.push_render(coalesce(a.title, 'New: {title}'),
                       jsonb_build_object('title', p.title, 'channel', p.channel))), ''), 'New: ' || p.title), 80),
                nullif(left(btrim(private.push_render(coalesce(a.body, 'Watch now on {channel}'),
                       jsonb_build_object('title', p.title, 'channel', p.channel))), 240), ''),
                p.thumb, 'post', p.id::text, p.id,
                case when p.mode = 'members' then 'channels' else v_aud end,
                case when p.mode = 'members' then array[p.cid] else '{}'::uuid[] end,
                case when p.mode = 'members' and v_aud in ('ads', 'organic') then v_aud end,
                true);
      end if;
      update public.push_settings set auto_seen_at = now() where id = 1;
    end if;
  end if;

  -- 2) per-user automations every 5 minutes; a problem here never stops normal sending
  if extract(minute from now())::int % 5 = 0 then
    begin
      perform private.push_automations();
    exception when others then
      raise warning 'push_automations failed: %', sqlerrm;
    end;
  end if;

  -- 3) due messages -> deliveries
  for mid in select id from public.push_messages where status = 'queued' and scheduled_at <= now() order by scheduled_at limit 300 loop
    perform public.push_fanout(mid);
  end loop;

  -- 4) wake the sender only when something is waiting
  if exists (select 1 from public.push_deliveries where status = 'queued') then
    perform private.call_function('push-send');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Admin (owner), Flixvault's names
-- ---------------------------------------------------------------------------
-- paid within 24 h of the message reaching the phone (first paid order per user) and that money
create or replace function private.push_message_money(p_mid uuid)
returns table (paid bigint, revenue bigint) language sql stable security definer set search_path = '' as $$
  select count(distinct o.user_id), coalesce(sum(o.amount_paise), 0) / 100
    from public.push_deliveries d
    join public.push_messages m on m.id = d.message_id
    cross join lateral (select y.user_id, y.amount_paise from public.payment_orders y
                         where y.user_id = coalesce(d.user_id, m.target_user) and y.status = 'paid'
                           and y.paid_at between coalesce(d.sent_at, d.updated_at) and coalesce(d.sent_at, d.updated_at) + interval '24 hours'
                         order by y.paid_at limit 1) o
   where d.message_id = p_mid and d.status = 'sent'
$$;

-- p_action_type: home | post | channel | premium | url;  p_audience: see the list at the top ('test' = my phones)
create or replace function public.admin_push_create(p_title text, p_body text, p_image_url text, p_action_type text,
  p_action_id text, p_action_url text, p_audience text, p_channel_ids uuid[], p_scheduled_at timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid; v_type text := coalesce(nullif(p_action_type, ''), 'home');
begin
  perform private.require_owner();
  if coalesce(btrim(p_title), '') = '' then raise exception 'enter a title'; end if;
  if v_type not in ('home', 'post', 'channel', 'premium', 'url') then raise exception 'unknown action'; end if;
  if v_type in ('post', 'channel') and coalesce(btrim(p_action_id), '') = '' then raise exception 'pick what the message opens'; end if;
  if v_type = 'url' and coalesce(p_action_url, '') !~ '^https?://' then raise exception 'enter a link starting with https://'; end if;
  if coalesce(p_audience, '') not in ('all', 'ads', 'organic', 'premium', 'free', 'not_premium', 'members', 'channels',
                                      'guests', 'logged_in', 'never_bought', 'test') then
    raise exception 'unknown audience';
  end if;
  if p_audience = 'channels' and coalesce(array_length(p_channel_ids, 1), 0) = 0 then raise exception 'pick at least one channel'; end if;
  if coalesce(btrim(p_image_url), '') <> '' and p_image_url !~ '^https://' then raise exception 'the image must be an https link'; end if;
  insert into public.push_messages (title, body, image, type, target, url, audience, channel_ids, scheduled_at, created_by)
  values (left(btrim(p_title), 80), nullif(left(btrim(coalesce(p_body, '')), 240), ''), nullif(btrim(coalesce(p_image_url, '')), ''),
          case v_type when 'home' then 'none' else v_type end,
          case when v_type in ('post', 'channel') then btrim(p_action_id) end,
          case when v_type = 'url' then btrim(p_action_url) end,
          p_audience, case when p_audience = 'channels' then p_channel_ids else '{}' end,
          case when p_audience = 'test' then now() else greatest(coalesce(p_scheduled_at, now()), now()) end, auth.uid())
  returning id into v;
  return v;
end $$;

-- SkyKeep's own arguments + p_channel_ids (9th, optional): the old 7/8-argument calls keep working.
-- p_type: none | post | channel (p_target = flixvault_channels id) | premium | url
drop function if exists public.admin_push_create(text, text, text, text, text, text, text, timestamptz);
create or replace function public.admin_push_create(
  p_title text, p_body text, p_image text, p_type text, p_target text, p_url text,
  p_audience text, p_scheduled_at timestamptz default null, p_channel_ids uuid[] default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v uuid; v_aud text := coalesce(nullif(p_audience, ''), 'all'); v_type text := coalesce(nullif(p_type, ''), 'none');
begin
  if not public.is_owner() then raise exception 'Owner only' using errcode = '42501'; end if;
  if v_aud not in ('all', 'ads', 'organic', 'premium', 'free', 'not_premium', 'members', 'channels',
                   'guests', 'logged_in', 'never_bought', 'test') then
    raise exception 'unknown audience';
  end if;
  if v_aud = 'channels' and coalesce(array_length(p_channel_ids, 1), 0) = 0 then raise exception 'pick at least one channel'; end if;
  if v_type in ('post', 'channel') and coalesce(btrim(p_target), '') = '' then raise exception 'pick what the message opens'; end if;
  insert into public.push_messages (title, body, image, type, target, url, audience, channel_ids, scheduled_at, created_by)
  values (btrim(p_title), nullif(btrim(coalesce(p_body, '')), ''), nullif(btrim(coalesce(p_image, '')), ''),
          v_type, nullif(btrim(coalesce(p_target, '')), ''), nullif(btrim(coalesce(p_url, '')), ''), v_aud,
          case when v_aud = 'channels' then p_channel_ids else '{}' end,
          case when v_aud = 'test' then now() else coalesce(p_scheduled_at, now()) end, auth.uid())
  returning id into v;
  return v;
end $$;

-- phones a message would reach right now
create or replace function public.admin_push_reach(p_audience text, p_channel_ids uuid[] default '{}')
returns int language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_owner();
  return (select count(*) from private.push_recipients(p_audience, coalesce(p_channel_ids, '{}'), null, auth.uid(), null));
end $$;

-- queue and send what is due now (right after "Send")
create or replace function public.admin_push_kick()
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner();
  perform public.push_tick();
end $$;

-- SkyKeep's keys (settings, phones, users, autos, daily_msgs, messages) + Flixvault's (reachable, tokens, my_phones,
-- sent_7d, sent_today_all, configured, last_error). Messages: broadcast + test messages, newest first, with
-- recipients / sent / failed / opened / paid / revenue.  status: queued (= Flixvault "scheduled") | sending | sent | cancelled
drop function if exists public.admin_push_overview();
create or replace function public.admin_push_overview(p_limit int default 50)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_today timestamptz := date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata';
begin
  if not public.is_owner() then raise exception 'Owner only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'settings', (select to_jsonb(s) - 'id' from public.push_settings s where id = 1),
    'phones', (select count(*) from public.push_tokens where updated_at > now() - interval '60 days'),
    'users', (select count(distinct user_id) from public.push_tokens where updated_at > now() - interval '60 days'),
    'reachable', (select count(*) from private.push_recipients('all', '{}', null, auth.uid(), null)),
    'tokens', (select count(*) from public.push_tokens),
    'my_phones', (select count(*) from public.push_tokens where user_id = auth.uid()),
    'sent_7d', (select count(*) from public.push_messages where status = 'sent' and audience <> 'test' and target_user is null
                 and created_at > now() - interval '7 days'),
    'sent_today_all', (select count(*) from public.push_messages where audience = 'all' and target_user is null
                        and status in ('queued', 'sending', 'sent') and scheduled_at >= v_today),
    'configured', (select url <> '' from private.meta_cron where id = 1),
    'last_error', (select d.error from public.push_deliveries d where d.status = 'failed' and d.updated_at > now() - interval '1 day'
                    order by d.id desc limit 1),
    'autos', coalesce((select jsonb_agg(to_jsonb(a) || jsonb_build_object(
               'sent_7d', (select count(*) from public.push_messages m where m.kind = a.kind and m.created_at > now() - interval '7 days'),
               'opened_7d', (select coalesce(sum(m.opened), 0) from public.push_messages m where m.kind = a.kind and m.created_at > now() - interval '7 days'))
               order by array_position(array['welcome','daily','come_back','payment_reminder','payment_failed','payment_approved','plan_ending','plan_ended'], a.kind))
               from public.push_auto a where a.kind <> 'new_videos'), '[]'::jsonb),
    'daily_msgs', coalesce((select jsonb_agg(to_jsonb(d) order by d.pos) from public.push_daily_msgs d), '[]'::jsonb),
    'messages', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
        select m.id, m.title, m.body, m.type, m.target, m.url, m.audience, m.status, m.scheduled_at, m.auto, m.kind,
               m.created_at, m.recipients, m.sent, m.failed, m.opened, m.image as image_url,
               case m.type when 'none' then 'home' else m.type end as action_type, m.channel_ids,
               (select max(d.sent_at) from public.push_deliveries d where d.message_id = m.id) as sent_at,
               mm.paid, mm.revenue
          from (select * from public.push_messages where target_user is null order by created_at desc
                 limit greatest(1, least(coalesce(p_limit, 50), 200))) m
          cross join lateral private.push_message_money(m.id) mm) x), '[]'::jsonb));
end $$;

-- per kind: sent, tapped, paid within 24 h, revenue (₹). 2nd / 3rd steps reported as <kind>_2 / <kind>_3
create or replace function public.admin_push_auto_report(p_days int default 7)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_owner();
  return coalesce((
    select jsonb_agg(jsonb_build_object('kind', kind, 'sent', sent, 'opened', opened, 'paid', paid, 'revenue', revenue)
                     order by sent desc)
      from (
        select case when m.dedupe_key ~ '^(cb2|pr2|pd2):' then m.kind || '_2'
                    when m.dedupe_key ~ '^cb3:' then m.kind || '_3' else m.kind end as kind,
               count(*) as sent,
               count(*) filter (where d.opened_at is not null) as opened,
               count(distinct o.user_id) as paid,
               coalesce(sum(o.amount_paise), 0) / 100 as revenue
          from public.push_messages m
          join public.push_deliveries d on d.message_id = m.id and d.status = 'sent'
          left join lateral (select y.user_id, y.amount_paise from public.payment_orders y
                              where y.user_id = coalesce(d.user_id, m.target_user) and y.status = 'paid'
                                and y.paid_at between coalesce(d.sent_at, d.updated_at) and coalesce(d.sent_at, d.updated_at) + interval '24 hours'
                              order by y.paid_at limit 1) o on true
         where m.auto
           and coalesce(d.sent_at, d.updated_at) > now() - make_interval(days => greatest(1, least(coalesce(p_days, 7), 90)))
         group by 1) x), '[]'::jsonb);
end $$;

create or replace function public.admin_push_auto_get()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_owner();
  return jsonb_build_object(
    'kinds', (select jsonb_object_agg(a.kind, jsonb_build_object(
                'enabled', case when a.kind = 'new_videos' then (select auto_enabled from public.push_settings where id = 1) else a.enabled end,
                'title', a.title, 'body', a.body, 'nv_mode', a.nv_mode, 'interval_hours', a.interval_hours,
                'title2', a.title2, 'body2', a.body2, 'title3', a.title3, 'body3', a.body3,
                'delay1', a.delay1, 'delay2', a.delay2, 'delay3', a.delay3, 'video_post_id', a.video_post_id))
                from public.push_auto a),
    'channels', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'name', ch.name,
                  'members', (select count(*) from public.flixvault_follows f where f.channel_id = ch.id),
                  'mode', o.mode) order by ch.name)
                from public.flixvault_channels ch left join public.push_channel_auto o on o.channel_id = ch.id
               where not ch.hidden), '[]'::jsonb),
    'sent_7d', (select coalesce(jsonb_object_agg(k, n), '{}'::jsonb) from (
                  select kind as k, count(*) as n from public.push_messages
                   where auto and created_at > now() - interval '7 days' group by 1) x));
end $$;

create or replace function public.admin_push_auto_save3(
  p_kind text, p_enabled boolean, p_title text, p_body text,
  p_title2 text default null, p_body2 text default null, p_title3 text default null, p_body3 text default null,
  p_delay1 int default null, p_delay2 int default null, p_delay3 int default null,
  p_video_post_id uuid default null, p_nv_mode text default null, p_interval_hours int default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner();
  if coalesce(btrim(p_title), '') = '' then raise exception 'enter a title'; end if;
  if p_kind in ('payment_reminder', 'plan_ended', 'come_back') and p_title2 is not null and btrim(p_title2) = '' then
    raise exception 'enter a title for the 2nd message';
  end if;
  if p_kind = 'come_back' and p_title3 is not null and btrim(p_title3) = '' then
    raise exception 'enter a title for the 3rd message';
  end if;
  if p_delay1 is not null and p_delay1 not between 1 and 90 then raise exception 'pick a time from the list'; end if;
  if p_delay2 is not null and p_delay2 not between 1 and 90 then raise exception 'pick a time from the list'; end if;
  if p_delay3 is not null and p_delay3 not between 1 and 90 then raise exception 'pick a time from the list'; end if;
  if p_nv_mode is not null and p_nv_mode not in ('members', 'all') then raise exception 'unknown setting'; end if;
  if p_interval_hours is not null and p_interval_hours not between 1 and 48 then raise exception 'pick a time from the list'; end if;
  if p_kind = 'come_back' then
    if coalesce(p_delay2, (select delay2 from public.push_auto where kind = 'come_back'), 7)
       <= coalesce(p_delay1, (select delay1 from public.push_auto where kind = 'come_back'), 4) then
      raise exception 'the 2nd message must come after the 1st';
    end if;
    if coalesce(p_delay3, (select delay3 from public.push_auto where kind = 'come_back'), 14)
       <= coalesce(p_delay2, (select delay2 from public.push_auto where kind = 'come_back'), 7) then
      raise exception 'the 3rd message must come after the 2nd';
    end if;
  end if;
  update public.push_auto
     set enabled = coalesce(p_enabled, false),
         title = left(btrim(p_title), 80), body = left(coalesce(btrim(p_body), ''), 240),
         title2 = case when p_title2 is null then title2 else left(btrim(p_title2), 80) end,
         body2 = case when p_body2 is null then body2 else left(btrim(p_body2), 240) end,
         title3 = case when p_title3 is null then title3 else left(btrim(p_title3), 80) end,
         body3 = case when p_body3 is null then body3 else left(btrim(p_body3), 240) end,
         delay1 = coalesce(p_delay1, delay1), delay2 = coalesce(p_delay2, delay2), delay3 = coalesce(p_delay3, delay3),
         video_post_id = case when p_kind = 'welcome' then p_video_post_id else video_post_id end,
         nv_mode = coalesce(p_nv_mode, nv_mode), interval_hours = coalesce(p_interval_hours, interval_hours),
         enabled_at = case when coalesce(p_enabled, false) and not enabled then now() else enabled_at end,
         updated_at = now()
   where kind = p_kind;
  if not found then raise exception 'unknown message type'; end if;
  if p_kind = 'new_videos' then
    -- turning it on never announces old videos
    update public.push_settings
       set auto_seen_at = case when coalesce(p_enabled, false) and not auto_enabled then now() else auto_seen_at end,
           auto_enabled = coalesce(p_enabled, false)
     where id = 1;
  end if;
end $$;

-- p_mode: default (no row) | off | members | all
create or replace function public.admin_push_channel_mode(p_channel_id uuid, p_mode text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner();
  if p_mode is null or p_mode = 'default' then
    delete from public.push_channel_auto where channel_id = p_channel_id;
  elsif p_mode in ('off', 'members', 'all') then
    if not exists (select 1 from public.flixvault_channels where id = p_channel_id) then raise exception 'channel not found'; end if;
    insert into public.push_channel_auto (channel_id, mode) values (p_channel_id, p_mode)
    on conflict (channel_id) do update set mode = excluded.mode;
  else
    raise exception 'unknown setting';
  end if;
end $$;

-- quiet hours + daily ("nonbuyer") messages, Flixvault's keys
create or replace function public.admin_push_schedule_get()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.push_settings; a public.push_auto;
begin
  perform private.require_owner();
  select * into s from public.push_settings where id = 1;
  select * into a from public.push_auto where kind = 'daily';
  return jsonb_build_object(
    'quiet_on', s.quiet_on and s.quiet_start <> s.quiet_end, 'quiet_from', s.quiet_start, 'quiet_to', s.quiet_end,
    'nb_hours', to_jsonb(s.daily_hours), 'nb_audience', s.daily_audience, 'nb_enabled', a.enabled,
    'nb_days', coalesce(a.delay2, 14),
    'nb_msgs', coalesce((select jsonb_agg(to_jsonb(x) order by x.pos) from public.push_daily_msgs x), '[]'::jsonb),
    'nb_reach', (select count(distinct t.user_id) from public.push_tokens t join auth.users au on au.id = t.user_id
                  left join public.installs i on i.install_id = t.install_id
                  where t.updated_at > now() - interval '60 days'
                    and au.created_at > now() - make_interval(days => coalesce(a.delay2, 14))
                    and i.notif_status is distinct from 'denied'
                    and not public.is_admin(t.user_id) and not public.has_active_plan(t.user_id)
                    and (s.daily_audience = 'all' or private.fv_is_ads(t.user_id))),
    'nb_sent_7d', (select count(*) from public.push_messages where kind = 'daily' and created_at > now() - interval '7 days'));
end $$;

create or replace function public.admin_push_quiet_save(p_on boolean, p_from int, p_to int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner();
  if p_from not between 0 and 23 or p_to not between 0 and 23 or p_from = p_to then raise exception 'pick two different times'; end if;
  update public.push_settings set quiet_on = coalesce(p_on, false), quiet_start = p_from, quiet_end = p_to where id = 1;
end $$;

create or replace function public.admin_push_nonbuyer_save(p_enabled boolean, p_audience text, p_days int, p_hours int[], p_msgs jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare x jsonb;
begin
  perform private.require_owner();
  if p_audience not in ('all', 'ads') then raise exception 'unknown audience'; end if;
  if p_days is null or p_days not between 1 and 90 then raise exception 'pick a number of days from the list'; end if;
  if coalesce(array_length(p_hours, 1), 0) = 0 or exists (select 1 from unnest(p_hours) h where h not between 0 and 23) then
    raise exception 'pick at least one time';
  end if;
  update public.push_settings
     set daily_audience = p_audience, daily_hours = (select array_agg(distinct h order by h) from unnest(p_hours) h)
   where id = 1;
  update public.push_auto
     set enabled = coalesce(p_enabled, false), delay2 = p_days,
         enabled_at = case when coalesce(p_enabled, false) and not enabled then now() else enabled_at end, updated_at = now()
   where kind = 'daily';
  for x in select * from jsonb_array_elements(coalesce(p_msgs, '[]'::jsonb)) loop
    if coalesce(btrim(x->>'title'), '') = '' then raise exception 'every message needs a title'; end if;
    update public.push_daily_msgs
       set title = left(btrim(x->>'title'), 80), body = left(coalesce(btrim(x->>'body'), ''), 240),
           enabled = coalesce((x->>'enabled')::boolean, true)
     where pos = (x->>'pos')::int;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema private from public, anon, authenticated;
revoke execute on function public.push_fanout(uuid), public.push_finish(jsonb), public.push_tick() from public, anon, authenticated;
grant execute on function public.push_finish(jsonb) to service_role;
revoke execute on function public.admin_push_create(text, text, text, text, text, text, text, timestamptz, uuid[]),
  public.register_push_token(text, text), public.push_opened(uuid, text), public.push_opened(uuid),
  public.admin_push_create(text, text, text, text, text, text, text, uuid[], timestamptz), public.admin_push_reach(text, uuid[]),
  public.admin_push_kick(), public.admin_push_overview(int), public.admin_push_auto_report(int), public.admin_push_auto_get(),
  public.admin_push_auto_save3(text, boolean, text, text, text, text, text, text, int, int, int, uuid, text, int),
  public.admin_push_channel_mode(uuid, text), public.admin_push_schedule_get(), public.admin_push_quiet_save(boolean, int, int),
  public.admin_push_nonbuyer_save(boolean, text, int, int[], jsonb) from public, anon;
grant execute on function public.admin_push_create(text, text, text, text, text, text, text, timestamptz, uuid[]),
  public.register_push_token(text, text), public.push_opened(uuid, text), public.push_opened(uuid),
  public.admin_push_create(text, text, text, text, text, text, text, uuid[], timestamptz), public.admin_push_reach(text, uuid[]),
  public.admin_push_kick(), public.admin_push_overview(int), public.admin_push_auto_report(int), public.admin_push_auto_get(),
  public.admin_push_auto_save3(text, boolean, text, text, text, text, text, text, int, int, int, uuid, text, int),
  public.admin_push_channel_mode(uuid, text), public.admin_push_schedule_get(), public.admin_push_quiet_save(boolean, int, int),
  public.admin_push_nonbuyer_save(boolean, text, int, int[], jsonb) to authenticated;
