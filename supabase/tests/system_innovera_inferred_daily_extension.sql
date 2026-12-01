-- LOCAL/TEST DATABASE ONLY after migration, with the standard COMP-001 company.
-- All fixtures roll back.
begin;

insert into public.root_employees
  (employee_id, employee_number, name, name_kana, company_id, employment_type, hire_date, email,
    filemaker_employee_name, is_active, innovera_mobile_extension)
select 'EMP-' || employee_number, employee_number, name, '', 'COMP-001', 'アルバイト',
  date '2026-01-01', employee_number || '@example.com', fm_name, true, fixed_mobile
from (values
  ('905581', '推定試験 単席', null, null),
  ('905582', '推定試験 席替え', '推定試験別名', null),
  ('905583', '推定試験 固定', null, '9855'),
  ('905584', '推定試験 打刻', null, null),
  ('905585', '推定試験 競合', null, null),
  ('905586', '推定試験 固定席のみ', null, null),
  ('905587', '推定試験 半分未満', null, null),
  ('905588', '推定試験 10件未満', null, null)
) as employees(employee_number, name, fm_name, fixed_mobile);

insert into public.system_call_history (external_call_id, employee_name, call_date, call_time, phone_number)
values
  ('558-1', '推定試験　単席', '2099-12-01', '09:00', '090-9000-5581'),
  ('558-2', '推定試験別名', '2099-12-01', '09:00', '09090005582'),
  ('558-3', '推定試験別名', '2099-12-01', '14:00', '09090005583'),
  ('558-4', '推定試験固定', '2099-12-01', '09:00', '09090005584'),
  ('558-5', '推定試験打刻', '2099-12-01', '09:00', '09090005585'),
  ('558-6', '推定試験競合', '2099-12-01', '09:00', '09090005586'),
  ('558-7', '推定試験固定席のみ', '2099-12-01', '09:00', '09090005587'),
  ('558-8', '推定試験半分未満', '2099-12-01', '09:00', '09090005588'),
  ('558-9', '推定試験10件未満', '2099-12-01', '09:00', '09090005589'),
  ('558-10', '推定試験10件未満', '2099-12-01', '09:01', '09090005589');

insert into public.system_innovera_call (innovera_id, caller_num, callee_num, call_type, start_time)
select '558-' || fixture || '-' || seq, extension, phone, 2, matched_at
from (values
  (1, '9851', '+81 90 9000 5581', 12, '2099-12-01 00:00+09'::timestamptz),
  (2, '9852', '09090005582', 10, '2099-12-01 10:00+09'),
  (3, '9853', '09090005583', 10, '2099-12-01 14:00+09'),
  (4, '9854', '09090005584', 10, '2099-12-01 09:00+09'),
  (5, '9856', '09090005585', 10, '2099-12-01 09:00+09'),
  (6, '9851', '09090005586', 10, '2099-12-01 09:00+09'),
  (7, '9855', '09090005587', 10, '2099-12-01 09:00+09'),
  (8, '9860', '09090005588', 10, '2099-12-01 09:00+09'),
  (9, '9861', '09090005588', 10, '2099-12-01 09:00+09'),
  (10, '9862', '09090005588', 1, '2099-12-01 09:00+09'),
  (11, '9863', '09090005589', 9, '2099-12-01 09:00+09'),
  (12, '9863', '09090005589', 1, '2099-12-02 00:00+09')
) as f(fixture, extension, phone, quantity, matched_at)
cross join lateral generate_series(1, quantity) as calls(seq);

insert into public.system_innovera_daily_extension
  (employee_id, work_date, extension, started_at, ended_at, source)
values ('EMP-905584', '2099-12-01', '9857', '2099-12-01 08:00+09', '2099-12-01 18:00+09', 'clock_in');

do $$
declare
  result jsonb;
begin
  assert not has_function_privilege('anon', 'public.system_innovera_infer_daily_extension(date,date)', 'EXECUTE');
  assert not has_function_privilege('authenticated', 'public.system_innovera_infer_daily_extension(date,date)', 'EXECUTE');
  assert has_function_privilege('service_role', 'public.system_innovera_infer_daily_extension(date,date)', 'EXECUTE');

  result := public.system_innovera_infer_daily_extension('2099-12-01', '2099-12-02');
  assert result = '{"2099-12-01": 3, "2099-12-02": 0}'::jsonb, 'thresholds, fixed seats, manual seats and collisions';
  assert exists (select 1 from public.system_innovera_daily_extension
    where employee_id = 'EMP-905581' and extension = '9851' and source = 'inferred'
      and started_at = '2099-12-01 00:00+09' and ended_at = '2099-12-02 00:00+09'
      and ended_reason is null and approved_by_employee_id is null);
  assert exists (select 1 from public.system_innovera_daily_extension
    where employee_id = 'EMP-905582' and extension = '9852' and source = 'inferred'
      and started_at = '2099-12-01 00:00+09' and ended_at = '2099-12-01 12:00+09');
  assert exists (select 1 from public.system_innovera_daily_extension
    where employee_id = 'EMP-905582' and extension = '9853' and source = 'inferred'
      and started_at = '2099-12-01 12:00+09' and ended_at = '2099-12-02 00:00+09');
  assert exists (select 1 from public.system_innovera_daily_extension
    where employee_id = 'EMP-905584' and extension = '9857' and source = 'clock_in');

  result := public.system_innovera_infer_daily_extension('2099-12-01', '2099-12-01');
  assert result = '{"2099-12-01": 3}'::jsonb, 'rebuild does not accumulate assignments';

  insert into public.system_innovera_daily_extension
    (employee_id, work_date, extension, started_at, ended_at, source)
  values ('EMP-905582', '2099-12-01', '9858', '2099-12-01 08:00+09', '2099-12-01 18:00+09', 'admin_change');
  assert not exists (select 1 from public.system_innovera_daily_extension
    where employee_id = 'EMP-905582' and source = 'inferred');
  result := public.system_innovera_infer_daily_extension('2099-12-01', '2099-12-01');
  assert result = '{"2099-12-01": 1}'::jsonb;
  assert exists (select 1 from public.system_innovera_daily_extension
    where employee_id = 'EMP-905582' and extension = '9858' and source = 'admin_change');
end;
$$;

rollback;
