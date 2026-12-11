begin;

-- 通知を始める前の取引も残し、通知本文は一覧に含めない。
create view public.bud_jisha_carrier_transactions with (security_invoker = true) as
select t.mf_transaction_id, t.mf_account_id, t.date, t.content, t.value, t.side, n.sent_at
from public.bud_mf_bank_transactions t
join public.bud_mf_accounts a on a.mf_account_id = t.mf_account_id
left join public.bud_jisha_carrier_notices n on n.mf_transaction_id = t.mf_transaction_id
where a.corp_code = 'CR' and a.kind = 'bank' and not a.hidden;

revoke all on public.bud_jisha_carrier_transactions from public, anon, authenticated;
grant select on public.bud_jisha_carrier_transactions to service_role;

commit;
