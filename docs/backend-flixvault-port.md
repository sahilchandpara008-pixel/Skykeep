# Backend ported from Flixvault — RPC contract

Migrations `20261125000007` … `20261125000010`, test `supabase/tests/017_flixvault_port.sql`.
Flixvault's RPC names, arguments and JSON keys, mapped onto SkyKeep's schema. All `admin_*` money / user RPCs are
owner-only unless noted; days are India days; `p_from` = IST day start, `p_to` = exclusive end, `null` = all time.

## Differences from Flixvault (read this first)
| Flixvault | SkyKeep |
|---|---|
| order status `approved`, time `verified_at` | `paid`, time `paid_at` (rows return SkyKeep's raw `status`) |
| open orders `initiated` / `pending` | `pending` / `submitted` / `review` (`expired` also exists) |
| install id `uuid` | install id `text` (`record_notif_status`, `register_push_token`, `push_opened`) |
| push status `scheduled` | `queued` (then `sending` / `sent` / `cancelled`) |
| push action `home` | stored as type `none`; overview messages also give `action_type` (`home`…) |
| push `channel_members` | followers of Flixvault channels (`flixvault_follows`) + members of SkyKeep channels |
| push `nonbuyer` daily messages | SkyKeep's `daily` automation (same settings via `admin_push_schedule_get` / `admin_push_nonbuyer_save`) |
| only phones with notif `allowed` | phones that did not answer `denied` (apps that never reported are still reached) |
| report → `support_requests` | Flixvault post/channel → `flixvault_reports`; SkyKeep post/channel → `support_requests` (kind `report`) |

## App
- `record_notif_status(p_install_id text, p_status 'allowed'|'denied') → void`
- `record_install(p_install_id, p_referrer_status, p_raw_referrer, p_install_secret) → 'ads'|'organic'` — call again on a
  later launch when the first Play referrer read failed (`not_available`): a successful read of the same install upgrades it.
- `geo_blocked() → boolean`
- `report_content_in_app(p_post_id uuid, p_channel_id uuid, p_reason text, p_details text default null) → uuid`
  (reported id). Direct `insert into flixvault_reports (post_id | channel_id, reason, details)` also works.
- `register_push_token(p_install_id text, p_token text)`; old `register_push_token(p_token)` kept.
- `push_opened(p_message_id uuid, p_install_id text)` (once per phone); old `push_opened(p_mid)` kept.
- `plan_offers()` adds `recommended_plan_id`; table `plans.recommended`.
- Flixvault channels: `members_count` in `fv_channels` / `fv_channel` is the shown count (Flixvault count + admin offset).
- flixvault-feed `play` logs SkyKeep plays (`fv_record_play(p_item_id, p_kind 'video'|'preview')`, 10-minute dedupe);
  `fv_explore` tab `most_watched` orders by SkyKeep plays, then Flixvault views.

## Admin — dashboard
- `admin_analytics(p_from, p_to) → {installs, installs_ads, installs_organic, installs_ads_content, installs_ads_geo, users,
  registered, guests, new_subscribers, purchases, active_subscribers, revenue_paise (owner only, else null),
  channels_requested, channels_approved, channels_rejected, channels_pending, posts_published, video_views, preview_views,
  daily:[{day, installs_ads, installs_organic, users, purchases, revenue_paise}]}` — any admin. Daily series = the range,
  or the last 30 days for all time (max 120).
- `attribution_report(p_from?, p_to?) → rows {source, campaign, installs, registrations, buyers, subscriptions, revenue_inr}`
- `admin_payment_funnel(p_from, p_to) → {groups:{all|ads|organic:{installs,tried,paid,not_paid,waiting}},
  orders:{total,approved,failed,cancelled,pending,rejected,revoked}, reasons:[{reason,n}]}`
- `admin_notif_stats(p_from, p_to) → {all|ads|organic:{installs,allowed,denied,unknown}}`
- `admin_most_watched(p_from, p_to, p_limit 20) → [{post_id,title,channel_id,channel,plays,video_plays,preview_plays,viewers}]` (any admin)

## Admin — payments / plans
- `admin_payment_orders_page(p_status, p_plan uuid, p_user uuid, p_from, p_to, p_sort, p_limit 20, p_offset 0)`;
  p_status `all|review|verify_today|pending|expired|paid|failed|cancelled|rejected|revoked`
  (date = `paid_at` for paid / verify_today, else `created_at`); p_sort `date_desc|date_asc|amount_desc|amount_asc|plan`.
  Rows = `admin_orders` columns + `plan_id, user_purchases, total_count`.
- `admin_payment_orders_totals(p_status, p_plan, p_user, p_from, p_to) → {orders, successful, received_paise, test_orders}`
- `admin_plan_sales(p_from, p_to) → rows {plan_id, plan_name, price_inr, active, purchases, buyers, repeat_buyers,
  revenue_paise, pending, failed, last_purchase_at}`
- `admin_buyers(p_min_purchases 1, p_search, p_limit 300) → rows {user_id, email, display_name, source, purchases,
  total_paise, first_purchase_at, last_purchase_at, current_plan, plan_ends_at, history:[{reference,plan,amount_paise,at,utr}]}`
- `admin_mark_paid(p_order_id, p_utr, p_amount_rupees numeric)` — amount must equal the order, else
  `amount does not match the order (expected ₹199.00)`; 2-arg `admin_mark_paid(p_order_id, p_utr)` kept.
  Flixvault name: `admin_mark_payment_paid(same) → {"status":"paid","order_id":…}`.
- `admin_set_recommended_plan(p_plan_id uuid | null)`
- Admin test payments (orders of admin accounts) are left out of every money number.

## Admin — users / requests / download page / Flixvault
- `admin_users(p_filter, p_search, p_limit, p_offset, p_from, p_to, p_sort)` (named args) and the old
  `admin_users(p_search, p_source, p_plan, p_guest, p_limit, p_offset)` — one function, all optional.
  p_filter `all|registered|guest|ads|organic|premium|expired|paying|repeat|never_paid|pending|approved|rejected`;
  p_sort `newest|oldest|name|spent|purchases|last_purchase|plan_end`. Rows: `id, email, display_name, is_guest, source,
  ads_access_status, plan_name, plan_ends_at, used_bytes, created_at, campaign, purchases, spent_paise, last_purchase_at,
  total_count, ads_content`. Admins are listed only when searched by exact id. Limit max 500.
- `admin_user_stats(p_from, p_to) → {new_users, registered, guests, from_ads, organic, purchases, revenue_paise,
  paying_customers, new_customers, repeat_customers, active_subscribers, all_users, by_plan:[{plan,price_inr,active_now,sold,revenue_paise}]}`
- `admin_close_support_request(p_id, p_status 'closed'|'done'|'rejected'|'open', p_note)`; columns `note, closed_at, closed_by`.
  `admin_open_support_requests() → int`. `admin_support_requests(p_status 'open'|'closed'|'all', p_kind, p_search,
  p_sort 'newest'|'oldest', p_from, p_to, p_limit, p_offset)` → support_requests rows (or query the table directly).
- `meta_settings.page_title, page_subtitle, apk_url` (readable by anyone, owner updates the row); APK in bucket `downloads`.
- `admin_flixvault_set_followers(p_channel_id, p_shown) → int` (any admin; Flixvault name `admin_set_followers` too):
  stores `flixvault_channels.followers_offset = shown − members_count`; the sync never writes it.
- `flixvault_reports`: `post_id` nullable, `channel_id`, `details`; `admin_flixvault_channel_stats().reports` counts both.

## Admin — push
- `admin_push_create(p_title, p_body, p_image, p_type, p_target, p_url, p_audience, p_scheduled_at?, p_channel_ids uuid[]?)`
  (SkyKeep names; old 7/8-arg calls work). Flixvault names also accepted:
  `admin_push_create(p_title, p_body, p_image_url, p_action_type, p_action_id, p_action_url, p_audience, p_channel_ids, p_scheduled_at)` (all 9 required).
  Audiences: `all, ads, organic, premium, free, not_premium, members, channels, guests, logged_in, never_bought, test`
  (test = the owner's own phones, sent at once). Type `channel` → target = `flixvault_channels.id`.
- `admin_push_kick()` — fan out and wake the sender now. `admin_push_reach(p_audience, p_channel_ids) → int`.
- `admin_push_overview(p_limit 50)` — SkyKeep keys (`settings, phones, users, autos[] incl. title3/body3/delay3, daily_msgs,
  messages`) + Flixvault keys (`reachable, tokens, my_phones, sent_7d, sent_today_all, configured, last_error`).
  messages[]: `id,title,body,type,action_type,target,url,image_url,audience,channel_ids,status,scheduled_at,sent_at,auto,
  kind,created_at,recipients,sent,failed,opened,paid,revenue` (paid = users who paid within 24 h, revenue in ₹).
- `admin_push_auto_get() → {kinds:{<kind>:{enabled,title,body,nv_mode,interval_hours,title2,body2,title3,body3,delay1,delay2,delay3,video_post_id}},
  channels:[{id,name,members,mode}], sent_7d:{kind:n}}` — kinds: welcome, daily, come_back, payment_reminder, payment_failed,
  payment_approved, plan_ending, plan_ended, new_videos (enabled = push_settings.auto_enabled).
- `admin_push_auto_save3(p_kind, p_enabled, p_title, p_body, p_title2?, p_body2?, p_title3?, p_body3?, p_delay1?, p_delay2?,
  p_delay3?, p_video_post_id?, p_nv_mode?, p_interval_hours?)`. Delays: welcome/payment_reminder hours, come_back/plan_ended days.
- `admin_push_auto_report(p_days 7) → [{kind, sent, opened, paid, revenue}]` (2nd/3rd steps as `come_back_2`, `come_back_3`,
  `payment_reminder_2`, `plan_ended_2`).
- `admin_push_channel_mode(p_channel_id, p_mode 'default'|'all'|'members'|'off')` (new-video messages per Flixvault channel,
  at most once per `interval_hours`).
- `admin_push_schedule_get() → {quiet_on, quiet_from, quiet_to, nb_hours, nb_audience, nb_enabled, nb_days, nb_msgs, nb_reach, nb_sent_7d}`;
  `admin_push_quiet_save(p_on, p_from, p_to)`; `admin_push_nonbuyer_save(p_enabled, p_audience 'all'|'ads', p_days, p_hours int[], p_msgs jsonb)`.
- Push images: upload to bucket `downloads` under `push/` (existing owner write policy); use the public URL.
