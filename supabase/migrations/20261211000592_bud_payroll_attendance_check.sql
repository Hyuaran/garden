begin;

alter table public.bud_payroll_months
  add column attendance_issues jsonb,
  add column attendance_notices jsonb not null default '[]'::jsonb;

create or replace function public.bud_payroll_write(p_action text, p_month date, p_actor uuid, p_revision bigint, p_data jsonb)
returns void language plpgsql security invoker set search_path = public as $$
declare
  current_revision bigint;
  import_key uuid;
  batch jsonb;
  batch_month date;
begin
  select revision into strict current_revision from bud_payroll_revision where singleton for update;
  if current_revision <> p_revision then
    raise exception '他の操作が先に保存されました。読み直してやり直してください。' using errcode = '40001';
  end if;
  insert into bud_payroll_months(month) values (p_month) on conflict do nothing;

  if p_action = 'import' then
    import_key := (p_data->>'id')::uuid;
    insert into bud_payroll_imports(id, month, file_name, storage_path, imported_by, importer_name, attempt, counts, warnings)
    values (import_key, p_month, p_data->>'file_name', p_data->>'storage_path', p_actor, p_data->>'importer_name',
      (select coalesce(max(attempt), 0) + 1 from bud_payroll_imports where month = p_month), p_data->'counts', p_data->'warnings');
    insert into bud_payroll_import_people(import_id, name_key, name, employee_id, role, telema, credit, kanden, aporan)
    select import_key, name_key, name, employee_id, role, telema, credit, kanden, aporan
    from jsonb_populate_recordset(null::bud_payroll_import_people, p_data->'people');
  elsif p_action = 'attendance' then
    delete from bud_payroll_attendance_days where month = p_month;
    insert into bud_payroll_attendance_days(month, employee_id, work_date, work_minutes, rounded_minutes)
    select p_month, employee_id, work_date, work_minutes, rounded_minutes
    from jsonb_populate_recordset(null::bud_payroll_attendance_days, p_data->'days');
    update bud_payroll_months
    set attendance_at = now(), attendance_warnings = p_data->'warnings',
      attendance_issues = coalesce(p_data->'issues', attendance_issues),
      attendance_notices = coalesce(p_data->'notices', attendance_notices)
    where month = p_month;
  elsif p_action = 'draft' then
    insert into bud_payroll_person_states(month, employee_id, kind, state)
    select p_month, employee_id, 'baseline', state from jsonb_populate_recordset(null::bud_payroll_person_states, p_data)
    on conflict do nothing;
  elsif p_action = 'edit' then
    update bud_payroll_person_states set state = p_data->'state', confirmed_by = null, confirmed_at = null
    where month = p_month and kind = 'baseline' and employee_id = p_data->>'employee_id';
    if not found then raise exception '出発点がありません。'; end if;
  elsif p_action = 'confirm' then
    update bud_payroll_person_states set confirmed_by = p_actor, confirmed_at = now()
    where month = p_month and kind = 'baseline' and employee_id in (select jsonb_array_elements_text(p_data))
      and confirmed_at is null;
  elsif p_action = 'calculate' then
    for batch in select value from jsonb_array_elements(p_data) loop
      batch_month := (batch->>'month')::date;
      delete from bud_payroll_results where month = batch_month;
      delete from bud_payroll_person_states where month = batch_month and kind = 'result';
      insert into bud_payroll_results(month, employee_id, import_id, policy_id, "values", segments, basis, differences)
      select batch_month, employee_id, import_id, policy_id, "values", segments, basis, differences
      from jsonb_populate_recordset(null::bud_payroll_results, batch->'results');
      insert into bud_payroll_person_states(month, employee_id, kind, state)
      select batch_month, employee_id, 'result', state from jsonb_populate_recordset(null::bud_payroll_person_states, batch->'states');
      update bud_payroll_months set calculated_at = now(), needs_calculation = false where month = batch_month;
    end loop;
  else
    raise exception '操作が分かりません。';
  end if;
  if p_action in ('import', 'attendance', 'edit', 'confirm') then
    update bud_payroll_months set needs_calculation = true where month = p_month;
  end if;
  update bud_payroll_revision set revision = current_revision + 1 where singleton;
end $$;

commit;
