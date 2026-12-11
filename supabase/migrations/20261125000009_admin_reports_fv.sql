-- Admin numbers and tools ported from Flixvault (gaps B1, B2, B3, B4, B6, B7, B8). Flixvault's RPC names,
-- arguments and JSON shapes, mapped onto SkyKeep's schema:
--   * a sale = payment_orders.status 'paid' (Flixvault 'approved'), counted at paid_at (Flixvault verified_at);
--   * open orders = 'pending' / 'submitted' / 'review' (Flixvault 'initiated' / 'pending');
--   * attribution = the user's first install (public.installs), ads = installs.source 'ads';
--   * admin accounts are left out of every money / user number (their own test payments);
--   * all days are India days (Asia/Kolkata).
-- Money is only shown to the owner.

create or replace function public.is_admin_user(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins a where a.user_id = p_user)
$$;
revoke execute on function public.is_admin_user(uuid) from public, anon;
grant execute on function public.is_admin_user(uuid) to authenticated;

create index if not exists payment_orders_paid_at_idx on public.payment_orders (paid_at) where status = 'paid';
create index if not exists payment_orders_created_idx on public.payment_orders (created_at);
create index if not exists payment_orders_plan_idx on public.payment_orders (plan_id, created_at);
create index if not exists profiles_created_idx on public.profiles (created_at);

-- ---------------------------------------------------------------------------
-- B1 dashboard
-- ---------------------------------------------------------------------------
create or replace function public.admin_analytics(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_owner boolean := public.is_owner();
  v_from  timestamptz;
  v_to    timestamptz := coalesce(p_to, now());
  v       jsonb;
begin
  if not public.is_admin() then raise exception 'admins only' using errcode = '42501'; end if;
  -- series window: the range, or the last 30 days for all time; at most 120 days
  v_from := greatest(coalesce(p_from, v_to - interval '30 days'), v_to - interval '120 days');

  with ins as (
    select i.created_at, i.source, i.geo_blocked from public.installs i
     where (p_from is null or i.created_at >= p_from) and (p_to is null or i.created_at < p_to)
  ), usr as (
    select p.created_at, p.is_guest from public.profiles p
     where not public.is_admin_user(p.id)
       and (p_from is null or p.created_at >= p_from) and (p_to is null or p.created_at < p_to)
  ), sales as (
    select o.user_id, o.amount_paise, o.paid_at from public.payment_orders o
     where o.status = 'paid' and o.paid_at is not null and not public.is_admin_user(o.user_id)
  ), paid as (
    select * from sales where (p_from is null or paid_at >= p_from) and (p_to is null or paid_at < p_to)
  ), first_paid as (
    select user_id, min(paid_at) as first_at from sales group by user_id
  ), plays as (
    select pl.kind from public.flixvault_plays pl
     where (p_from is null or pl.created_at >= p_from) and (p_to is null or pl.created_at < p_to)
  ), days as (
    select d::date as day from generate_series((v_from at time zone 'Asia/Kolkata')::date,
                                               (v_to at time zone 'Asia/Kolkata')::date, interval '1 day') d
  ), d_ins as (
    select (i.created_at at time zone 'Asia/Kolkata')::date as day,
           count(*) filter (where i.source = 'ads') as ads, count(*) filter (where i.source is distinct from 'ads') as org
      from public.installs i where i.created_at >= v_from - interval '1 day' group by 1
  ), d_sales as (
    select (s.paid_at at time zone 'Asia/Kolkata')::date as day, count(*) as n, sum(s.amount_paise) as paise
      from sales s where s.paid_at >= v_from - interval '1 day' group by 1
  ), d_users as (
    select (p.created_at at time zone 'Asia/Kolkata')::date as day, count(*) as n
      from public.profiles p where p.created_at >= v_from - interval '1 day' and not public.is_admin_user(p.id) group by 1
  )
  select jsonb_build_object(
    'installs',             (select count(*) from ins),
    'installs_ads',         (select count(*) from ins where source = 'ads'),
    'installs_ads_content', (select count(*) from ins where source = 'ads' and not geo_blocked),
    'installs_ads_geo',     (select count(*) from ins where source = 'ads' and geo_blocked),
    'installs_organic',     (select count(*) from ins where source is distinct from 'ads'),
    'users',                (select count(*) from usr),
    'registered',           (select count(*) from usr where not is_guest),
    'guests',               (select count(*) from usr where is_guest),
    'active_subscribers',   (select count(distinct s.user_id) from public.subscriptions s
                              where s.status = 'active' and s.starts_at <= now() and s.ends_at > now()
                                and not public.is_admin_user(s.user_id)),
    'purchases',            (select count(*) from paid),
    'new_subscribers',      (select count(*) from first_paid f
                              where (p_from is null or f.first_at >= p_from) and (p_to is null or f.first_at < p_to)),
    'revenue_paise',        case when v_owner then (select coalesce(sum(amount_paise), 0) from paid) end,
    'channels_requested',   (select count(*) from public.channels c
                              where c.created_by is not null and not public.is_admin_user(c.created_by)
                                and (p_from is null or c.created_at >= p_from) and (p_to is null or c.created_at < p_to)),
    'channels_approved',    (select count(*) from public.channels c where c.review_status = 'approved'
                                and (p_from is null or c.updated_at >= p_from) and (p_to is null or c.updated_at < p_to)),
    'channels_rejected',    (select count(*) from public.channels c where c.review_status = 'rejected'
                                and (p_from is null or c.updated_at >= p_from) and (p_to is null or c.updated_at < p_to)),
    'channels_pending',     (select count(*) from public.channels c where c.review_status = 'pending'),
    'posts_published',      (select count(*) from public.posts p where p.status = 'published'
                                and (p_from is null or coalesce(p.publish_at, p.created_at) >= p_from)
                                and (p_to is null or coalesce(p.publish_at, p.created_at) < p_to)),
    'video_views',          (select count(*) from plays where kind = 'video'),
    'preview_views',        (select count(*) from plays where kind = 'preview'),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object(
                'day', d.day,
                'installs_ads', coalesce(di.ads, 0),
                'installs_organic', coalesce(di.org, 0),
                'users', coalesce(du.n, 0),
                'purchases', coalesce(ds.n, 0),
                'revenue_paise', case when v_owner then coalesce(ds.paise, 0) end) order by d.day), '[]'::jsonb)
                from days d left join d_ins di on di.day = d.day left join d_sales ds on ds.day = d.day
                left join d_users du on du.day = d.day))
  into v;
  return v;
