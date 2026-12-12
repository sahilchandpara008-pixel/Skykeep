-- Dashboard chart: the range end is exclusive (the start of the next Indian day), so the list of days must stop
-- the day before it. Before, picking "Today" also drew an empty bar for tomorrow.
do $mig$
declare v_def text;
begin
  select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'admin_analytics' and p.prokind = 'f';
  if position($s$(v_to at time zone 'Asia/Kolkata')::date, interval '1 day'$s$ in v_def) = 0 then
    raise exception 'admin_analytics changed shape; update 20261125000016';
  end if;
  execute replace(v_def, $s$(v_to at time zone 'Asia/Kolkata')::date, interval '1 day'$s$,
                         $s$((v_to - interval '1 microsecond') at time zone 'Asia/Kolkata')::date, interval '1 day'$s$);
end $mig$;
