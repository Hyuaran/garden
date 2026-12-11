import { NextResponse } from "next/server";
import { monthRange } from "@/lib/bud/mf/balances";
import { jishaCarrierAccess } from "@/lib/bud/mf/jisha-carrier-access";
import { jishaCarrierBankName, type JishaCarrierList } from "@/lib/bud/mf/jisha-carrier-accounts";
import { matchJishaCarrier } from "@/lib/bud/mf/jisha-carrier-notice";
import { fiscalYearLabel, transactionRange } from "@/lib/bud/mf/transactions";

const PAGE_SIZE = 1000;
const fail = () => NextResponse.json({
  error: "入出金を読み込めませんでした。時間をおいてもう一度お試しください。",
}, { status: 500 });
const forbidden = (status: number) => NextResponse.json({ error: "この画面を見る権限がありません。" }, { status });

export async function GET(request: Request) {
  const auth = await jishaCarrierAccess();
  if (!auth.ok) return auth.status === 500 ? fail() : forbidden(auth.status);

  const params = new URL(request.url).searchParams;
  const period = params.get("period") ?? "current";
  const account = params.get("account");
  if (!["current", "last", "year", "all"].includes(period)) {
    return NextResponse.json({ error: "期間を確認してください。" }, { status: 400 });
  }

  const accounts = auth.accounts.map(a => ({ id: a.mf_account_id, name: jishaCarrierBankName(a) }));
  const selected = new Map(accounts.filter(a => !account || a.id === account).map(a => [a.id, a.name]));
  if (!selected.size) return forbidden(403);

  let query = auth.db.from("bud_jisha_carrier_transactions")
    .select("mf_transaction_id,mf_account_id,date,content,value,side,sent_at")
    .in("mf_account_id", [...selected.keys()])
    .order("date", { ascending: false }).order("mf_transaction_id");
  if (period !== "all") {
    const now = new Date();
    const fiscalStart = auth.accounts.find(a => a.fiscal_start_date)?.fiscal_start_date
      ?? `${fiscalYearLabel(null, now).slice(0, 4)}-04-01`;
    const range = period === "year" ? transactionRange(period, fiscalStart, now) : monthRange(period, now);
    query = query.gte("date", range.start).lte("date", range.end);
  }

  const rows: JishaCarrierList["rows"] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const page = await query.range(offset, offset + PAGE_SIZE - 1);
    if (page.error) return fail();
    for (const row of page.data) {
      const rule = matchJishaCarrier(row.content);
      if (!rule) continue;
      rows.push({
        id: row.mf_transaction_id,
        accountId: row.mf_account_id,
        date: row.date,
        bank: selected.get(row.mf_account_id)!,
        direction: row.side === "INCOME" ? "入金" : "支払",
        name: rule.name,
        detail: rule.detail,
        amount: Math.abs(Number(row.value)),
        sentAt: row.sent_at,
      });
    }
    if (page.data.length < PAGE_SIZE) break;
  }

  const fetchedAt = auth.accounts.map(a => a.fetched_at).filter(Boolean).sort()[0];
  return NextResponse.json({ accounts, rows, fetchedAt } satisfies JishaCarrierList, { headers: { "Cache-Control": "no-store" } });
}
