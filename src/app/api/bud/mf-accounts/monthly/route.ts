
import { NextResponse } from "next/server";
import { mfAccess } from "@/lib/bud/mf/access";
import { visibleAccounts } from "@/lib/bud/mf/balances";
import { accountAxes } from "@/lib/bud/mf/corporations";
import type { MonthlyBalances } from "@/lib/bud/mf/monthly";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await mfAccess();
  if (!auth.ok) return NextResponse.json({ error: "この画面を見る権限がありません" }, { status: auth.status });
  const fail = () => NextResponse.json({ error: "残高の推移を読み込めませんでした。時間をおいてもう一度お試しください。" }, { status: 500 });
  const [banks, groups, axes] = await Promise.all([
    auth.db.from("bud_mf_accounts").select("*").eq("kind", "bank").eq("hidden", false),
    auth.db.from("bud_mf_group_viewers").select("*"),
    auth.db.from("bud_mf_axis_order").select("*").order("sort_order"),
  ]);
  if (banks.error || groups.error || axes.error) return fail();
  const accounts = visibleAccounts(banks.data, auth.employeeId, auth.admin, groups.data)
    .filter(a => a.kind === "bank" && !a.hidden)
    .map(({ mf_account_id, name }) => ({ mf_account_id, name }));
  const ids = accounts.map(a => a.mf_account_id);
  const names = accounts.map(a => accountAxes(a.name));
  const visibleAxes = axes.data.filter(axis => names.some(a => axis.key === (axis.axis === "corp" ? a.corp_code : a.bank_name)));
  const rows: MonthlyBalances["rows"] = [];
  let recordedAt: string | undefined;
  if (ids.length) {
    for (let offset = 0; ; offset += 1000) {
      const page = await auth.db.from("bud_mf_monthly_balances").select("closing_date,mf_account_id,balance,recorded_at")
        .in("mf_account_id", ids).order("closing_date").order("mf_account_id").range(offset, offset + 999);
      if (page.error) return fail();
      for (const { recorded_at, ...row } of page.data) {
        if (!recordedAt || recorded_at > recordedAt) recordedAt = recorded_at;
        rows.push(row);
      }
      if (page.data.length < 1000) break;
    }
  }
  return NextResponse.json({ accounts, axes: visibleAxes, rows, recordedAt } satisfies MonthlyBalances, { headers: { "Cache-Control": "no-store" } });
}
