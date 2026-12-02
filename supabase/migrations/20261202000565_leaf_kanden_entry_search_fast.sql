-- 関電 事務入力の検索（Ctrl+G）を速くする（2026-12-02 東海林さん「5〜6 秒は検索ストレス・3 秒ルール」）
-- 前は 1 行ずつ全部の列を jsonb にしてから条件を見ていた（約 2.5 万行×75 列で DB だけで約 4 秒）
-- 条件から検索文を 1 回だけ組み立て、条件に出てくる列だけを見る。値・優先順（申込書の項目＞受注の列・
-- ステータス／理由／実績月は一覧と同じ計算）・絞り込み／追加の順は前と同じ（12/2 本番の 33 通りで結果一致を確認）
begin;

create or replace function public.leaf_kanden_entry_search_expr(key text)
returns text language sql immutable set search_path = '' as $$
  select case
    when key = 'status' then 'public.leaf_kanden_tab_status(o.computed_status)'
    when key = 'reason' then 'public.leaf_kanden_tab_reason(o.computed_status, o.hold_reason, o.return_reason, o.cancel_reason)'
    when key = 'jisseki_month' then $e$coalesce(nullif(btrim(o.jisseki_month), ''), left(o.ordered_on::text, 7))$e$
    when key in ('sales_name', 'mailed_on') then format('o.%I::text', key)
    when key = any (array['kanri_no','customer_name','customer_kana','postal_code','address','phone','acquisition','denki_customer_no','denki_supply_point','douryoku_customer_no','douryoku_supply_point','gas_customer_no','gas_supply_point','clerk_name','note','contract_type','plan','power_apply','acquisition_method','ordered_on','specs_on','entered_on','application_received_on','invoice_sent_on','cancelled_on','urgent_sw','has_denki','has_douryoku','has_gas','is_direct','paid_on','sw_month','completed_on']) then format('case when o.application_fields ? %L then o.application_fields->>%L else o.%I::text end', key, key, key)
    else format('o.application_fields->>%L', key)
  end;
$$;

create or replace function public.leaf_kanden_entry_search_requests(requests jsonb)
returns text language sql immutable set search_path = '' as $$
  select '(' || coalesce((
    select string_agg('(' || coalesce((
      select string_agg(format('public.leaf_kanden_entry_condition(%s, %L, %L)',
        public.leaf_kanden_entry_search_expr(criterion.key), criterion.value, criterion.key), ' and ')
      from jsonb_each_text(request.value) criterion
    ), 'true') || ')', ' or ')
    from jsonb_array_elements(requests) request(value)
  ), 'false') || ')';
$$;

create or replace function public.leaf_kanden_entry_search_ids(query jsonb)
returns setof uuid language plpgsql stable set search_path = '' as $$
declare
  condition text := public.leaf_kanden_entry_search_requests(query->'requests');
  refinement jsonb;
begin
  for refinement in select value from jsonb_array_elements(coalesce(query->'refinements', '[]'::jsonb)) loop
    condition := '(' || condition || case when refinement->>'mode' = 'extend' then ' or ' else ' and ' end
      || public.leaf_kanden_entry_search_requests(refinement->'requests') || ')';
  end loop;
  return query execute 'select o.id from public.leaf_kanden_orders o where ' || condition;
end;
$$;

