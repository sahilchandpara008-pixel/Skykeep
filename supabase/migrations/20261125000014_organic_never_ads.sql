-- An organic user never gets ads content, even after buying a plan or being approved
-- (Flixvault 20261119000003_strict_ads_access: "approval no longer gives ads content").
--
-- Before: has_ads_access() also let an ORGANIC user in when the owner approved a "full access" request and
-- they had a plan (or free mode was on). That way in is closed:
--   * ads access now needs an ads install (source 'ads'), never an approval or a plan alone;
--   * request_full_access() queues nothing any more; the owner can no longer approve (reject/reset still work);
--   * waiting requests are cleared.
-- A plan still gives Premium (full videos) inside the user's own audience. The Gujarat rule (20261125000013)
-- still comes first. Attribution and Meta events are unchanged.

create or replace function public.has_ads_access(uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.uid_ok(uid) and not private.gujarat_user(uid) and (
       public.is_admin(uid)
    or (public.source_of(uid) = 'ads' and (public.is_member(uid) or (not public.free_mode() and public.has_active_plan(uid)))))
$$;

-- nothing to request: ads content only comes from an ads install
create or replace function public.request_full_access() returns text
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid();
begin
  if not public.is_member(v_uid) then raise exception 'login required' using errcode = '42501'; end if;
  if public.has_ads_access(v_uid) then return 'approved'; end if;
  return 'none';
end $$;

-- the owner can still reject / reset, but can no longer approve
create or replace function public.admin_set_access(p_user_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner();
  if p_status not in ('none','pending','approved','rejected') then raise exception 'bad status'; end if;
  if p_status in ('approved', 'pending') then
    raise exception 'Ads content is only for people who installed from your Meta ads. It cannot be approved by hand.';
  end if;
  update public.profiles set ads_access_status = p_status where id = p_user_id;
end $$;

-- a payment no longer puts an organic buyer on a waiting list (there is nothing to approve)
create or replace function private.flag_organic_pending(uid uuid) returns void
language sql security definer set search_path = '' as $$
  select null::void
$$;

-- old requests and approvals no longer mean anything
update public.profiles set ads_access_status = 'none' where ads_access_status in ('pending', 'approved');
