begin;

alter table public.leaf_kanden_submissions
  add column plan text check (plan in ('Aセット', 'Bセット', 'A単独', 'B単独', 'eおとく', 'ビジネス電灯', 'ガス単体')),
  drop constraint leaf_kanden_submissions_specs_status_check,
  add constraint leaf_kanden_submissions_specs_status_check check (specs_status in ('あり', '諸元待ち', '諸元なし'));

-- 受付作成時の無名 CHECK のうち、至急と希望月の同時入力を要求するものだけを置き換える。
do $$
declare month_check name;
begin
  select conname into strict month_check
    from pg_constraint
    where conrelid = 'public.leaf_kanden_submissions'::regclass and contype = 'c'
      and pg_get_constraintdef(oid) like '%urgent_sw = (sw_month IS NOT NULL)%';
  execute format('alter table public.leaf_kanden_submissions drop constraint %I', month_check);
end;
$$;

alter table public.leaf_kanden_submissions
  add constraint leaf_kanden_submissions_urgent_month_check check (not urgent_sw or sw_month is not null);

create or replace function public.leaf_kanden_create_form_order()
returns trigger language plpgsql set search_path = '' as $$
declare
  existing_order uuid;
  order_date date := (new.submitted_at at time zone 'Asia/Tokyo')::date;
  acquisition_prefix text := case when new.acquisition = '奪還' then '【奪還】' else '' end;
  order_plan text := acquisition_prefix || case new.plan
    when 'Aセット' then 'なっトクでんき+なっトクプラン'
    when 'Bセット' then 'なっトクでんきBiz+なっトクプラン'
    when 'A単独' then 'なっトクでんき（ガス既契約の場合）'
    when 'B単独' then 'なっトクでんきBiz（ガス既契約の場合）'
    when 'eおとく' then 'ｅおとくプラン'
    when 'ビジネス電灯' then 'ビジネス電灯'
    when 'ガス単体' then '関電ガスのみ'
  end;
  order_power text := case when new.has_douryoku then acquisition_prefix || 'ビジネス動力申込' end;
begin
  if new.kanri_no is not null then
    perform pg_advisory_xact_lock(550, 1);
    select id into existing_order from public.leaf_kanden_orders where kanri_no = new.kanri_no
      order by ordered_on desc nulls last, id limit 1 for update;
    if existing_order is not null then
      update public.leaf_kanden_orders
        set submission_id = coalesce(submission_id, new.id),
            plan = case when nullif(btrim(plan), '') is null then coalesce(order_plan, plan) else plan end,
            power_apply = case when nullif(btrim(power_apply), '') is null then coalesce(order_power, power_apply) else power_apply end,
            specs_on = case when new.specs_status = '諸元なし' then coalesce(specs_on, ordered_on) else specs_on end
        where id = existing_order and (
          submission_id is null
          or (nullif(btrim(plan), '') is null and order_plan is not null)
          or (nullif(btrim(power_apply), '') is null and order_power is not null)
          or (new.specs_status = '諸元なし' and specs_on is null and ordered_on is not null)
        );
      return new;
    end if;
  end if;
  insert into public.leaf_kanden_orders
    (source, submission_id, kanri_no, kanri_no_raw, customer_name, acquisition, urgent_sw, sw_month,
      has_denki, has_douryoku, has_gas, note, sales_name, ordered_on, plan, power_apply, specs_on)
    values ('garden', new.id, new.kanri_no, new.kanri_no_raw, new.customer_name, new.acquisition,
      new.urgent_sw, new.sw_month, new.has_denki, new.has_douryoku, new.has_gas, new.note,
      new.employee_name, order_date, order_plan, order_power,
      case when new.specs_status = '諸元なし' then order_date end);
  return new;
end;
$$;

commit;

