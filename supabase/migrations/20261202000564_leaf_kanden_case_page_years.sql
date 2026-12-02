begin;

create function public.leaf_kanden_tab_counts(p_years integer[])
returns table (totals jsonb, urgent jsonb)
language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(status, amount), '{}'::jsonb),
    coalesce(jsonb_object_agg(status, urgent), '{}'::jsonb)
  from (
    select public.leaf_kanden_tab_status(computed_status) as status, count(*) as amount,
      count(*) filter (where urgent_sw) as urgent
    from public.leaf_kanden_orders
    where p_years is null or exists (
      select 1 from unnest(p_years) as fiscal(year)
      where ordered_on >= make_date(fiscal.year, 4, 1)
        and ordered_on < make_date(fiscal.year + 1, 4, 1)
    )
    group by 1
  ) counts;
$$;

create function public.leaf_kanden_case_page(p_years integer[], p_tab text, p_query jsonb, p_counts boolean)
returns jsonb language sql stable set search_path = '' as $$
  with yearly as materialized (
    select o.*
    from public.leaf_kanden_orders o
    where exists (
      select 1 from unnest(p_years) as fiscal(year)
      where o.ordered_on >= make_date(fiscal.year, 4, 1)
        and o.ordered_on < make_date(fiscal.year + 1, 4, 1)
    )
  ), tab_orders as (
    select yearly.*, public.leaf_kanden_tab_reason(computed_status, hold_reason, return_reason, cancel_reason) as reason
    from yearly where public.leaf_kanden_tab_status(computed_status) = p_tab
  ), orders as (
    select o.id, o.urgent_sw, o.ordered_on::text as date_key,
      concat_ws(' ', o.kanri_no, o.kanri_no_raw, o.customer_name, o.customer_kana, o.address, o.reason) as search,
      jsonb_build_object(
        'id', o.id, 'kanri_no', coalesce(o.kanri_no, o.kanri_no_raw), 'kanri_no_raw', o.kanri_no_raw,
        'ordered_on', o.ordered_on,
        'customer_name', o.customer_name, 'acquisition', o.acquisition, 'contract_type', o.contract_type,
        'progress', o.computed_status, 'cancel_reason', o.reason, 'entered_on', o.entered_on, 'mailed_on', o.mailed_on,
        'invoice_sent_on', o.invoice_sent_on, 'sales_name', o.sales_name, 'clerk_name', o.clerk_name,
        'photo_count', photos.amount, 'urgent_sw', case when o.urgent_sw then '至急SW' else '' end,
        'sw_month', o.sw_month
      ) as fields
    from tab_orders o
    cross join lateral (
      select count(*) as amount from public.leaf_kanden_photos p
      where p.kanri_no = o.kanri_no and p.image_path !~* '\.pdf$'
    ) photos
  ), filtered as materialized (
    select id, urgent_sw, date_key, fields, fields->(p_query#>>'{sort,id}') as sort_key
    from orders
    where (p_query->>'search' = '' and p_query->'filters' = '{}'::jsonb)
      or public.leaf_kanden_matches(search, fields, p_query)
  ), numbered as (
    select *, row_number() over (order by
      (coalesce(p_tab not in ('完了', 'キャンセル'), false) and coalesce(urgent_sw, false)) desc,
      case when p_query#>>'{sort,direction}' = 'asc' then nullif(sort_key, 'null'::jsonb) end asc nulls last,
      case when p_query#>>'{sort,direction}' = 'desc' then nullif(sort_key, 'null'::jsonb) end desc nulls last,
      date_key desc, id) as position
    from filtered
  ), page_number as (
    select greatest(1, least((select (count(*) + 49) / 50 from filtered), (p_query->>'page')::integer)) as value
  ), page as (
    select * from numbered order by position limit 50
    offset 50 * ((select value from page_number) - 1)
  ), tab_counts as (
    select * from public.leaf_kanden_tab_counts(p_years) where p_counts
  )
  select jsonb_build_object(
    'hasOrders', exists (select from public.leaf_kanden_orders),
    'updatedAt', case when p_counts then greatest(
      (select max(finished_at) from public.leaf_kanden_import_runs where source = 'filemaker'),
      (select max(flow_updated_at) from public.leaf_kanden_orders),
      (select max(garden_updated_at) from public.leaf_kanden_orders)) end,
    'years', case when p_counts then coalesce((
      select jsonb_agg(year order by year desc)
      from (select distinct extract(year from ordered_on - interval '3 months')::int as year
            from public.leaf_kanden_orders where ordered_on is not null) years
    ), '[]'::jsonb) end,
    'counts', case when p_counts then (select totals from tab_counts) end,
    'urgentCounts', case when p_counts then (select urgent from tab_counts) end,
    'total', (select count(*) from filtered),
    'page', (select value from page_number),
    'options', case when p_counts then jsonb_build_object(
      'cancel_reason', (select coalesce(jsonb_agg(reason order by reason), '[]'::jsonb)
        from (select distinct coalesce(reason, '') as reason from tab_orders) reasons)
    ) end,
    'withPhotos', (select count(*) from filtered where (fields->>'photo_count')::integer > 0),
    'rows', coalesce((select jsonb_agg(fields || jsonb_build_object('urgent_sw', urgent_sw) order by position) from page), '[]'::jsonb)
  );
$$;

create or replace function public.leaf_kanden_tab_counts(p_year integer)
returns table (totals jsonb, urgent jsonb)
language sql stable set search_path = '' as $$
  select * from public.leaf_kanden_tab_counts(case when p_year is not null then array[p_year] end);
$$;

create or replace function public.leaf_kanden_case_page(p_year integer, p_tab text, p_query jsonb, p_counts boolean)
returns jsonb language sql stable set search_path = '' as $$
  select public.leaf_kanden_case_page(case when p_year is not null then array[p_year] end, p_tab, p_query, p_counts);
$$;

-- Keep the all-years call unambiguous after adding the array overload.
create or replace function public.leaf_kanden_entry_page(p_tab text, p_query jsonb, p_counts boolean)
returns jsonb language sql stable set search_path = '' as $$
  with orders as not materialized (
    select o.id, o.urgent_sw, o.ordered_on, o.kanri_no, o.customer_name, o.invoice_sent_on, o.sales_name,
      o.mailed_on, coalesce(nullif(btrim(o.jisseki_month), ''), left(o.ordered_on::text, 7)) as month,
      public.leaf_kanden_tab_status(o.computed_status) as status,
      public.leaf_kanden_tab_reason(o.computed_status, o.hold_reason, o.return_reason, o.cancel_reason) as reason,
      greatest(o.garden_updated_at, o.imported_at, o.flow_updated_at, f.updated_at) as updated_at,
      case when p_query ? 'requests' then (to_jsonb(o) - 'entry_list_values' - 'application_fields' - 'computed_status') || o.application_fields end as criteria,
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
      and (not (p_query ? 'requests') or public.leaf_kanden_entry_matches_search(
        e.criteria || v.fields || jsonb_build_object('jisseki_month', e.month), p_query
      ))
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

revoke execute on function public.leaf_kanden_tab_counts(integer[]) from public, anon, authenticated;
grant execute on function public.leaf_kanden_tab_counts(integer[]) to service_role;
revoke execute on function public.leaf_kanden_case_page(integer[], text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.leaf_kanden_case_page(integer[], text, jsonb, boolean) to service_role;

commit;
