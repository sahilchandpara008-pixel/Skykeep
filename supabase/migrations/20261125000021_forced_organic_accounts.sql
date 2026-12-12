-- Hard rule: the accounts listed here (by e-mail) only ever get organic content - never ads content, in any case
-- (ads install, ads APK, plan, admin role: nothing overrides it). First entry: the Google Play review account.
--
-- Every ads rule (ads_verified, has_ads_access, fv_is_ads, can_see_audience, my_status, push audiences) already
-- asks private.gujarat_user() first, so the list is checked there, before anything else.

create table if not exists private.forced_organic_emails (
  email text primary key check (email = lower(email)),
  note  text,
  created_at timestamptz not null default now()
);
alter table private.forced_organic_emails enable row level security;
revoke all on private.forced_organic_emails from public, anon, authenticated;
insert into private.forced_organic_emails (email, note) values
  ('playreview@skykeep.vercel.app', 'Google Play review account: organic content only')
  on conflict do nothing;

create or replace function private.forced_organic(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(exists (select 1 from auth.users u join private.forced_organic_emails f on f.email = lower(u.email)
                           where u.id = p_uid), false)
$$;

-- "never ads" check used first by every ads rule: listed accounts, then Gujarat
create or replace function private.gujarat_user(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_uid is not null and (
       private.forced_organic(p_uid)
    or exists (select 1 from private.gujarat_seen g where g.user_id = p_uid)
    or exists (select 1 from private.install_users l join public.installs i on i.install_id = l.install_id
                where l.user_id = p_uid
                  and (i.geo_state = 'GJ' or coalesce(private.ip_state(i.client_ip) = 'GJ', false)))
    or coalesce(p_uid = auth.uid() and private.ip_state(private.req_client_ip()) = 'GJ', false)), false)
$$;

revoke execute on function private.forced_organic(uuid), private.gujarat_user(uuid) from public, anon, authenticated;
