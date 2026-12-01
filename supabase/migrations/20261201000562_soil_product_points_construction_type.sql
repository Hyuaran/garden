begin;

alter table public.soil_product_points
  add column construction_type text
    check (construction_type in ('新規', '事業者変更・転用')),
  drop constraint soil_product_points_no_overlap;

alter table public.soil_product_points
  add constraint soil_product_points_no_overlap exclude using gist (
    (public.soil_product_name_key(product)) with =,
    channel with =,
    (coalesce(construction_type, '')) with =,
    daterange(start_date, coalesce(end_date, 'infinity'::date), '[]') with &&
  );

-- p_construction_type は分類済みの値（新規／事業者変更・転用）。
create function public.soil_product_point_at(
  p_product text, p_channel text, p_date date, p_construction_type text
)
returns setof public.soil_product_points language sql stable security invoker
set search_path = public as $$
  with candidates as (
    select point.* from public.soil_product_points point
    where point.channel = p_channel
      and p_date >= point.start_date and (point.end_date is null or p_date <= point.end_date)
      and (public.soil_product_name_key(point.product) = public.soil_product_name_key(p_product)
        or exists (select 1 from unnest(point.kintone_names) alias
          where public.soil_product_name_key(alias) = public.soil_product_name_key(p_product)))
  )
  select candidate.* from candidates candidate
  where candidate.construction_type = p_construction_type
    or (candidate.construction_type is null
      and not exists (select 1 from candidates where construction_type is not null))
  order by (public.soil_product_name_key(candidate.product) = public.soil_product_name_key(p_product)) desc,
    candidate.start_date desc, candidate.id
  limit 1
$$;
revoke all on function public.soil_product_point_at(text,text,date,text) from public;
grant execute on function public.soil_product_point_at(text,text,date,text) to authenticated, service_role;

create or replace function public.soil_product_point_at(p_product text, p_channel text, p_date date)
returns setof public.soil_product_points language sql stable security invoker
set search_path = public as $$
  select * from public.soil_product_point_at(p_product, p_channel, p_date, null)
$$;

create or replace function public.soil_product_points_save(
  p_row jsonb, p_actor uuid, p_source_id uuid default null,
  p_expected_updated_at timestamptz default null, p_split boolean default false
)
returns setof public.soil_product_points language plpgsql security invoker
set search_path = public as $$
declare
  source public.soil_product_points;
  saved public.soil_product_points;
  new_start date := (p_row->>'start_date')::date;
begin
  if p_source_id is not null then
    select * into strict source from public.soil_product_points where id = p_source_id for update;
    if p_expected_updated_at is null or source.updated_at <> p_expected_updated_at then
      raise exception '別の変更が保存されています。画面を開き直してください。' using errcode = '40001';
    end if;
  elsif p_split then
    raise exception '切り替える期間がありません。';
  end if;
  if p_split then
    if new_start <= source.start_date or (source.end_date is not null and new_start > source.end_date) then
      raise exception '新しい開始日は今の期間内で、開始日の翌日以降にしてください。';
    end if;
    update public.soil_product_points set end_date = new_start - 1, updated_by = p_actor
      where id = source.id returning * into saved;
    return next saved;
    p_row := p_row || jsonb_build_object('product', source.product, 'channel', source.channel, 'end_date', source.end_date);
  end if;
  if p_source_id is null or p_split then
    insert into public.soil_product_points (
      product, channel, construction_type, category, report_group, start_date, end_date, total_points, toss_points,
      unit_price, has_option, kintone_names, sort_order, note, updated_by
    ) values (
      btrim(p_row->>'product'), p_row->>'channel', p_row->>'construction_type', p_row->>'category', p_row->>'report_group',
      new_start, (p_row->>'end_date')::date, (p_row->>'total_points')::numeric, (p_row->>'toss_points')::numeric,
      (p_row->>'unit_price')::integer, p_row->>'has_option',
      array(select jsonb_array_elements_text(p_row->'kintone_names')),
      (p_row->>'sort_order')::integer, p_row->>'note', p_actor
    ) returning * into saved;
  else
    update public.soil_product_points set
      product = btrim(p_row->>'product'), channel = p_row->>'channel', category = p_row->>'category',
      construction_type = p_row->>'construction_type', report_group = p_row->>'report_group', start_date = new_start, end_date = (p_row->>'end_date')::date,
      total_points = (p_row->>'total_points')::numeric, toss_points = (p_row->>'toss_points')::numeric,
      unit_price = (p_row->>'unit_price')::integer, has_option = p_row->>'has_option',
      kintone_names = array(select jsonb_array_elements_text(p_row->'kintone_names')),
      sort_order = (p_row->>'sort_order')::integer, note = p_row->>'note', updated_by = p_actor
    where id = source.id returning * into saved;
  end if;
  return next saved;
end $$;

commit;
