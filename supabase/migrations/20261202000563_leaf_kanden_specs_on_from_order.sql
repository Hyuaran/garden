-- 諸元回収OK なのに諸元回収日が空の案件は、受注日を入れる（2026-12-02 東海林さん「諸元回収OKなのであれば、受注と同じ日付を入れるべき」）
-- 諸元回収OK＝エントリー以降の日付がある、または TimeTree のラベルが「諸元待ち」以外（leaf_kanden_order_status と同じ判定）
begin;

create or replace function public.leaf_kanden_store_order_status()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.specs_on is null and new.ordered_on is not null and (
    new.entered_on is not null or new.application_received_on is not null
    or new.mailed_on is not null or new.paid_on is not null
    or btrim(new.timetree_label, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') not in ('', '諸元待ち')
  ) then
    new.specs_on := new.ordered_on;
  end if;
  new.computed_status := public.leaf_kanden_order_status(new);
  return new;
end;
$$;

-- 今ある案件にも入れる（上の関数が受注日を入れる）
update public.leaf_kanden_orders o set specs_on = o.ordered_on
where o.specs_on is null and o.ordered_on is not null and (
  o.entered_on is not null or o.application_received_on is not null
  or o.mailed_on is not null or o.paid_on is not null
  or btrim(o.timetree_label, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') not in ('', '諸元待ち')
);

commit;
