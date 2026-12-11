-- Meta ROAS: connect the website ad click to the app install, like Flixvault (20261005000013_meta_roas.sql).
--
-- The ads APK is installed from the website, so Meta cannot attribute it the Play Store way. When someone taps
-- Download on /get or /d, the website saves their Meta click id (fbc), browser id (fbp), IP and browser in
-- public.ad_clicks. When the ads app is first opened from the same network within 48 hours, the install is
-- linked to that click, and every later app event for that user (install, registration, views, checkout,
-- purchase) carries fbc / fbp / IP / user agent, so Meta can credit the purchase to the ad.
--
-- Also: app events from the Play build (com.skykeep.play) are accepted, not only the website/ads APK.

alter table public.installs
  add column if not exists client_ip   text,
  add column if not exists fbc         text,
  add column if not exists fbp         text,
  add column if not exists ad_click_id bigint references public.ad_clicks (id) on delete set null;
alter table public.ad_clicks add column if not exists install_id text;
create index if not exists ad_clicks_ip_idx on public.ad_clicks (ip, created_at desc) where install_id is null;

-- The caller's IP (Cloudflare first, then the proxy chain).
create or replace function private.req_client_ip() returns text
language sql stable set search_path = '' as $$
  select nullif(trim(split_part(coalesce(private.req_header('cf-connecting-ip'), private.req_header('x-real-ip'),
                                         private.req_header('x-forwarded-for'), ''), ',', 1)), '')
$$;

-- On install (or when it becomes ads): link the newest unused ad click from the same IP in the last 48 hours.
create or replace function private.installs_link_click() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c public.ad_clicks;
begin
  if new.client_ip is null then new.client_ip := left(private.req_client_ip(), 100); end if;
  if new.source = 'ads' and new.ad_click_id is null and new.client_ip is not null then
    select * into c from public.ad_clicks a
     where a.ip = new.client_ip and a.install_id is null and a.created_at > now() - interval '48 hours'
       and (a.fbc is not null or a.fbp is not null)
     order by a.created_at desc limit 1;
    if found then
      new.ad_click_id := c.id; new.fbc := c.fbc; new.fbp := c.fbp;
      update public.ad_clicks set install_id = new.install_id where id = c.id;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists installs_link_click on public.installs;
create trigger installs_link_click before insert or update of source, user_id on public.installs
  for each row execute function private.installs_link_click();

-- One place that queues app events: same rules as before, plus the install's click ids, IP and browser.
create or replace function private.meta_enqueue(p_event text, p_user uuid, p_event_id text, p_order uuid default null,
  p_value numeric default null, p_custom jsonb default '{}', p_time timestamptz default now(), p_ads boolean default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare ctx private.app_measurement_context; v_name text; v_inst text; i public.installs;
begin
  if p_user is null then return false; end if;
  if not coalesce(p_ads, private.is_ads_user(p_user)) then return false; end if;           -- ads users only
  if exists (select 1 from public.measurement_preferences m where m.user_id = p_user and not m.advertising) then
    return false;                                                                           -- the user said no
  end if;
  select * into ctx from private.app_measurement_context where user_id = p_user;
  v_inst := coalesce(ctx.install_id,
                     (select x.install_id from public.installs x where x.user_id = p_user order by x.created_at desc limit 1));
  -- the click that brought this user (this install, else any of the user's linked installs)
  select * into i from public.installs x where x.install_id = v_inst;
  if i.fbc is null and i.fbp is null then
    select * into i from public.installs x where x.user_id = p_user and (x.fbc is not null or x.fbp is not null)
     order by x.created_at desc limit 1;
  end if;
  if p_order is not null then
    select pl.name into v_name from public.payment_orders o left join public.plans pl on pl.id = o.plan_id where o.id = p_order;
  end if;
  insert into public.meta_events (event_name, event_id, user_id, order_id, value_inr, created_at, action_source,
    app_data, anon_id, custom_data, client_ip, client_ua, fbc, fbp, content_name, config_revision)
  values (p_event, p_event_id, p_user, p_order, p_value, coalesce(p_time, now()), 'app',
    ctx.app_data, v_inst,
    coalesce(p_custom, '{}') || case when p_order is null then '{}'::jsonb else jsonb_build_object('order_id', p_order::text) end,
    coalesce(ctx.last_ip, i.client_ip), ctx.last_ua, i.fbc, i.fbp, v_name, (select revision from public.meta_settings limit 1))
  on conflict (event_id) do nothing;
  return found;
end $$;
revoke execute on function private.meta_enqueue(text, uuid, text, uuid, numeric, jsonb, timestamptz, boolean) from public, anon, authenticated;

-- Play build: accept com.skykeep.play app context as well as com.skykeep.app.
do $$
declare d text;
begin
  select pg_get_functiondef('public.set_measurement_preferences(boolean, boolean, jsonb)'::regprocedure) into d;
  if position('ext->>1 <> ''com.skykeep.app''' in d) > 0 then
    execute replace(d, 'ext->>1 <> ''com.skykeep.app''', 'ext->>1 not in (''com.skykeep.app'', ''com.skykeep.play'')');
  end if;
end $$;
