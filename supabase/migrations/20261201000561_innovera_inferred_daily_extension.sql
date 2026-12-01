begin;

alter table public.system_innovera_daily_extension
  drop constraint system_innovera_daily_extension_source_check,
  add constraint system_innovera_daily_extension_source_check
    check (source in ('clock_in', 'admin_change', 'inferred')),
  add constraint system_innovera_daily_extension_inferred_end_check
    check (source <> 'inferred' or (ended_at is not null and ended_at > started_at));

-- A later punch or seat change takes precedence immediately, even between inference runs.
create function public.system_innovera_clear_inferred_on_manual_extension()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from public.system_innovera_daily_extension d
  where d.source = 'inferred' and d.work_date = new.work_date
    and (d.employee_id = new.employee_id or (
      d.extension = new.extension
      and d.ended_at > new.started_at
      and d.started_at < coalesce(new.ended_at, (new.work_date + 1)::timestamp at time zone 'Asia/Tokyo')
    ));
  return new;
end;
$$;

create trigger system_innovera_clear_inferred_on_manual_extension
after insert on public.system_innovera_daily_extension
for each row when (new.source in ('clock_in', 'admin_change'))
execute function public.system_innovera_clear_inferred_on_manual_extension();

create function public.system_innovera_infer_daily_extension(p_from date, p_to date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_from > p_to then
    raise exception 'Invalid inference date range' using errcode = '22023';
  end if;

  -- Serialize replacements with other inference runs and manual seat writes.
  lock table public.system_innovera_daily_extension in share row exclusive mode;
  delete from public.system_innovera_daily_extension
  where source = 'inferred' and work_date between p_from and p_to;

  with days as (
    select p_from + offset_days as work_date
    from generate_series(0, p_to - p_from) as offsets(offset_days)
  ), employees as materialized (
    select employee_id,
      regexp_replace(name, '[[:space:]　]+', '', 'g') as name_key,
      regexp_replace(filemaker_employee_name, '[[:space:]　]+', '', 'g') as fm_key,
      nullif(btrim(innovera_extension), '') as fixed_pc,
      nullif(btrim(innovera_mobile_extension), '') as fixed_mobile
    from public.root_employees
    where is_active is not false and deleted_at is null
  ), name_keys as (
    select distinct on (name_key) name_key, employee_id, fixed_pc, fixed_mobile
    from (
      select name_key, employee_id, fixed_pc, fixed_mobile, 1 as priority from employees
      union all
      select fm_key, employee_id, fixed_pc, fixed_mobile, 2 from employees
    ) names
    where name_key <> ''
    order by name_key, priority, employee_id desc
  ), history_phones as (
    select distinct h.call_date, e.employee_id, public.system_innovera_norm_number(h.phone_number) as phone
    from public.system_call_history h
    join name_keys e on e.name_key = regexp_replace(h.employee_name, '[[:space:]　]+', '', 'g')
    where h.call_date between p_from and p_to
      and e.fixed_pc is null and e.fixed_mobile is null
      and not exists (
        select 1 from public.system_innovera_daily_extension d
        where d.employee_id = e.employee_id and d.work_date = h.call_date
          and d.source in ('clock_in', 'admin_change')
      )
  ), matches as (
    -- Repeated FileMaker rows for a number must not multiply the matching CDRs.
    select h.call_date as work_date, h.employee_id, c.caller_num as extension,
      count(*) as match_count, min(c.start_time) as first_match, max(c.start_time) as last_match
    from history_phones h
    join public.system_innovera_call c on c.callee_num_norm = h.phone
      and c.start_time >= (h.call_date::timestamp at time zone 'Asia/Tokyo')
      and c.start_time < ((h.call_date + 1)::timestamp at time zone 'Asia/Tokyo')
    where c.call_type = 2 and c.caller_num ~ '^[0-9]{4}$'
    group by h.call_date, h.employee_id, c.caller_num
  ), scored as (
    select *, sum(match_count) over (partition by work_date, employee_id) as total_matches
    from matches
  ), qualified as (
    select *
    from scored s
    where s.match_count >= 10 and s.match_count * 2 >= s.total_matches
      and not exists (
        select 1 from public.root_employees e
        where s.extension in (btrim(e.innovera_extension), btrim(e.innovera_mobile_extension))
      )
  ), seat_changes as (
    select *, lag(last_match) over (
      partition by work_date, employee_id order by first_match, extension
    ) as previous_last_match
    from qualified
  ), boundaries as (
    select *, coalesce(previous_last_match + (first_match - previous_last_match) / 2,
      work_date::timestamp at time zone 'Asia/Tokyo') as started_at
    from seat_changes
  ), windows as (
    select *, lead(started_at, 1, (work_date + 1)::timestamp at time zone 'Asia/Tokyo') over (
      partition by work_date, employee_id order by first_match, extension
    ) as ended_at
    from boundaries
  ), inserted as (
    insert into public.system_innovera_daily_extension
      (employee_id, work_date, extension, started_at, ended_at, source)
    select w.employee_id, w.work_date, w.extension, w.started_at, w.ended_at, 'inferred'
    from windows w
    where w.started_at < w.ended_at and not exists (
      select 1 from windows rival
      where rival.work_date = w.work_date and rival.extension = w.extension
        and rival.started_at < w.ended_at and rival.ended_at > w.started_at
        and (rival.match_count, rival.employee_id) > (w.match_count, w.employee_id)
    ) and not exists (
      select 1 from public.system_innovera_daily_extension d
      where d.work_date = w.work_date and d.extension = w.extension
        and d.source in ('clock_in', 'admin_change') and d.started_at < w.ended_at
        and coalesce(d.ended_at, (d.work_date + 1)::timestamp at time zone 'Asia/Tokyo') > w.started_at
    )
    returning work_date
  )
  select jsonb_object_agg(work_date, assignment_count) into result
  from (
    select days.work_date, count(inserted.work_date) as assignment_count
    from days left join inserted using (work_date)
    group by days.work_date
  ) counts;
  return result;
end;
$$;

revoke all on function public.system_innovera_infer_daily_extension(date, date) from public, anon, authenticated;
grant execute on function public.system_innovera_infer_daily_extension(date, date) to service_role;

commit;
