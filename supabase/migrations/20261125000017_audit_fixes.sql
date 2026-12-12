-- Audit fixes (server side).
--
-- 1. An install can be used by more than one account (guest -> log in to an existing account, log out -> new
--    guest). Before, only the first account owned the install row, so the next one lost its ads status, and a
--    guest's paid plan stayed on the abandoned guest account. Now:
--      * private.install_users links every account that proves the install secret to that install;
--      * ads / Gujarat / Maharashtra rules read installs through that link;
--      * when a logged-in account proves the secret, plans and orders of the install's GUEST accounts move to it.
-- 2. Gujarat sticks: once a request from a Gujarat IP is seen for a user (record_install runs at every app
--    start), the user is Gujarat for good - also inside the feed function and push, which do not see the phone's IP.
-- 3. record_install retry ("A16") can only upgrade to ads from a Google Play referrer, within 48 hours of the
--    install. The ads APK always reports itself on the first call, so it never needs the retry.
-- 4. A manual push that opens an ads-only (or organic-only) video or channel only goes to people who may see it.
-- 5. Admin test payments are never reported to Meta.

create table if not exists private.install_users (
  install_id text not null,
  user_id    uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (install_id, user_id)
);
create index if not exists install_users_user_idx on private.install_users (user_id);
alter table private.install_users enable row level security;
revoke all on private.install_users from public, anon, authenticated;
insert into private.install_users (install_id, user_id, created_at)
  select i.install_id, i.user_id, i.created_at from public.installs i
   where i.user_id is not null and exists (select 1 from auth.users u where u.id = i.user_id)
  on conflict do nothing;

-- the install's first account is always linked (also for rows written outside record_install)
create or replace function private.installs_link_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.user_id is not null then
    insert into private.install_users (install_id, user_id) values (new.install_id, new.user_id) on conflict do nothing;
  end if;
  return null;
end $$;
drop trigger if exists installs_link_user on public.installs;
create trigger installs_link_user after insert or update of user_id on public.installs
  for each row execute function private.installs_link_user();

create table if not exists private.gujarat_seen (
  user_id uuid primary key references auth.users (id) on delete cascade,
  seen_at timestamptz not null default now()
);
alter table private.gujarat_seen enable row level security;
revoke all on private.gujarat_seen from public, anon, authenticated;

-- remember a Gujarat request for the signed-in user
create or replace function private.note_geo() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and private.ip_state(private.req_client_ip()) = 'GJ' then
    insert into private.gujarat_seen (user_id) values (auth.uid()) on conflict do nothing;
  end if;
exception when others then
  null;   -- never break the caller
end $$;

create or replace function private.gujarat_user(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_uid is not null and (
       exists (select 1 from private.gujarat_seen g where g.user_id = p_uid)
    or exists (select 1 from private.install_users l join public.installs i on i.install_id = l.install_id
                where l.user_id = p_uid
                  and (i.geo_state = 'GJ' or coalesce(private.ip_state(i.client_ip) = 'GJ', false)))
    or coalesce(p_uid = auth.uid() and private.ip_state(private.req_client_ip()) = 'GJ', false)), false)
$$;

-- Maharashtra / Gujarat flag of the user's first install
create or replace function private.geo_blocked(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select i.geo_blocked from private.install_users l join public.installs i on i.install_id = l.install_id
                    where l.user_id = p_uid order by i.created_at limit 1), false)
$$;

create or replace function private.ads_verified(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_uid is not null
     and not private.gujarat_user(p_uid)
     and public.source_of(p_uid) = 'ads'
     and not private.geo_blocked(p_uid)
     and exists (select 1 from private.install_users l join public.installs i on i.install_id = l.install_id
                  where l.user_id = p_uid and i.source = 'ads'
                    and private.is_strict_ads_referrer(i.referrer_status, i.raw_referrer)), false)
$$;

