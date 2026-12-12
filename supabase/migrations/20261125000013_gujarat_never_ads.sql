-- Hard-coded rule, checked FIRST: a user from Gujarat never gets ads-audience content, in any case.
--
-- Flixvault (20261118000001_geo_block_ads + 20261119000003_strict_ads_access) flags a user's first install
-- from Gujarat / Maharashtra and puts the geo check first in ads_verified(). SkyKeep had the same flag
-- (20261125000007, first install only). For Gujarat this is now stricter: a user is treated as Gujarat when
--   * ANY of their installs was flagged GJ when it was recorded, or
--   * ANY of their installs' stored IP address is in a Gujarat range (also installs from before the flag existed), or
--   * the request being served right now comes from a Gujarat IP.
-- No ads source, ads APK, Meta referrer, approval or plan can override it. Such users see organic content.
-- Maharashtra keeps the existing first-install rule. Attribution (source in reports, Meta events) is unchanged.
-- The rule applies to admins in the app too. The admin panel still lists all content (its table policies let
-- admins read everything), so the owner can manage ads content from there.

-- state (GJ / MH) of one IP address, or null
create or replace function private.ip_state(p_ip text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare v_ip inet; v_state text;
begin
  begin
    v_ip := nullif(trim(p_ip), '')::inet;
  exception when others then
    return null;
  end;
  if v_ip is null then return null; end if;
  select g.state into v_state
    from (select * from private.geo_blocked_ranges r where r.start_ip <= v_ip order by r.start_ip desc limit 1) g
   where g.end_ip >= v_ip and family(g.start_ip) = family(v_ip);
  return v_state;
end $$;

-- is this user from Gujarat (any install, any stored IP, or the current request)?
create or replace function private.gujarat_user(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_uid is not null and (
       exists (select 1 from public.installs i
                where i.user_id = p_uid
                  and (i.geo_state = 'GJ' or coalesce(private.ip_state(i.client_ip) = 'GJ', false)))
    or coalesce(p_uid = auth.uid() and private.ip_state(private.req_client_ip()) = 'GJ', false)), false)
$$;

-- Flixvault ads audience: the Gujarat rule comes first; then admins; then the existing rules.
create or replace function private.fv_is_ads(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_uid is not null and not private.gujarat_user(p_uid) and (public.is_admin(p_uid)
    or (not private.geo_blocked(p_uid) and (public.source_of(p_uid) = 'ads' or public.has_ads_access(p_uid))))
$$;

-- ads access (native ads channels, ads pushes, the app's flag): the Gujarat rule comes first
create or replace function public.has_ads_access(uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.uid_ok(uid) and not private.gujarat_user(uid) and (
       (public.is_admin(uid) or (public.is_member(uid) and (
         public.source_of(uid) = 'ads'
      or (coalesce((select p.ads_access_status from public.profiles p where p.id = uid),'none') = 'approved'
          and (public.free_mode() or public.has_active_plan(uid)))))
    or (not public.free_mode() and public.has_active_plan(uid) and public.source_of(uid) = 'ads')))
$$;

-- native channels: a Gujarat user (even one who came from an ad) gets the organic audience instead of ads
create or replace function public.can_see_audience(aud text, uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = '' as $$
  select aud = 'all'
      or (aud = 'ads' and not private.gujarat_user(uid) and (public.is_admin(uid) or public.has_ads_access(uid)))
      or (aud <> 'ads' and public.is_admin(uid))
      or (aud = 'organic' and uid is not null and (public.source_of(uid) = 'organic' or private.gujarat_user(uid)))
$$;

-- the app treats a Gujarat user as organic everywhere (Flixvault's my_status reports 'organic' too)
do $mig$
declare v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'my_status' and p.prokind = 'f';
  if position($s$'source', public.source_of(v_uid),$s$ in v_def) = 0 then
    raise exception 'my_status changed shape; update 20261125000013';
  end if;
  v_def := replace(v_def, $s$'source', public.source_of(v_uid),$s$,
    $s$'source', case when private.gujarat_user(v_uid) then 'organic' else public.source_of(v_uid) end,$s$);
  execute v_def;
end $mig$;

revoke execute on function private.ip_state(text), private.gujarat_user(uuid) from public, anon, authenticated;
