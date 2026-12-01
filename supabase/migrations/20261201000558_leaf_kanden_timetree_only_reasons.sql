-- TimeTree にしか無い案件を Garden に入れるための印（2026-12-01 東海林さん「TimeTree にあって Garden に入れない案件はない」）
-- エントリー済み＝完了（TimeTreeのみ）・請求後キャンセル＝キャンセル。status.ts と同じ判定
begin;
create or replace function public.leaf_kanden_order_status(o public.leaf_kanden_orders)
returns text language sql stable set search_path = '' as $$
  select case
    when o.status in ('保留', '差し戻し') then o.status
    when o.cancelled_on is not null or o.refunded_on is not null
      or (o.cancel_reason = '郵送前キャンセル（入金なし）' and o.mailed_on is null and o.paid_on is null)
      or (o.cancel_reason in ('請求前キャンセル（TimeTree）', '請求後キャンセル（TimeTree）') and o.paid_on is null) then 'キャンセル'
    when o.paid_on is not null or (o.cancel_reason = '明細なし（完了扱い）' and o.mailed_on is not null)
      or o.cancel_reason = '完了（TimeTreeのみ）' then '完了'
    when o.mailed_on is not null then '入金待ち'
    when o.application_received_on is not null then '郵送待ち'
    when o.entered_on is not null then '申込書待ち'
    when o.specs_on is not null
      or btrim(o.timetree_label, U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF') not in ('', '諸元待ち')
      then 'エントリー待ち'
    else '諸元待ち'
  end;
$$;
commit;