end $$;

-- Campaign table: installs, logged-in users and buyers per source / campaign (first install of each user).
create or replace function public.attribution_report(p_from timestamptz default '-infinity', p_to timestamptz default 'infinity')
returns table (source text, campaign text, installs bigint, registrations bigint, buyers bigint, subscriptions bigint,
               revenue_inr bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_owner();
  return query
  with inst as (
    select i.source, coalesce(i.utm_campaign, '') as campaign, count(*) as n
      from public.installs i
     where i.created_at >= coalesce(p_from, '-infinity') and i.created_at < coalesce(p_to, 'infinity')
     group by 1, 2
  ), firsts as (
    select distinct on (i.user_id) i.user_id, i.source, coalesce(i.utm_campaign, '') as campaign, i.created_at
      from public.installs i where i.user_id is not null order by i.user_id, i.created_at
  ), users as (
    select f.source, f.campaign,
           count(distinct f.user_id) filter (where not pr.is_guest) as registrations,
           count(distinct o.user_id) as buyers, count(o.id) as subs,
           coalesce(sum(o.amount_paise), 0) / 100 as revenue
      from firsts f
      join public.profiles pr on pr.id = f.user_id
      left join public.payment_orders o on o.user_id = f.user_id and o.status = 'paid'
     where f.created_at >= coalesce(p_from, '-infinity') and f.created_at < coalesce(p_to, 'infinity')
       and not public.is_admin_user(f.user_id)
     group by 1, 2
  )
  select coalesce(inst.source, users.source), coalesce(inst.campaign, users.campaign),
         coalesce(inst.n, 0)::bigint, coalesce(users.registrations, 0)::bigint, coalesce(users.buyers, 0)::bigint,
         coalesce(users.subs, 0)::bigint, coalesce(users.revenue, 0)::bigint
    from inst full join users on users.source = inst.source and users.campaign = inst.campaign
   order by 3 desc;
end $$;

-- ---------------------------------------------------------------------------
-- B2 payments funnel (installs in the range → tried to pay → paid), split ads / organic
-- ---------------------------------------------------------------------------
create or replace function public.admin_payment_funnel(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  perform private.require_owner();
  with pay as (
    select o.user_id, bool_or(o.status = 'paid') as paid,
           bool_or(o.status in ('pending', 'submitted', 'review')) as open
      from public.payment_orders o where o.user_id is not null group by o.user_id
  ), per as (
    select case when i.source = 'ads' then 'ads' else 'organic' end as grp,
           p.user_id is not null as tried, coalesce(p.paid, false) as paid,
           coalesce(p.open and not p.paid, false) as waiting
      from public.installs i left join pay p on p.user_id = i.user_id
     where (p_from is null or i.created_at >= p_from) and (p_to is null or i.created_at < p_to)
       and (i.user_id is null or not public.is_admin_user(i.user_id))
  ), grp as (
    select g.grp, count(*) as installs, count(*) filter (where tried) as tried, count(*) filter (where paid) as paid,
           count(*) filter (where tried and not paid and waiting) as waiting,
           count(*) filter (where tried and not paid and not waiting) as not_paid
      from (select 'all' as grp, tried, paid, waiting from per union all select grp, tried, paid, waiting from per) g
     group by g.grp
  ), ord as (
    select o.* from public.payment_orders o
     where (o.user_id is null or not public.is_admin_user(o.user_id))
       and (p_from is null or o.created_at >= p_from) and (p_to is null or o.created_at < p_to)
  )
  select jsonb_build_object(
    'groups', (select coalesce(jsonb_object_agg(grp, jsonb_build_object('installs', installs, 'tried', tried,
                 'paid', paid, 'not_paid', not_paid, 'waiting', waiting)), '{}'::jsonb) from grp),
    'orders', (select jsonb_build_object('total', count(*), 'approved', count(*) filter (where status = 'paid'),
                 'failed', count(*) filter (where status = 'failed'), 'cancelled', count(*) filter (where status = 'cancelled'),
                 'pending', count(*) filter (where status in ('pending', 'submitted', 'review')),
                 'rejected', count(*) filter (where status = 'rejected'),
                 'revoked', count(*) filter (where status = 'revoked')) from ord),
    'reasons', (select coalesce(jsonb_agg(jsonb_build_object('reason', reason, 'n', n) order by n desc), '[]'::jsonb)
                  from (select coalesce(nullif(btrim(admin_note), ''), case status when 'cancelled'
                                 then 'Cancelled (no payment within the time limit or closed by the user)'
                                 else 'No reason given' end) as reason, count(*) as n
                          from ord where status in ('failed', 'cancelled', 'rejected') group by 1 order by 2 desc limit 6) r))
  into v;
  return v;
end $$;

-- ---------------------------------------------------------------------------
-- B3 per-plan sales, buyers, user summary
-- ---------------------------------------------------------------------------
create or replace function public.admin_plan_sales(p_from timestamptz default null, p_to timestamptz default null)
returns table (plan_id uuid, plan_name text, price_inr int, active boolean, purchases int, buyers int, repeat_buyers int,
               revenue_paise bigint, pending int, failed int, last_purchase_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_owner();
  return query
  with sold as (
    select x.* from public.payment_orders x
     where x.status = 'paid' and not public.is_admin_user(x.user_id)
       and (p_from is null or x.paid_at >= p_from) and (p_to is null or x.paid_at < p_to)
  ), made as (
    select x.* from public.payment_orders x
     where (x.user_id is null or not public.is_admin_user(x.user_id))
       and (p_from is null or x.created_at >= p_from) and (p_to is null or x.created_at < p_to)
  ), per_user as (
    select s.plan_id, s.user_id, count(*) as n from sold s group by s.plan_id, s.user_id
  )
  select pl.id, pl.name, pl.price_inr, pl.active,
         (select count(*)::int from sold s where s.plan_id = pl.id),
         (select count(*)::int from per_user pu where pu.plan_id = pl.id),
         (select count(*)::int from per_user pu where pu.plan_id = pl.id and pu.n > 1),
         (select coalesce(sum(s.amount_paise), 0)::bigint from sold s where s.plan_id = pl.id),
         (select count(*)::int from made m where m.plan_id = pl.id and m.status in ('pending', 'submitted', 'review')),
         (select count(*)::int from made m where m.plan_id = pl.id and m.status in ('failed', 'cancelled', 'rejected')),
         (select max(s.paid_at) from sold s where s.plan_id = pl.id)
    from public.plans pl
   order by pl.position, pl.price_inr;
end $$;

-- Buyers: All (p_min_purchases 1) / Repeat 2+ / Loyal 3+, with their payment history
create or replace function public.admin_buyers(p_min_purchases int default 1, p_search text default null, p_limit int default 300)
returns table (user_id uuid, email text, display_name text, source text, purchases int, total_paise bigint,
               first_purchase_at timestamptz, last_purchase_at timestamptz, current_plan text, plan_ends_at timestamptz,
               history jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_owner();
  return query
  with b as (
    select o.user_id, count(*)::int as purchases, sum(o.amount_paise)::bigint as total,
           min(coalesce(o.paid_at, o.created_at)) as first_at, max(coalesce(o.paid_at, o.created_at)) as last_at,
           jsonb_agg(jsonb_build_object('reference', o.reference, 'plan', pl.name, 'amount_paise', o.amount_paise,
             'at', coalesce(o.paid_at, o.created_at), 'utr', coalesce(o.utr, o.txn_id))
             order by coalesce(o.paid_at, o.created_at)) as history
      from public.payment_orders o left join public.plans pl on pl.id = o.plan_id
     where o.status = 'paid' and o.user_id is not null and not public.is_admin_user(o.user_id)
     group by o.user_id
  )
  select b.user_id, u.email::text, p.display_name, public.source_of(b.user_id), b.purchases, b.total, b.first_at, b.last_at,
         s.plan_name, s.ends_at, b.history
    from b
    join auth.users u on u.id = b.user_id
    left join public.profiles p on p.id = b.user_id
    left join lateral (select pl.name as plan_name, sub.ends_at from public.subscriptions sub
                         left join public.plans pl on pl.id = sub.plan_id
                        where sub.user_id = b.user_id and sub.status = 'active' and sub.ends_at > now()
                        order by sub.ends_at desc limit 1) s on true
   where b.purchases >= greatest(coalesce(p_min_purchases, 1), 1)
     and (coalesce(p_search, '') = '' or u.email ilike '%' || p_search || '%' or p.display_name ilike '%' || p_search || '%')
   order by b.purchases desc, b.last_at desc
   limit least(greatest(coalesce(p_limit, 300), 1), 1000);
end $$;

create or replace function public.admin_user_stats(p_from timestamptz default null, p_to timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  perform private.require_owner();
  with users as (
    select p.id, p.is_guest, public.source_of(p.id) as source from public.profiles p
     where not public.is_admin_user(p.id)
       and (p_from is null or p.created_at >= p_from) and (p_to is null or p.created_at < p_to)
  ), sales as (
    select o.user_id, o.plan_id, o.amount_paise, o.paid_at from public.payment_orders o
     where o.status = 'paid' and not public.is_admin_user(o.user_id)
  ), paid as (
    select * from sales where (p_from is null or paid_at >= p_from) and (p_to is null or paid_at < p_to)
  ), first_paid as (
    select user_id, min(paid_at) as first_at from sales group by user_id
  ), active as (
    select distinct on (s.user_id) s.user_id, s.plan_id from public.subscriptions s
     where s.status = 'active' and s.starts_at <= now() and s.ends_at > now() and not public.is_admin_user(s.user_id)
     order by s.user_id, s.ends_at desc
  )
  select jsonb_build_object(
    'new_users', (select count(*) from users),
    'registered', (select count(*) from users where not is_guest),
    'guests', (select count(*) from users where is_guest),
    'from_ads', (select count(*) from users where source = 'ads'),
    'organic', (select count(*) from users where source = 'organic'),
    'purchases', (select count(*) from paid),
    'revenue_paise', (select coalesce(sum(amount_paise), 0) from paid),
    'paying_customers', (select count(distinct user_id) from paid),
    'new_customers', (select count(*) from first_paid f
                       where (p_from is null or f.first_at >= p_from) and (p_to is null or f.first_at < p_to)),
    'repeat_customers', (select count(*) from (select user_id from paid group by user_id having count(*) > 1) r),
    'active_subscribers', (select count(*) from active),
    'all_users', (select count(*) from public.profiles p where not public.is_admin_user(p.id)),
    'by_plan', (select coalesce(jsonb_agg(jsonb_build_object('plan', pl.name, 'price_inr', pl.price_inr,
                  'active_now', (select count(*) from active a where a.plan_id = pl.id),
                  'sold', (select count(*) from paid x where x.plan_id = pl.id),
                  'revenue_paise', (select coalesce(sum(x.amount_paise), 0) from paid x where x.plan_id = pl.id))
                  order by pl.position, pl.price_inr), '[]'::jsonb) from public.plans pl))
  into v;
  return v;
end $$;

-- ---------------------------------------------------------------------------
-- B4 users list: SkyKeep's old arguments still work; Flixvault's filters, sorts, date range and paging added.
-- Admin accounts are left out unless searched by their exact id.
-- ---------------------------------------------------------------------------
drop function if exists public.admin_users(text, text, text, boolean, int, int);
create or replace function public.admin_users(
  p_search text default null, p_source text default null, p_plan text default null, p_guest boolean default null,
  p_limit int default 100, p_offset int default 0,
  p_filter text default 'all', p_from timestamptz default null, p_to timestamptz default null, p_sort text default 'newest')
returns table (id uuid, email text, display_name text, is_guest boolean, source text, ads_access_status text,
  plan_name text, plan_ends_at timestamptz, used_bytes bigint, created_at timestamptz,
  campaign text, purchases int, spent_paise bigint, last_purchase_at timestamptz, total_count bigint, ads_content boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_owner();
  return query
  with base as (
    select p.id, u.email::text as email, p.display_name, p.is_guest, public.source_of(p.id) as source,
           p.ads_access_status, s.name as plan_name, s.ends_at as plan_ends_at, p.used_bytes, p.created_at,
           (select i.utm_campaign from public.installs i where i.user_id = p.id order by i.created_at limit 1) as campaign,
           coalesce(pay.n, 0)::int as purchases, coalesce(pay.spent, 0)::bigint as spent_paise, pay.last_at as last_purchase_at,
           exists (select 1 from public.subscriptions x where x.user_id = p.id) as ever_subscribed,
           private.fv_is_ads(p.id) as ads_content
      from public.profiles p join auth.users u on u.id = p.id
      left join lateral (select pl.name, su.ends_at from public.subscriptions su left join public.plans pl on pl.id = su.plan_id
         where su.user_id = p.id and su.status = 'active' and su.ends_at > now() order by su.ends_at desc limit 1) s on true
      left join lateral (select count(*) as n, sum(o.amount_paise) as spent, max(o.paid_at) as last_at
         from public.payment_orders o where o.user_id = p.id and o.status = 'paid') pay on true
     where (not public.is_admin_user(p.id) or p.id::text = p_search)
       and (coalesce(p_search, '') = '' or u.email ilike '%' || p_search || '%' or p.display_name ilike '%' || p_search || '%'
            or p.id::text = p_search)
       and (p_source is null or public.source_of(p.id) = p_source)
       and (p_guest is null or p.is_guest = p_guest)
       and (p_plan is null or (p_plan = 'active' and s.ends_at is not null) or (p_plan = 'none' and s.ends_at is null))
       and (p_from is null or p.created_at >= p_from) and (p_to is null or p.created_at < p_to)
  )
  select b.id, b.email, b.display_name, b.is_guest, b.source, b.ads_access_status, b.plan_name, b.plan_ends_at,
         b.used_bytes, b.created_at, b.campaign, b.purchases, b.spent_paise, b.last_purchase_at,
         count(*) over () as total_count, b.ads_content
    from base b
   where case coalesce(p_filter, 'all')
           when 'pending'    then b.ads_access_status = 'pending'
           when 'approved'   then b.ads_access_status = 'approved'
           when 'rejected'   then b.ads_access_status = 'rejected'
           when 'premium'    then b.plan_ends_at is not null
           when 'expired'    then b.plan_ends_at is null and b.ever_subscribed
           when 'paying'     then b.purchases > 0
           when 'repeat'     then b.purchases > 1
           when 'never_paid' then b.purchases = 0
           when 'registered' then not b.is_guest
           when 'guest'      then b.is_guest
           when 'ads'        then b.ads_content
           when 'organic'    then not b.ads_content
           else true end
   order by
     case when p_sort = 'oldest' then b.created_at end asc,
     case when p_sort = 'name' then lower(coalesce(b.display_name, b.email, '')) end asc,
     case when p_sort = 'spent' then b.spent_paise end desc,
     case when p_sort = 'purchases' then b.purchases end desc,
     case when p_sort = 'plan_end' then b.plan_ends_at end asc nulls last,
     case when p_sort = 'last_purchase' then b.last_purchase_at end desc nulls last,
     b.created_at desc
   limit least(greatest(coalesce(p_limit, 100), 1), 500) offset greatest(coalesce(p_offset, 0), 0);
end $$;

-- ---------------------------------------------------------------------------
-- B3 orders with filters (plan / user / sort / date), in pages, and their totals.
-- p_status: all | review (review, submitted) | verify_today (paid today IST, bank not verified yet) | pending |
--           expired | paid | failed | cancelled | rejected | revoked   (same keys as admin_orders)
-- Dates: paid_at for 'paid' / 'verify_today', otherwise created_at. p_sort: date_desc | date_asc | amount_desc | amount_asc | plan
-- ---------------------------------------------------------------------------
create or replace function private.order_match(o public.payment_orders, p_status text, p_plan uuid, p_user uuid,
  p_from timestamptz, p_to timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select (case coalesce(p_status, 'all')
            when 'all' then true
            when 'review' then o.status in ('review', 'submitted')
            when 'verify_today' then o.status = 'paid' and not o.bank_verified
                 and o.paid_at >= date_trunc('day', now() at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata'
            else o.status = p_status end)
     and (p_plan is null or o.plan_id = p_plan)
     and (p_user is null or o.user_id = p_user)
     and (p_from is null or (case when p_status in ('paid', 'verify_today') then o.paid_at else o.created_at end) >= p_from)
     and (p_to is null or (case when p_status in ('paid', 'verify_today') then o.paid_at else o.created_at end) < p_to)
$$;

-- rows: admin_orders' columns + plan_id, user_purchases (paid orders of that user), total_count (all matching rows)
create or replace function public.admin_payment_orders_page(
  p_status text default 'all', p_plan uuid default null, p_user uuid default null,
  p_from timestamptz default null, p_to timestamptz default null, p_sort text default 'date_desc',
  p_limit integer default 20, p_offset integer default 0)
returns table (id uuid, created_at timestamptz, user_id uuid, email text, plan_name text, amount_paise int,
  reference text, txn_id text, utr text, utr_source text, upi_id_used text, status text, raw_response text,
  bank_verified boolean, paid_at timestamptz, admin_note text, expires_at timestamptz,
  proof_screenshot_key text, proof_submitted_at timestamptz,
  plan_id uuid, user_purchases int, total_count bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_owner();
  return query
  select o.id, o.created_at, o.user_id, u.email::text, pl.name, o.amount_paise, o.reference, o.txn_id, o.utr, o.utr_source,
         o.upi_id_used, o.status, o.raw_response, o.bank_verified, o.paid_at, o.admin_note, o.expires_at,
         o.proof_screenshot_key, o.proof_submitted_at, o.plan_id,
         (select count(*)::int from public.payment_orders x where x.user_id = o.user_id and x.status = 'paid'),
         count(*) over ()
    from public.payment_orders o
    left join auth.users u on u.id = o.user_id
    left join public.plans pl on pl.id = o.plan_id
   where private.order_match(o, p_status, p_plan, p_user, p_from, p_to)
   order by
     case when p_sort = 'amount_desc' then o.amount_paise end desc nulls last,
     case when p_sort = 'amount_asc'  then o.amount_paise end asc nulls last,
     case when p_sort = 'plan'        then pl.position end asc nulls last,
     case when p_sort = 'plan'        then pl.name end asc nulls last,
     case when p_sort = 'date_asc'    then o.created_at end asc nulls last,
     o.created_at desc, o.id
   limit least(greatest(coalesce(p_limit, 20), 1), 500) offset greatest(coalesce(p_offset, 0), 0);
end $$;

-- {orders, successful (paid, admins' own test payments left out), received_paise, test_orders}
create or replace function public.admin_payment_orders_totals(
  p_status text default 'all', p_plan uuid default null, p_user uuid default null,
  p_from timestamptz default null, p_to timestamptz default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  perform private.require_owner();
  with m as (
    select o.status, o.amount_paise, coalesce(public.is_admin_user(o.user_id), false) as admin_test
      from public.payment_orders o where private.order_match(o, p_status, p_plan, p_user, p_from, p_to)
  )
  select jsonb_build_object(
    'orders', (select count(*) from m),
    'successful', (select count(*) from m where status = 'paid' and not admin_test),
    'received_paise', (select coalesce(sum(amount_paise), 0) from m where status = 'paid' and not admin_test),
    'test_orders', (select count(*) from m where status = 'paid' and admin_test))
  into v;
  return v;
end $$;

-- ---------------------------------------------------------------------------
-- B9 download page texts (readable by anyone like the rest of meta_settings; owner updates the row)
-- ---------------------------------------------------------------------------
alter table public.meta_settings
  add column if not exists page_title text check (page_title is null or length(page_title) <= 120),
  add column if not exists page_subtitle text check (page_subtitle is null or length(page_subtitle) <= 300),
  add column if not exists apk_url text check (apk_url is null or apk_url ~ '^https://');

-- ---------------------------------------------------------------------------
-- B8 mark paid with the amount received (must equal the order). admin_mark_paid(uuid, text) keeps working.
-- ---------------------------------------------------------------------------
create or replace function public.admin_mark_paid(p_order_id uuid, p_utr text, p_amount_rupees numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare o public.payment_orders;
begin
  perform private.require_owner();
  select * into o from public.payment_orders where id = p_order_id;
  if not found then raise exception 'order not found'; end if;
  if p_amount_rupees is null or round(p_amount_rupees * 100) is distinct from o.amount_paise::numeric then
    raise exception 'amount does not match the order (expected ₹%)', to_char(o.amount_paise / 100.0, 'FM999999990.00');
  end if;
  perform public.admin_mark_paid(p_order_id, btrim(coalesce(p_utr, '')));
end $$;

-- Flixvault's name: returns {"status":"paid","order_id":...}
create or replace function public.admin_mark_payment_paid(p_order_id uuid, p_utr text, p_amount_rupees numeric)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_mark_paid(p_order_id, p_utr, p_amount_rupees);
  return jsonb_build_object('status', 'paid', 'order_id', p_order_id);
end $$;

-- ---------------------------------------------------------------------------
-- B6 recommended plan ("Most popular", pre-selected in the app)
-- ---------------------------------------------------------------------------
alter table public.plans add column if not exists recommended boolean not null default false;
create unique index if not exists plans_one_recommended on public.plans (recommended) where recommended;

create or replace function public.admin_set_recommended_plan(p_plan_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner();
  if p_plan_id is not null and not exists (select 1 from public.plans where id = p_plan_id) then
    raise exception 'plan not found';
  end if;
  update public.plans set recommended = false where recommended and id is distinct from p_plan_id;
  if p_plan_id is not null then update public.plans set recommended = true where id = p_plan_id; end if;
end $$;

create or replace function public.plan_offers() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'free_plan_ids', coalesce((select jsonb_agg(p.id) from public.plans p
                       where p.active and public.plan_is_free_for_me(p.id)), '[]'::jsonb),
    'payments_available', public.payments_available(),
    'plans_visible', public.plans_visible_for_me(),
    'payee_name', case when public.payments_available() then (select payee_name from public.payment_settings limit 1) end,
    'recommended_plan_id', (select p.id from public.plans p where p.recommended and p.active limit 1))
$$;

-- ---------------------------------------------------------------------------
-- B7 requests: close with a note (done / rejected), search, kind, sort, date range
-- ---------------------------------------------------------------------------
alter table public.support_requests
  add column if not exists note text check (note is null or length(note) <= 1000),
  add column if not exists closed_at timestamptz,
  add column if not exists closed_by uuid;
alter table public.support_requests drop constraint if exists support_requests_status_check;
alter table public.support_requests add constraint support_requests_status_check
  check (status in ('open', 'closed', 'done', 'rejected'));
create index if not exists support_requests_created_idx on public.support_requests (created_at desc);

-- p_status: open | done | rejected | closed
create or replace function public.admin_close_support_request(p_id uuid, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner();
  if p_status not in ('open', 'done', 'rejected', 'closed') then raise exception 'invalid status'; end if;
  update public.support_requests
     set status = p_status, note = coalesce(nullif(left(btrim(coalesce(p_note, '')), 1000), ''), note),
         closed_at = case when p_status = 'open' then null else now() end,
         closed_by = case when p_status = 'open' then null else auth.uid() end
   where id = p_id;
  if not found then raise exception 'request not found'; end if;
end $$;

create or replace function public.admin_open_support_requests()
returns int language sql stable security definer set search_path = '' as $$
  select case when public.is_owner() then (select count(*)::int from public.support_requests where status = 'open') else 0 end
$$;

-- p_status: open | closed (anything not open) | all; p_kind: deletion | report | in_app | null;
-- p_search: email, reason, details or the reported id; p_sort: newest | oldest
create or replace function public.admin_support_requests(p_status text default 'open', p_kind text default null,
  p_search text default null, p_sort text default 'newest', p_from timestamptz default null, p_to timestamptz default null,
  p_limit int default 200, p_offset int default 0)
returns setof public.support_requests language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_owner();
  return query
  select r.* from public.support_requests r
   where (coalesce(p_status, 'open') = 'all' or (p_status = 'open' and r.status = 'open')
          or (p_status = 'closed' and r.status <> 'open') or r.status = p_status)
     and (p_kind is null or p_kind = '' or r.kind = p_kind)
     and (coalesce(btrim(p_search), '') = '' or r.email ilike '%' || btrim(p_search) || '%'
          or r.reason ilike '%' || btrim(p_search) || '%' or r.details ilike '%' || btrim(p_search) || '%'
          or r.target_id::text = btrim(p_search) or r.user_id::text = btrim(p_search))
     and (p_from is null or r.created_at >= p_from) and (p_to is null or r.created_at < p_to)
   order by case when p_sort = 'oldest' then r.created_at end asc, r.created_at desc
   limit least(greatest(coalesce(p_limit, 200), 1), 500) offset greatest(coalesce(p_offset, 0), 0);
end $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke execute on all functions in schema private from public, anon, authenticated;
revoke execute on function public.admin_analytics(timestamptz, timestamptz), public.attribution_report(timestamptz, timestamptz),
  public.admin_payment_funnel(timestamptz, timestamptz), public.admin_plan_sales(timestamptz, timestamptz),
  public.admin_buyers(int, text, int), public.admin_user_stats(timestamptz, timestamptz),
  public.admin_users(text, text, text, boolean, int, int, text, timestamptz, timestamptz, text),
  public.admin_payment_orders_page(text, uuid, uuid, timestamptz, timestamptz, text, integer, integer),
  public.admin_payment_orders_totals(text, uuid, uuid, timestamptz, timestamptz),
  public.admin_mark_paid(uuid, text, numeric), public.admin_mark_payment_paid(uuid, text, numeric),
  public.admin_set_recommended_plan(uuid), public.admin_close_support_request(uuid, text, text),
  public.admin_open_support_requests(),
  public.admin_support_requests(text, text, text, text, timestamptz, timestamptz, int, int) from public, anon;
grant execute on function public.admin_analytics(timestamptz, timestamptz), public.attribution_report(timestamptz, timestamptz),
  public.admin_payment_funnel(timestamptz, timestamptz), public.admin_plan_sales(timestamptz, timestamptz),
  public.admin_buyers(int, text, int), public.admin_user_stats(timestamptz, timestamptz),
  public.admin_users(text, text, text, boolean, int, int, text, timestamptz, timestamptz, text),
  public.admin_payment_orders_page(text, uuid, uuid, timestamptz, timestamptz, text, integer, integer),
  public.admin_payment_orders_totals(text, uuid, uuid, timestamptz, timestamptz),
  public.admin_mark_paid(uuid, text, numeric), public.admin_mark_payment_paid(uuid, text, numeric),
  public.admin_set_recommended_plan(uuid), public.admin_close_support_request(uuid, text, text),
  public.admin_open_support_requests(),
  public.admin_support_requests(text, text, text, text, timestamptz, timestamptz, int, int) to authenticated;
