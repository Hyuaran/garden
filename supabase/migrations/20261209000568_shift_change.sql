begin;

create table public.system_shift_change (
  id uuid primary key default gen_random_uuid(),
  employee_id text not null references public.root_employees(employee_id),
  work_date date not null,
  before_kind text not null check (before_kind in ('work', 'rest', 'paid')),
  before_start time,
  before_end time,
  after_kind text not null check (after_kind in ('work', 'rest')),
  after_start time,
  after_end time,
  reason text not null check (char_length(reason) between 1 and 200 and
    btrim(reason) <> '' and reason !~ '[[:cntrl:]]' and reason !~ U&'[\0080-\009F\2028\2029]'),
  is_team_holiday boolean not null,
  status text not null check (status in ('pending', 'sent', 'failed', 'garden_only')),
  kot_error text,
  delayed boolean not null default false,
  needs_absence boolean not null,
  absence_checked_at timestamptz,
  chatwork_sent_at timestamptz,
  chatwork_error text,
  created_at timestamptz not null default clock_timestamp(),
  sent_at timestamptz,
  claim_until timestamptz,
  check ((after_kind = 'rest' and after_start is null and after_end is null)
    or (after_kind = 'work' and after_start is not null and after_end is not null and after_start < after_end))
);
create index system_shift_change_month_idx on public.system_shift_change(work_date, created_at desc);
create index system_shift_change_person_idx on public.system_shift_change(employee_id, work_date, created_at);
create index system_shift_change_pending_idx on public.system_shift_change(created_at) where status = 'pending';
alter table public.system_shift_change enable row level security;
revoke all on public.system_shift_change from public, anon, authenticated;
grant select, insert, update, delete on public.system_shift_change to service_role;

create function public.save_shift_change(
  p_employee text, p_date date, p_expected timestamptz, p_kind text,
  p_start time, p_end time, p_reason text, p_telema boolean
) returns jsonb language plpgsql set search_path = public as $$
declare
  target_month text := to_char(p_date, 'YYYY-MM');
  prior system_shift_confirmed;
  saved system_shift_change;
  changed_at timestamptz;
  local_now timestamp;
  next_status text;
  cutoff time;
begin
  perform pg_advisory_xact_lock(hashtext('shift:' || target_month));
  if not exists (select 1 from system_shift_month where year_month = target_month) then
    raise exception 'この日は変更できません。';
  end if;
  select * into prior from system_shift_confirmed
    where employee_id = p_employee and work_date = p_date for update;
  if not found then
    raise exception 'この日は変更できません。';
  end if;
  if prior.updated_at is distinct from p_expected then
    raise exception 'シフトが更新されました。画面を開き直してください。';
  end if;
  changed_at := clock_timestamp();
  local_now := changed_at at time zone 'Asia/Tokyo';
  cutoff := coalesce(prior.start_time, p_start);
  if p_date < local_now::date or
     (p_date = local_now::date and (cutoff is null or local_now::time >= cutoff)) then
    raise exception 'この日は変更できません。';
  end if;
  if (prior.day_kind, prior.start_time, prior.end_time) is not distinct from (p_kind, p_start, p_end) then
    raise exception '変更がありません。';
  end if;
  next_status := case when prior.kot_status = 'unsent' then 'garden_only' else 'pending' end;

  insert into system_shift_change(employee_id, work_date, before_kind, before_start, before_end,
    after_kind, after_start, after_end, reason, is_team_holiday, status, needs_absence, created_at)
  values (p_employee, p_date, prior.day_kind, prior.start_time, prior.end_time,
    p_kind, p_start, p_end, p_reason,
    p_telema and p_kind = 'work' and exists (
      select 1 from system_kanri_month_setting where year_month = target_month and p_date = any(holidays)
    ), next_status, p_kind = 'rest', changed_at)
  returning * into saved;

  update system_shift_confirmed set day_kind = p_kind, start_time = p_start, end_time = p_end,
    updated_at = changed_at, updated_by = p_employee
    where employee_id = p_employee and work_date = p_date;
  -- 時刻の変更で unsent に戻る既存トリガーの後に、確定月の一括送信から外す。
  if next_status = 'pending' then
    update system_shift_confirmed set kot_status = 'skipped'
      where employee_id = p_employee and work_date = p_date;
  end if;
  insert into system_shift_wish(employee_id, work_date, day_kind, start_time, end_time, updated_at, updated_by)
  values (p_employee, p_date, p_kind, p_start, p_end, changed_at, p_employee)
  on conflict (employee_id, work_date) do update set day_kind = excluded.day_kind,
    start_time = excluded.start_time, end_time = excluded.end_time,
    updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  return to_jsonb(saved);
end;
$$;

create function public.claim_shift_change(p_id uuid) returns jsonb
language plpgsql set search_path = public as $$
declare target system_shift_change;
begin
  select * into target from system_shift_change where id = p_id;
  if not found then return null; end if;
  perform pg_advisory_xact_lock(hashtext('shift:' || to_char(target.work_date, 'YYYY-MM')));
  update system_shift_change c set claim_until = clock_timestamp() + interval '3 minutes'
  where c.id = p_id and c.status = 'pending' and (c.claim_until is null or c.claim_until < clock_timestamp())
    and not exists (
      select 1 from system_shift_change older where older.employee_id = c.employee_id
        and older.work_date = c.work_date and older.status = 'pending'
        and (older.created_at, older.id) < (c.created_at, c.id)
    )
  returning * into target;
  return to_jsonb(target);
end;
$$;

create function public.finish_shift_change(
  p_id uuid, p_claim timestamptz, p_error text, p_delayed boolean
) returns jsonb language plpgsql set search_path = public as $$
declare saved system_shift_change;
begin
  update system_shift_change set status = case when p_error is null then 'sent' else 'failed' end,
    kot_error = p_error, delayed = p_delayed and p_error is null,
    sent_at = case when p_error is null then clock_timestamp() end, claim_until = null
    where id = p_id and status = 'pending' and claim_until = p_claim
    returning * into saved;
  if not found then return null; end if;
  update system_shift_confirmed set
    kot_status = saved.status, kot_error = p_error,
    kot_sent_at = coalesce(saved.sent_at, kot_sent_at),
    kot_sent_start = case when p_error is null then saved.after_start else kot_sent_start end,
    kot_sent_end = case when p_error is null then saved.after_end else kot_sent_end end
    where employee_id = saved.employee_id and work_date = saved.work_date
      and updated_at = saved.created_at;
  return to_jsonb(saved);
end;
$$;

revoke all on function public.save_shift_change(text,date,timestamptz,text,time,time,text,boolean),
  public.claim_shift_change(uuid), public.finish_shift_change(uuid,timestamptz,text,boolean)
  from public, anon, authenticated;
grant execute on function public.save_shift_change(text,date,timestamptz,text,time,time,text,boolean),
  public.claim_shift_change(uuid), public.finish_shift_change(uuid,timestamptz,text,boolean)
  to service_role;
commit;
