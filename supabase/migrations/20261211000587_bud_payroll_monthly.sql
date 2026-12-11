begin;

update public.bud_crew_policy_versions
set calc = calc || '{"monthly":{"reviewRoles":["クローザー"],"dualDemotion":"flag","trainingCompletion":"nextMonthClosingRole"}}'::jsonb
where not (calc ? 'monthly');

insert into storage.buckets (id, name, public, file_size_limit)
values ('bud-payroll-closing', 'bud-payroll-closing', false, 4194304);

create policy bud_payroll_closing_private
on storage.objects as restrictive for all to anon, authenticated
using (bucket_id <> 'bud-payroll-closing')
with check (bucket_id <> 'bud-payroll-closing');

create table public.bud_payroll_imports (
  id uuid primary key,
  month date not null check (extract(day from month) = 1),
  file_name text not null,
  storage_path text not null unique,
  imported_by uuid not null,
  importer_name text not null,
  imported_at timestamptz not null default now(),
  attempt integer not null,
  counts jsonb not null,
  warnings jsonb not null,
  unique (month, attempt)
);

create table public.bud_payroll_import_people (
  import_id uuid not null references public.bud_payroll_imports(id),
  name_key text not null,
  name text not null,
  employee_id text,
  role text check (role in ('トス', 'トス/クローザー', 'クローザー')),
  telema numeric not null,
  credit numeric not null,
  kanden numeric not null,
  aporan jsonb not null,
  primary key (import_id, name_key)
);

create table public.bud_payroll_attendance_days (
  month date not null,
  employee_id text not null,
  work_date date not null check (date_trunc('month', work_date)::date = month),
  work_minutes integer not null check (work_minutes >= 0),
  rounded_minutes integer not null check (rounded_minutes between 0 and work_minutes),
  imported_at timestamptz not null default now(),
  primary key (month, employee_id, work_date)
);

create table public.bud_payroll_person_states (
  month date not null,
  employee_id text not null,
  kind text not null check (kind in ('baseline', 'result')),
  state jsonb not null,
  confirmed_by uuid,
  confirmed_at timestamptz,
  primary key (month, employee_id, kind)
);

create table public.bud_payroll_results (
  month date not null,
  employee_id text not null,
  import_id uuid not null references public.bud_payroll_imports(id),
  policy_id uuid not null references public.bud_crew_policy_versions(id),
  "values" jsonb not null,
  segments jsonb not null,
  basis jsonb not null,
  differences jsonb not null,
  calculated_at timestamptz not null default now(),
  primary key (month, employee_id)
);

create table public.bud_payroll_months (
  month date primary key check (extract(day from month) = 1),
  attendance_at timestamptz,
  attendance_warnings jsonb not null default '[]',
  calculated_at timestamptz,
  needs_calculation boolean not null default false
);

create table public.bud_payroll_revision (
  singleton boolean primary key default true check (singleton),
  revision bigint not null default 0
);
insert into public.bud_payroll_revision default values;

do $$
declare name text;
begin
  foreach name in array array['bud_payroll_imports','bud_payroll_import_people','bud_payroll_attendance_days',
    'bud_payroll_person_states','bud_payroll_results','bud_payroll_months','bud_payroll_revision']
  loop
    execute format('alter table public.%I enable row level security', name);
    execute format('revoke all on public.%I from public, anon, authenticated', name);
    execute format('grant select, insert, update, delete on public.%I to service_role', name);
  end loop;
end $$;

create function public.bud_payroll_write(p_action text, p_month date, p_actor uuid, p_revision bigint, p_data jsonb)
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
    update bud_payroll_months set attendance_at = now(), attendance_warnings = p_data->'warnings' where month = p_month;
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

revoke all on function public.bud_payroll_write(text,date,uuid,bigint,jsonb) from public, anon, authenticated;
grant execute on function public.bud_payroll_write(text,date,uuid,bigint,jsonb) to service_role;

commit;
