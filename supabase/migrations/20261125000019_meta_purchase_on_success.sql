-- Meta Purchase as soon as an order is paid (owner's choice, like Flixvault's meta_on_payment): the UPI app's
-- SUCCESS, the owner's approval or a bank match all count. Before, the event waited for "Bank verified".
-- A revoked / rejected order still withdraws a Purchase that has not been sent yet. Admin test payments are
-- never reported (20261125000017). The event time is when the order was paid.

create or replace function private.enqueue_purchase() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    perform private.meta_enqueue('Purchase', new.user_id, 'order_' || new.id, new.id, new.amount_paise / 100.0,
                                 p_time => coalesce(new.paid_at, now()));
  end if;
  if new.status in ('revoked', 'rejected', 'failed', 'cancelled') and old.status is distinct from new.status then
    update public.meta_events set status = 'suppressed', last_error = 'order is no longer a paid purchase'
     where order_id = new.id and event_name = 'Purchase' and status in ('queued', 'processing', 'failed');
  end if;
  return null;
end $$;

-- paid orders of the last 7 days that were still waiting for the tick (Meta accepts events up to 7 days old)
do $$
declare o public.payment_orders;
begin
  for o in select * from public.payment_orders p
            where p.status = 'paid' and p.paid_at > now() - interval '6 days'
              and not exists (select 1 from public.meta_events e where e.order_id = p.id and e.event_name = 'Purchase')
  loop
    perform private.meta_enqueue('Purchase', o.user_id, 'order_' || o.id, o.id, o.amount_paise / 100.0, p_time => o.paid_at);
  end loop;
end $$;
