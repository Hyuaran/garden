begin;

update storage.buckets
set file_size_limit = 20971520
where id = 'bud-payroll-closing';

create view public.bud_payroll_history with (security_invoker = true) as
select m.month, m.calculated_at, coalesce(s.headcount, 0) as headcount, coalesce(s.points, 0) as points, s.wage
from public.bud_payroll_months m
left join (
  select month, count(*) as headcount,
    sum(("values"->>'points')::numeric) as points,
    avg(("values"->>'wage')::numeric) as wage
  from public.bud_payroll_results
  group by month
) s on s.month = m.month
where m.calculated_at is not null;

revoke all on public.bud_payroll_history from public, anon, authenticated;
grant select on public.bud_payroll_history to service_role;

commit;
