begin;

insert into public.system_view_scopes (page_key, tab_key, label, default_roles)
values
  ('bud-payroll-estimate','','給与試算',array['staff','outsource','manager','admin','super_admin']::text[]),
  ('system-kanri','','管理表ポータル',array['manager','admin','super_admin']::text[])
on conflict (page_key, tab_key) do update set default_roles = excluded.default_roles;

-- 移設前に設定した閲覧権限を引き継ぐ。
insert into public.system_view_permissions
  (page_key, tab_key, roles, employee_ids, viewers_can_add, updated_by, updated_at)
select 'bud-payroll-estimate', '', roles, employee_ids, false, updated_by, updated_at
from public.system_view_permissions p
where p.page_key = 'system-kanri' and p.tab_key in ('payroll', '')
order by (p.tab_key = 'payroll') desc
limit 1
on conflict (page_key, tab_key) do nothing;

delete from public.system_view_permissions where page_key = 'system-kanri' and tab_key = 'payroll';
delete from public.system_view_scopes where page_key = 'system-kanri' and tab_key = 'payroll';

-- 最新 run の inputs に保存する従来の規則を保ち、月内の給与試算の保存を直列化する。
create function public.system_kanri_save_month_inputs(
  p_month date, p_result_run uuid, p_person text, p_values jsonb, p_portal_inputs jsonb default null
) returns jsonb language plpgsql set search_path = public as $$
declare
  target_run record;
  inputs jsonb;
  settings jsonb;
  weights jsonb;
  people jsonb;
  input_key text;
  name_spaces constant text := U&'\0009\000A\000B\000C\000D\0020\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
begin
  perform pg_advisory_xact_lock(hashtext('system_kanri_payroll_inputs'), (p_month - date '2000-01-01'));

  select id, target_date, finished_at, created_at into target_run from public.system_kanri_run
  where target_date >= p_month and target_date < p_month + interval '1 month'
  order by created_at desc limit 1;
  if not found then return null; end if;

  if p_person is not null and not exists (
    select 1 from public.system_kanri_result r
    join public.system_kanri_run k on k.id = r.run_id
    where k.id = p_result_run and k.target_date >= p_month
      and k.target_date < p_month + interval '1 month' and r.sheet = 'payroll'
      and (r.grid->'rows') @> jsonb_build_array(jsonb_build_object('personName', p_person))
  ) then return null; end if;

  select r.grid into inputs from public.system_kanri_result r
  join (
    select id from public.system_kanri_run
    where target_date >= p_month and target_date < p_month + interval '1 month'
    order by created_at desc limit 50
  ) k on k.id = r.run_id
  where r.sheet = 'inputs' order by r.calculated_at desc limit 1;

  if inputs is null then
    select r.grid->'monthlySettings',
           coalesce(nullif(r.grid#>'{fieldSales,weights}', 'null'), r.grid#>'{monthlySettings,fieldSalesWeights}')
    into settings, weights from public.system_kanri_result r
    join (
      select id from public.system_kanri_run
      where target_date >= p_month - interval '1 month' and target_date < p_month
      order by created_at desc limit 50
    ) k on k.id = r.run_id
    where r.sheet = 'inputs' order by r.calculated_at desc limit 1;

    inputs := '{"hoursByTeamByDate":{},"openRateByTeamByProduct":{}}'::jsonb;
    if jsonb_typeof(settings) = 'object' then
      inputs := inputs || jsonb_build_object('monthlySettings', settings);
    end if;
    if jsonb_typeof(weights) = 'object' then
      inputs := inputs || jsonb_build_object('fieldSales', jsonb_build_object('weights', weights));
    end if;
  end if;

  if p_portal_inputs is not null then
    -- 管理表の一括保存でも給与試算の最新入力を保持する。
    settings := coalesce(nullif(p_portal_inputs->'monthlySettings', 'null'), '{}') - 'payroll';
    if inputs#>'{monthlySettings,payroll}' is not null then
      settings := settings || jsonb_build_object('payroll', inputs#>'{monthlySettings,payroll}');
    end if;
    if inputs ? 'payrollByPerson' then
      p_portal_inputs := p_portal_inputs || jsonb_build_object('payrollByPerson', inputs->'payrollByPerson');
    else
      p_portal_inputs := p_portal_inputs - 'payrollByPerson';
    end if;
    if settings <> '{}' or p_portal_inputs ? 'monthlySettings' then
      p_portal_inputs := p_portal_inputs || jsonb_build_object('monthlySettings', settings);
    end if;
    inputs := p_portal_inputs;
  elsif p_person is null then
    settings := coalesce(nullif(inputs->'monthlySettings', 'null'), '{}');
    settings := settings || jsonb_build_object('payroll',
      coalesce(nullif(settings->'payroll', 'null'), '{}') || p_values);
    inputs := inputs || jsonb_build_object('monthlySettings', settings);
  else
    people := coalesce(nullif(inputs->'payrollByPerson', 'null'), '{}');
    -- 氏名の空白表記が異なる旧入力も、計算側と同じ人物として保存する。
    select key into input_key from jsonb_object_keys(people) with ordinality as person_key(key, ordinal)
    where translate(key, name_spaces, '') = translate(p_person, name_spaces, '')
    order by (key = p_person) desc, ordinal limit 1;
    input_key := coalesce(input_key, p_person);
    people := people || jsonb_build_object(input_key,
      coalesce(nullif(people->input_key, 'null'), '{}') || p_values);
    inputs := inputs || jsonb_build_object('payrollByPerson', people);
  end if;

  insert into public.system_kanri_result (run_id, sheet, grid, calculated_at)
  values (target_run.id, 'inputs', inputs, clock_timestamp())
  on conflict (run_id, sheet) do update
    set grid = excluded.grid, calculated_at = excluded.calculated_at;
  return jsonb_build_object('inputs', inputs, 'run', to_jsonb(target_run));
end $$;

revoke all on function public.system_kanri_save_month_inputs(date, uuid, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.system_kanri_save_month_inputs(date, uuid, text, jsonb, jsonb) to service_role;

commit;
