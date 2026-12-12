-- Expired orders in the payment reports.
--
-- An order nobody paid in time becomes 'expired' (20261109000008). "Payment success" (admin_payment_funnel) and
-- "Plan summary" (admin_plan_sales) counted only 'cancelled' as "did not finish", so expired orders were in
-- "Started" but in none of the outcomes. Both now count expired together with cancelled:
--   admin_payment_funnel  orders.cancelled = cancelled + expired; the reasons list includes expired orders
--   admin_plan_sales      failed = failed + cancelled + rejected + expired
-- (The per-person groups already counted an expired order as "did not pay".)
do $mig$
declare v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'admin_payment_funnel' and p.prokind = 'f';
  if position($s$count(*) filter (where status = 'cancelled')$s$ in v_def) = 0
     or position($s$case status when 'cancelled'$s$ in v_def) = 0
     or position($s$from ord where status in ('failed', 'cancelled', 'rejected')$s$ in v_def) = 0 then
    raise exception 'admin_payment_funnel changed shape; update 20261125000020';
  end if;
  v_def := replace(v_def, $s$count(*) filter (where status = 'cancelled')$s$,
                          $s$count(*) filter (where status in ('cancelled', 'expired'))$s$);
  v_def := replace(v_def, $s$case status when 'cancelled'$s$, $s$case when status in ('cancelled', 'expired')$s$);
  v_def := replace(v_def, $s$from ord where status in ('failed', 'cancelled', 'rejected')$s$,
                          $s$from ord where status in ('failed', 'cancelled', 'rejected', 'expired')$s$);
  execute v_def;

  select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'admin_plan_sales' and p.prokind = 'f';
  if position($s$m.status in ('failed', 'cancelled', 'rejected')$s$ in v_def) = 0 then
    raise exception 'admin_plan_sales changed shape; update 20261125000020';
  end if;
  execute replace(v_def, $s$m.status in ('failed', 'cancelled', 'rejected')$s$,
                         $s$m.status in ('failed', 'cancelled', 'rejected', 'expired')$s$);
end $mig$;
