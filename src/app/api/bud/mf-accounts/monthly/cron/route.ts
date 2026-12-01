
import { NextResponse } from "next/server";
import { verifyCronRequest } from "@/lib/cron-auth";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { sendGardenNotice } from "@/lib/relay/monitor.server";
import { closingLabel } from "@/lib/bud/mf/monthly";
import { deltaLabel } from "@/lib/bud/mf/matrix";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = verifyCronRequest(request);
  if (!auth.ok) return NextResponse.json({ error: auth.reason }, { status: auth.status });
  const yesterdayInJapan = new Date(Date.now() + (9 - 24) * 3600000).toISOString().slice(0, 10);
  if (!yesterdayInJapan.endsWith("-15")) return NextResponse.json({ ok: true, skipped: true });

  const dry = new URL(request.url).searchParams.get("dry") === "1";
  const db = getSupabaseAdmin();
  const result = dry
    ? await db.rpc("bud_mf_monthly_balance_totals", { p_closing_date: yesterdayInJapan, p_dry: true })
    : await db.rpc("bud_mf_record_monthly_balances", { p_closing_date: yesterdayInJapan, p_source: "cron" });
  if (result.error) return NextResponse.json({
    error: dry ? "締め日の合計を計算できませんでした" : "締め日の残高を記録できませんでした",
  }, { status: 500 });
  const { total, previous, inserted = 0 } = result.data as { total: number | null; previous: number | null; inserted?: number };
  if (inserted > 0) {
    const amount = total === null ? "記録なし" : total.toLocaleString("ja-JP") + " 円";
    const difference = total === null || previous === null ? "" : `（前月から ${deltaLabel(total - previous)} 円）`;
    const body = `[info][title]Bud 口座残高：${closingLabel(yesterdayInJapan)}締めの残高を記録しました[/title]グループ合計 ${amount}${difference}
画面：https://garden-os.net/bud/bank?tab=trend[/info]`;
    try {
      if (!await sendGardenNotice(body, AbortSignal.timeout(15_000))) throw new Error("Garden通知を送れませんでした");
    } catch (error) {
      console.error("Bud monthly balance notice failed", error);
      return NextResponse.json({ error: "残高は記録しましたが、Garden通知を送れませんでした", inserted }, { status: 502 });
    }
  }
  return NextResponse.json({ ok: true, dry, closingDate: yesterdayInJapan, inserted, total, previous });
}
