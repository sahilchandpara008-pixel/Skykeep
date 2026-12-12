-- Ads content like Flixvault's ads_verified() (20261119000003 / 20261206000003): re-checked every time access is
-- asked for, not trusted from the stored source alone.
--
-- A user gets ads content only when ALL hold (Gujarat checked first):
--   * not a Gujarat user (20261125000013);
--   * their source is 'ads';
--   * one of their ads installs passes the strict check: the ads APK, or a Play referrer that Meta wrote for THIS
--     app ("app":<Meta app id> and "source":). A bare utm_source=apps.facebook.com / apps.instagram.com link can be
--     hand-made and shared, so it no longer counts (Flixvault rule);
--   * their first install is not flagged Gujarat / Maharashtra (geo_blocked), now applied everywhere, not only to
--     Flixvault videos.
-- Admins outside Gujarat still see everything. Attribution (user_sources, reports, Meta events) is unchanged.
-- Also: the manual "organic" push audience now means "not getting ads content", so Gujarat / Maharashtra users
-- who came from an ad are no longer left out of both audiences; and a UPI success without txnRef is accepted
-- (only a different txnRef is refused), like Flixvault's report_payment_result.

create or replace function private.is_strict_ads_referrer(p_status text, p_raw text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare r text; app text;
begin
  if p_status in ('apk_define', 'apk') then
    return private.is_meta_referrer(p_raw);                 -- the ads APK's built-in referrer
  end if;
  if coalesce(p_status, '') not in ('play_ok', 'ok') or coalesce(p_raw, '') = '' then return false; end if;
  select m.app_id into app from public.meta_settings m limit 1;
  if coalesce(app, '') !~ '^[0-9]+$' then return false; end if;   -- no Meta app id saved: nothing can be verified
  r := private.url_decode_lite(private.url_decode_lite(p_raw));
  return r ~ ('"app":\s*"?' || app || '(\D|$)') and r ~ '"source":';
end $$;

-- the one rule for ads content (Flixvault: ads_verified)
create or replace function private.ads_verified(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_uid is not null
     and not private.gujarat_user(p_uid)
     and public.source_of(p_uid) = 'ads'
     and not private.geo_blocked(p_uid)
     and exists (select 1 from public.installs i
                  where i.user_id = p_uid and i.source = 'ads'
                    and private.is_strict_ads_referrer(i.referrer_status, i.raw_referrer)), false)
$$;

create or replace function public.has_ads_access(uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(private.uid_ok(uid) and not private.gujarat_user(uid)
     and (public.is_admin(uid) or private.ads_verified(uid)), false)
$$;

create or replace function private.fv_is_ads(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p_uid is not null and not private.gujarat_user(p_uid)
     and (public.is_admin(p_uid) or private.ads_verified(p_uid)), false)
$$;

-- native channels: everyone who is not getting ads content sees the organic audience (Flixvault can_see)
create or replace function public.can_see_audience(aud text, uid uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = '' as $$
  select aud = 'all'
      or (aud = 'ads' and public.has_ads_access(uid))
      or (aud = 'organic' and uid is not null and (public.is_admin(uid) or not private.ads_verified(uid)))
$$;

-- the app is told 'ads' only when the user really gets ads content
do $mig$
declare v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'my_status' and p.prokind = 'f';
  if position($s$'source', case when private.gujarat_user(v_uid) then 'organic' else public.source_of(v_uid) end,$s$ in v_def) = 0 then
    raise exception 'my_status changed shape; update 20261125000015';
  end if;
  v_def := replace(v_def, $s$'source', case when private.gujarat_user(v_uid) then 'organic' else public.source_of(v_uid) end,$s$,
    $s$'source', case when private.ads_verified(v_uid) then 'ads' else 'organic' end,$s$);
  execute v_def;
end $mig$;

-- push: the manual "organic" audience = everyone not getting ads content
do $mig$
declare v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'private' and p.proname = 'push_recipients' and p.prokind = 'f';
  if v_def !~ $s$when 'organic'\s+then public\.source_of\(t\.user_id\) = 'organic'$s$ then
    raise exception 'push_recipients changed shape; update 20261125000015';
  end if;
  execute regexp_replace(v_def, $s$when 'organic'\s+then public\.source_of\(t\.user_id\) = 'organic'$s$,
                         $s$when 'organic' then (public.is_admin(t.user_id) or not private.ads_verified(t.user_id))$s$);
end $mig$;

-- UPI success without txnRef: accepted (only a different reference is refused)
do $mig$
declare v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'report_result' and p.prokind = 'f';
  if position('v_ref is not distinct from o.reference' in v_def) = 0 then
    raise exception 'report_result changed shape; update 20261125000015';
  end if;
  execute replace(v_def, 'v_ref is not distinct from o.reference', '(v_ref is null or v_ref = o.reference)');
end $mig$;

revoke execute on function private.ads_verified(uuid), private.is_strict_ads_referrer(text, text) from public, anon, authenticated;