-- a logged-in account takes over what this install's guest accounts bought
create or replace function private.adopt_guest_purchases(p_install_id text, p_uid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare g uuid;
begin
  if p_uid is null or coalesce((select u.is_anonymous from auth.users u where u.id = p_uid), true) then return; end if;
  for g in
    select l.user_id from private.install_users l join auth.users u on u.id = l.user_id
     where l.install_id = p_install_id and l.user_id <> p_uid and u.is_anonymous
  loop
    update public.subscriptions set user_id = p_uid where user_id = g;
    update public.payment_orders set user_id = p_uid where user_id = g;
  end loop;
end $$;

create or replace function public.record_install(
  p_install_id text, p_referrer_status text, p_raw_referrer text, p_install_secret text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_src text;
  v_hash text := encode(sha256(convert_to(coalesce(p_install_secret,''), 'UTF8')), 'hex');
  v_existing public.installs;
  v_utm text := lower(coalesce(private.referrer_param(p_raw_referrer, 'utm_source'), ''));
  v_geo text;
  v_owner uuid;
begin
  if v_uid is null then raise exception 'not signed in'; end if;
  if length(coalesce(p_install_secret,'')) < 16 then raise exception 'bad install secret'; end if;
  perform private.note_geo();
  select * into v_existing from public.installs where install_id = p_install_id for update;
  if found then
    if v_existing.secret_hash <> v_hash then raise exception 'install secret mismatch'; end if;
    v_src := v_existing.source;
    v_owner := coalesce(v_existing.user_id, v_uid);
    if v_existing.user_id is null then
      update public.installs set user_id = v_uid, updated_at = now() where install_id = p_install_id;
    end if;
    -- A16: the first Play referrer read failed, this one worked (same install, same account, first 48 hours)
    if coalesce(v_existing.referrer_status, '') not in ('play_ok', 'apk_define', 'apk', 'ok')
       and p_referrer_status in ('play_ok', 'ok') and coalesce(p_raw_referrer, '') <> ''
       and v_owner = v_uid and v_existing.created_at > now() - interval '48 hours' then
      v_src := case when private.is_strict_ads_referrer(p_referrer_status, p_raw_referrer) then 'ads' else 'organic' end;
      update public.installs
         set referrer_status = p_referrer_status, raw_referrer = left(p_raw_referrer, 2000), source = v_src,
             utm_source = nullif(v_utm, ''), utm_campaign = private.referrer_param(p_raw_referrer, 'utm_campaign'),
             referrer_retried_at = now(), updated_at = now()
       where install_id = p_install_id;
      if v_src = 'ads' and v_existing.source = 'organic'
         and not exists (select 1 from public.installs i where i.user_id = v_uid and i.created_at < v_existing.created_at) then
        update private.user_sources set source = 'ads' where user_id = v_uid and source = 'organic';
        perform private.meta_enqueue('MobileAppInstall', v_uid, 'install_' || p_install_id, p_ads => true);
      end if;
    end if;
  else
    v_geo := private.request_geo_state();
    v_src := case when private.is_strict_ads_referrer(p_referrer_status, p_raw_referrer) then 'ads' else 'organic' end;
    insert into public.installs (install_id, user_id, referrer_status, raw_referrer, secret_hash, source, utm_source,
                                 utm_campaign, geo_state, geo_blocked)
    values (p_install_id, v_uid, p_referrer_status, left(p_raw_referrer, 2000), v_hash, v_src,
            nullif(v_utm,''), private.referrer_param(p_raw_referrer, 'utm_campaign'), v_geo, v_geo is not null);
  end if;
  -- this account uses this install (the secret was proven above)
  insert into private.install_users (install_id, user_id) values (p_install_id, v_uid) on conflict do nothing;
  insert into private.user_sources (user_id, source) values (v_uid, v_src) on conflict (user_id) do nothing;
  perform private.adopt_guest_purchases(p_install_id, v_uid);
  return public.source_of(v_uid);
end $$;

-- manual pushes: a message that opens a video / channel follows that content's audience
create or replace function private.push_content_audience() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_aud text; v_id uuid;
begin
  if new.content_audience is not null or new.type not in ('post', 'channel') or new.target is null then return new; end if;
  begin
    v_id := new.target::uuid;
  exception when others then
    return new;
  end;
  if new.type = 'post' then
    select case when p.audience <> 'all' then p.audience else c.audience end into v_aud
      from public.flixvault_posts p left join public.flixvault_channels c on c.id = p.channel_id where p.id = v_id;
  else
    select c.audience into v_aud from public.flixvault_channels c where c.id = v_id;
  end if;
  if v_aud in ('ads', 'organic') then new.content_audience := v_aud; end if;
  return new;
end $$;
drop trigger if exists push_messages_content_audience on public.push_messages;
create trigger push_messages_content_audience before insert on public.push_messages
  for each row execute function private.push_content_audience();

-- Meta: never report an admin's own (test) activity
do $mig$
declare v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'meta_enqueue' and p.prokind = 'f';
  if position('if p_user is null then return false; end if;' in v_def) = 0 then
    raise exception 'meta_enqueue changed shape; update 20261125000017';
  end if;
  execute replace(v_def, 'if p_user is null then return false; end if;',
                         'if p_user is null or public.is_admin(p_user) then return false; end if;');
end $mig$;

revoke execute on all functions in schema private from public, anon, authenticated;
revoke execute on function public.record_install(text,text,text,text) from public, anon;
grant execute on function public.record_install(text,text,text,text) to authenticated;
