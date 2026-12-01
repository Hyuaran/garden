
create table public.bud_mf_monthly_balances (
  closing_date date not null check (extract(day from closing_date) = 15),
  mf_account_id text not null references public.bud_mf_accounts(mf_account_id),
  balance numeric,
  income numeric not null,
  expense numeric not null,
  source text not null check (source in ('backfill', 'cron')),
  recorded_at timestamptz not null default now(),
  primary key (closing_date, mf_account_id)
);

alter table public.bud_mf_monthly_balances enable row level security;
create policy mf_monthly_balances_read on public.bud_mf_monthly_balances
  for select to authenticated using (
    exists (select 1 from public.bud_mf_accounts a
            where a.mf_account_id = bud_mf_monthly_balances.mf_account_id)
  );
revoke all on public.bud_mf_monthly_balances from public, anon, authenticated;
grant select on public.bud_mf_monthly_balances to authenticated;
grant all on public.bud_mf_monthly_balances to service_role;

create function public.bud_mf_calculate_monthly_balances(p_closing_date date)
returns table (mf_account_id text, balance numeric, income numeric, expense numeric)
language sql stable set search_path = '' as $$
  select a.mf_account_id,
    case when p_closing_date < t.first_date
      then case when a.balance - t.net_all = 0 then 0 end
      else a.balance - t.net_after end,
    t.income, t.expense
  from public.bud_mf_accounts a
  cross join lateral (
    select min(b.date) as first_date,
      coalesce(sum(case when b.side = 'INCOME' then b.value else -b.value end), 0) as net_all,
      coalesce(sum(case when b.side = 'INCOME' then b.value else -b.value end)
        filter (where b.date > p_closing_date), 0) as net_after,
      coalesce(sum(b.value) filter (where b.side = 'INCOME' and b.date > p_closing_date - interval '1 month'
        and b.date <= p_closing_date), 0) as income,
      coalesce(sum(b.value) filter (where b.side = 'EXPENSE' and b.date > p_closing_date - interval '1 month'
        and b.date <= p_closing_date), 0) as expense
    from public.bud_mf_bank_transactions b where b.mf_account_id = a.mf_account_id
  ) t
  where a.kind = 'bank';
$$;

create function public.bud_mf_monthly_balance_totals(p_closing_date date, p_dry boolean)
returns jsonb language sql stable set search_path = '' as $$
  with saved as (
    select m.closing_date, m.mf_account_id, m.balance
    from public.bud_mf_monthly_balances m
    join public.bud_mf_accounts a using (mf_account_id)
    where a.kind = 'bank' and not a.hidden
      and m.closing_date in (p_closing_date, (p_closing_date - interval '1 month')::date)
  ), amounts as (
    select * from saved
    union all
    select p_closing_date, c.mf_account_id, c.balance
    from (select p_closing_date as closing_date where p_dry) d
    cross join lateral public.bud_mf_calculate_monthly_balances(d.closing_date) c
    join public.bud_mf_accounts a on a.mf_account_id = c.mf_account_id and not a.hidden
    where not exists (select 1 from saved s where s.closing_date = d.closing_date and s.mf_account_id = c.mf_account_id)
  )
  select jsonb_build_object(
    'total', sum(balance) filter (where closing_date = p_closing_date),
    'previous', sum(balance) filter (where closing_date = (p_closing_date - interval '1 month')::date)
  ) from amounts;
$$;

create function public.bud_mf_record_monthly_balances(p_closing_date date, p_source text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare inserted integer;
begin
  if p_closing_date is null or extract(day from p_closing_date) <> 15 then
    raise exception 'closing date must be the 15th';
  end if;
  if p_source is null or p_source not in ('backfill', 'cron') then
    raise exception 'invalid source';
  end if;
  insert into public.bud_mf_monthly_balances (closing_date, mf_account_id, balance, income, expense, source)
  select p_closing_date, c.mf_account_id, c.balance, c.income, c.expense, p_source
  from public.bud_mf_calculate_monthly_balances(p_closing_date) c
  on conflict (closing_date, mf_account_id) do nothing;
  get diagnostics inserted = row_count;
  return public.bud_mf_monthly_balance_totals(p_closing_date, false)
    || jsonb_build_object('inserted', inserted);
end;
$$;

revoke execute on function public.bud_mf_calculate_monthly_balances(date),
  public.bud_mf_record_monthly_balances(date, text), public.bud_mf_monthly_balance_totals(date, boolean)
  from public, anon, authenticated;
grant execute on function public.bud_mf_calculate_monthly_balances(date),
  public.bud_mf_record_monthly_balances(date, text), public.bud_mf_monthly_balance_totals(date, boolean)
  to service_role;
