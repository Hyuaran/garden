begin;

create table public.bud_jisha_carrier_notice_settings (
  id integer primary key default 1 check (id = 1),
  enabled boolean not null default false,
  started_at timestamptz not null default now(),
  lease_token uuid,
  lease_until timestamptz,
  failure_notified boolean not null default false
);
insert into public.bud_jisha_carrier_notice_settings default values;

create table public.bud_jisha_carrier_notices (
  mf_transaction_id text primary key,
  sent_at timestamptz not null default now(),
  message text not null
);

alter table public.bud_jisha_carrier_notice_settings enable row level security;
alter table public.bud_jisha_carrier_notices enable row level security;
revoke all on public.bud_jisha_carrier_notice_settings, public.bud_jisha_carrier_notices from public, anon, authenticated;
grant select, update on public.bud_jisha_carrier_notice_settings to service_role;
grant select, insert on public.bud_jisha_carrier_notices to service_role;

-- 同期結果と初回観測時刻を結び付け、送信済みの取引を除外する。
create view public.bud_jisha_carrier_pending with (security_invoker = true) as
select s.mf_transaction_id, t.date, t.content, t.value, t.side, s.first_seen_at
from public.bud_jisha_carrier_notice_settings cfg
join public.bud_mf_bank_tx_seen s on s.first_seen_at > cfg.started_at
join public.bud_mf_accounts a on a.mf_account_id = s.mf_account_id
join public.bud_mf_bank_transactions t on t.mf_transaction_id = s.mf_transaction_id
  and t.mf_account_id = s.mf_account_id
where cfg.enabled and a.corp_code = 'CR' and a.kind = 'bank'
  and not exists (
    select 1 from public.bud_jisha_carrier_notices n
    where n.mf_transaction_id = s.mf_transaction_id
  );
revoke all on public.bud_jisha_carrier_pending from public, anon, authenticated;
grant select on public.bud_jisha_carrier_pending to service_role;

-- cron の最大実行時間（300秒）より長い期限で、並行送信を防ぐ。
create function public.bud_jisha_carrier_claim(p_token uuid)
returns table (failure_notified boolean)
language sql set search_path = ''
as $$
  update public.bud_jisha_carrier_notice_settings cfg
  set lease_token = p_token, lease_until = now() + interval '6 minutes'
  where cfg.id = 1 and cfg.enabled
    and (cfg.lease_until is null or cfg.lease_until <= now())
  returning cfg.failure_notified;
$$;
revoke all on function public.bud_jisha_carrier_claim(uuid) from public, anon, authenticated;
grant execute on function public.bud_jisha_carrier_claim(uuid) to service_role;

commit;
