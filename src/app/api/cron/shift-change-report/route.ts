import { verifyCronRequest } from "@/lib/cron-auth";
import { isReportDate, scheduledReportKind } from "@/lib/shift/change-report";
import { runShiftChangeReport } from "@/lib/shift/change-report.server";

export async function GET(request: Request) {
  const auth = verifyCronRequest(request);
  if (!auth.ok) return Response.json({ error: auth.reason }, { status: auth.status });

  const params = new URL(request.url).searchParams;
  const dryRun = params.get("dryRun") === "1";
  const test = params.get("test") === "1";
  const kind = params.get("kind");
  const date = params.get("date");
  if ((kind !== null && kind !== "weekly" && kind !== "monthly") ||
      (date !== null && (!kind || !isReportDate(date))) ||
      ((kind !== null || date !== null) && !dryRun && !test)) {
    return Response.json({ error: "集計の種類、日付、試し送信の指定を確認してください。" }, { status: 400 });
  }

  const now = date ? new Date(date + (kind === "monthly" ? "T21:00:00+09:00" : "T10:00:00+09:00")) : new Date();
  const selected = kind ?? scheduledReportKind(now);
  if (!selected) return Response.json({ skipped: true });
  try {
    return Response.json(await runShiftChangeReport({ kind: selected, now, dryRun, test }));
  } catch {
    return Response.json({ error: "シフト変更の集計を処理できませんでした。" }, { status: 500 });
  }
}
