import { isKotUpdateDate } from "@/app/root/_lib/kot-api";
import { verifyBearerRequest } from "@/lib/cron-auth";
import { runTomorrowShiftNotice } from "@/lib/shift/tomorrow-notice.server";

export const runtime = "nodejs";
export const maxDuration = 120;

export async function GET(request: Request) {
  const auth = verifyBearerRequest(request, "CRON_SECRET");
  if (!auth.ok) return Response.json({ error: auth.reason }, { status: auth.status });

  const params = new URL(request.url).searchParams;
  const dryRun = params.get("dry") === "1";
  const date = dryRun ? params.get("date") ?? undefined : undefined;
  if (date !== undefined && !isKotUpdateDate(date)) {
    return Response.json({ error: "日付を確認してください。" }, { status: 400 });
  }
  try {
    const result = await runTomorrowShiftNotice({ now: new Date(), dryRun, date });
    return Response.json(result, {
      status: "ok" in result && !result.ok ? 502 : 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return Response.json({ error: "明日のシフト連絡を実行できませんでした。" }, { status: 500 });
  }
}