create or replace function public.leaf_kanden_entry_page(p_tab text, p_query jsonb, p_counts boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $$
  with orders as not materialized (
    select o.id, o.urgent_sw, o.ordered_on, o.kanri_no, o.customer_name, o.invoice_sent_on, o.sales_name,
      o.mailed_on, coalesce(nullif(btrim(o.jisseki_month), ''), left(o.ordered_on::text, 7)) as month,
      public.leaf_kanden_tab_status(o.computed_status) as status,
      public.leaf_kanden_tab_reason(o.computed_status, o.hold_reason, o.return_reason, o.cancel_reason) as reason,
      greatest(o.garden_updated_at, o.imported_at, o.flow_updated_at, f.updated_at) as updated_at,
      concat_ws(' ', o.kanri_no, o.kanri_no_raw, o.customer_name, o.customer_kana, o.postal_code,
        o.address, o.phone, o.denki_supply_point, o.douryoku_supply_point, o.gas_supply_point,
        o.denki_customer_no, o.douryoku_customer_no, o.gas_customer_no, o.sales_name, o.ordered_on) as search
    from public.leaf_kanden_orders o
    left join public.leaf_kanden_submissions f on f.id = o.submission_id
  ), filtered as materialized (
    select e.*, v.fields->>(p_query#>>'{sort,id}') as sort_key
    from orders e
    cross join lateral (select jsonb_build_object('number', kanri_no, 'name', customer_name,
      'date', ordered_on, 'invoice', invoice_sent_on, 'reason', reason, 'sales_name', sales_name,
      'month', month, 'status', status, 'mailed_on', mailed_on) as fields) v
    where (p_tab = 'search' or e.status = p_tab)
      and case when coalesce(p_query->>'search', '') = ''
        and coalesce(p_query->'filters', '{}'::jsonb) = '{}'::jsonb then true
        else public.leaf_kanden_matches(concat_ws(' ', e.search, e.reason), v.fields, p_query) end
      and (not (p_query ? 'requests') or e.id in (select public.leaf_kanden_entry_search_ids(p_query)))
  ), numbered as (
    select *, row_number() over (order by
      (coalesce(status not in ('完了', 'キャンセル'), false) and coalesce(urgent_sw, false)) desc,
      case when p_query#>>'{sort,direction}' = 'asc' then sort_key end asc nulls last,
      case when p_query#>>'{sort,direction}' = 'desc' then sort_key end desc nulls last,
      ordered_on desc nulls last, updated_at desc, id) as position
    from filtered
  ), page_number as (
    select greatest(1, least((select (count(*) + 49) / 50 from filtered), coalesce(
      (select ((position - 1) / 50 + 1)::integer from numbered where id = nullif(p_query->>'orderId', '')::uuid),
      (p_query->>'page')::integer))) as value
  ), page as (
    select * from numbered order by position limit 50
    offset 50 * ((select value from page_number) - 1)
  ), tab_counts as (
    select * from public.leaf_kanden_tab_counts(null::integer) where p_counts
  )
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_array(id, kanri_no, customer_name, ordered_on, status,
      invoice_sent_on, sales_name, month, mailed_on, reason) order by position) from page), '[]'::jsonb),
    'total', (select count(*) from filtered),
    'page', (select value from page_number),
    'counts', case when p_counts then (select totals from tab_counts) end,
    'urgentCounts', case when p_counts then (select urgent from tab_counts) end,
    'updatedAt', case when p_counts then (select max(updated_at) from orders) end,
    'options', case when p_counts then (select jsonb_build_object(
      'reason', (select array_agg(distinct coalesce(reason, '') order by coalesce(reason, '')) from orders),
      'sales_name', (select array_agg(distinct coalesce(sales_name, '') order by coalesce(sales_name, '')) from orders),
      'month', (select array_agg(distinct coalesce(month, '') order by coalesce(month, '')) from orders),
      'contract_type', array_agg(distinct contract_type order by contract_type) filter (where nullif(contract_type, '') is not null),
      'plan', array_agg(distinct plan order by plan) filter (where nullif(plan, '') is not null),
      'power_apply', array_agg(distinct power_apply order by power_apply) filter (where nullif(power_apply, '') is not null),
      'acquisition_method', array_agg(distinct acquisition_method order by acquisition_method) filter (where nullif(acquisition_method, '') is not null)
    ) from public.leaf_kanden_orders) end
  );
$$;

-- 検索文を組み立てる関数は画面の裏（サービスの鍵）からだけ呼ぶ
revoke execute on function public.leaf_kanden_entry_search_ids(jsonb) from public, anon, authenticated;
grant execute on function public.leaf_kanden_entry_search_ids(jsonb) to service_role;

commit;
