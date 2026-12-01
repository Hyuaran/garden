-- Run on a local/test database after migration 560.
begin;
do $$
declare
  q jsonb := '{"page":1,"search":"codex557-fixture","filters":{}}';
  result jsonb;
  anchor uuid;
begin
  insert into public.leaf_kanden_orders
    (source, kanri_no, customer_name, ordered_on, specs_on, urgent_sw, sw_month)
  select 'garden', (987557000 + n)::text, 'codex557-fixture',
    date '2097-04-30' + n, date '2097-06-30', n <= 2, case when n <= 2 then 1 end
  from generate_series(1, 52) n;

  result := public.leaf_kanden_case_page(2097, 'エントリー待ち', q, true);
  assert result#>>'{counts,エントリー待ち}' = '52';
  assert result#>>'{urgentCounts,エントリー待ち}' = '2';
  assert result#>>'{rows,0,kanri_no}' = '987557002';
  assert result#>>'{rows,1,sw_month}' = '1';
  assert result#>>'{rows,2,kanri_no}' = '987557052';
  assert jsonb_array_length(result->'rows') = 50;
  result := public.leaf_kanden_entry_page('エントリー待ち', q, true);
  assert result#>>'{rows,0,1}' = '987557002';
  assert result#>>'{rows,1,1}' = '987557001';
  assert result#>>'{rows,2,1}' = '987557052';

  select id into anchor from public.leaf_kanden_orders where kanri_no = '987557003';
  result := public.leaf_kanden_entry_page('エントリー待ち', q || jsonb_build_object('orderId', anchor), false);
  assert result->>'page' = '2';
  assert result#>>'{rows,1,0}' = anchor::text;

  update public.leaf_kanden_orders set status = '保留', hold_reason = '確認待ち' where kanri_no = '987557001';
  update public.leaf_kanden_orders set cancelled_on = '2097-08-01' where kanri_no in ('987557002', '987557052');
  update public.leaf_kanden_orders set paid_on = '2097-08-01' where kanri_no in ('987557003', '987557051');
  update public.leaf_kanden_orders set urgent_sw = true, sw_month = 1 where kanri_no = '987557003';

  result := public.leaf_kanden_case_page(2097, '差し戻し', q, true);
  assert result#>>'{rows,0,cancel_reason}' = '確認待ち';
  assert result#>>'{urgentCounts,差し戻し}' = '1';
  assert result#>>'{counts,エントリー待ち}' = '47';
  result := public.leaf_kanden_entry_page('差し戻し', q, false);
  assert result#>>'{rows,0,4}' = '差し戻し';
  result := public.leaf_kanden_case_page(2097, 'キャンセル', q, true);
  assert result#>>'{rows,0,kanri_no}' = '987557052';
  assert result#>>'{urgentCounts,キャンセル}' = '1';
  result := public.leaf_kanden_entry_page('キャンセル', q, false);
  assert result#>>'{rows,0,1}' = '987557052';
  result := public.leaf_kanden_case_page(2097, '完了', q, true);
  assert result#>>'{rows,0,kanri_no}' = '987557051';
  assert result#>>'{urgentCounts,完了}' = '1';
  result := public.leaf_kanden_entry_page('完了', q, false);
  assert result#>>'{rows,0,1}' = '987557051';
end $$;
rollback;
