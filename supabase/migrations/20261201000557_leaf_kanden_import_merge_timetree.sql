-- FileMaker を取り込み直したとき、TimeTree から入れた案件（同じ管理番号・FileMaker 未入力）と 1 件にまとめる（2026-12-01）
-- 前は Garden の送信フォームから来た案件だけをまとめていて、TimeTree の案件は二重になるおそれがあった
begin;
create or replace function public.leaf_kanden_import_orders(p_rows jsonb)
returns void language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(550, 1);
  -- The same management number now exists before FileMaker first sees it.
  -- Keep the Garden order ID, clerk edits, submission, payment links and history.
  with incoming as (
    select b.*, count(*) over (partition by b.kanri_no) as matches,
      count(*) filter (where b.is_base) over (partition by b.kanri_no) as bases
    from (select r.*, coalesce(r.kanri_no_raw, '') !~ '[（(][0-9０-９]+[)）][[:space:]]*$' as is_base
      from jsonb_populate_recordset(null::public.leaf_kanden_orders, p_rows) r
      where r.kanri_no is not null and r.fm_pk is not null) b
  )
  update public.leaf_kanden_orders g set
    fm_pk = r.fm_pk,
    -- TimeTree にしか無かった案件は、FileMaker に入った時点で FileMaker の案件として 1 件にまとめる（写メ・TimeTree の予定はそのまま）
    source = case when g.source = 'timetree' then 'filemaker' else g.source end,
    entry_list_values = case when g.garden_updated_at is not null then
      to_jsonb(r) - 'entry_list_values' - 'application_fields' - 'matches' - 'bases' - 'is_base'
    end,
    flow_updated_at = clock_timestamp()
  from incoming r
  -- 枝番（PD1505129（2））の行があるときは、枝番の無い元の行にまとめる（枝番の行は別の受注として入る）
  where g.kanri_no = r.kanri_no and g.fm_pk is null and (r.matches = 1 or (r.is_base and r.bases = 1))
    and ((g.source = 'garden' and g.submission_id is not null) or g.source = 'timetree')
    and not exists (select from public.leaf_kanden_orders e
      where e.fm_pk = r.fm_pk or (e.kanri_no = r.kanri_no and e.source = 'filemaker'));
  insert into public.leaf_kanden_orders as existing (fm_pk, kanri_no, kanri_no_raw, ordered_on, entered_on, specs_on, mailed_on, invoice_sent_on, cancelled_on, payment_confirmed, fc_result, progress, acquisition, acquisition_method, order_method, sales_name, clerk_name, list_name, contract_type, power_apply, plan, phone, denki_customer_no, denki_supply_point, douryoku_customer_no, douryoku_supply_point, gas_customer_no, gas_supply_point, note, customer_name, customer_kana, postal_code, address, billing_amount, fm_created_at, fm_updated_at, imported_at)
  select fm_pk, kanri_no, kanri_no_raw, ordered_on, entered_on, specs_on, mailed_on, invoice_sent_on, cancelled_on, payment_confirmed, fc_result, progress, acquisition, acquisition_method, order_method, sales_name, clerk_name, list_name, contract_type, power_apply, plan, phone, denki_customer_no, denki_supply_point, douryoku_customer_no, douryoku_supply_point, gas_customer_no, gas_supply_point, note, customer_name, customer_kana, postal_code, address, billing_amount, fm_created_at, fm_updated_at, now()
  from jsonb_populate_recordset(null::public.leaf_kanden_orders, p_rows)
  on conflict (fm_pk) where fm_pk is not null do update
    set kanri_no = excluded.kanri_no,
        kanri_no_raw = excluded.kanri_no_raw,
        ordered_on = excluded.ordered_on,
        entered_on = excluded.entered_on,
        specs_on = excluded.specs_on,
        mailed_on = excluded.mailed_on,
        invoice_sent_on = excluded.invoice_sent_on,
        cancelled_on = excluded.cancelled_on,
        payment_confirmed = excluded.payment_confirmed,
        fc_result = excluded.fc_result,
        progress = excluded.progress,
        acquisition = excluded.acquisition,
        acquisition_method = excluded.acquisition_method,
        order_method = excluded.order_method,
        sales_name = excluded.sales_name,
        clerk_name = excluded.clerk_name,
        list_name = excluded.list_name,
        contract_type = excluded.contract_type,
        power_apply = excluded.power_apply,
        plan = excluded.plan,
        phone = excluded.phone,
        denki_customer_no = excluded.denki_customer_no,
        denki_supply_point = excluded.denki_supply_point,
        douryoku_customer_no = excluded.douryoku_customer_no,
        douryoku_supply_point = excluded.douryoku_supply_point,
        gas_customer_no = excluded.gas_customer_no,
        gas_supply_point = excluded.gas_supply_point,
        note = excluded.note,
        customer_name = excluded.customer_name,
        customer_kana = excluded.customer_kana,
        postal_code = excluded.postal_code,
        address = excluded.address,
        billing_amount = excluded.billing_amount,
        fm_created_at = excluded.fm_created_at,
        fm_updated_at = excluded.fm_updated_at,
        imported_at = excluded.imported_at
    where existing.garden_updated_at is null;
end;
$$;
commit;
