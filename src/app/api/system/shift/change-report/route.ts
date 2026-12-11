import { requireViewEmployee } from "@/lib/auth/system-view-api.server";
import { isReportDate, reportPeriod } from "@/lib/shift/change-report";
import { readChangeReport } from "@/lib/shift/change-report.server";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  try {
    const employee = await requireViewEmployee("system-shift", "change-report", "manager");
    if (employee instanceof Response) return employee;
    if (!employee) return Response.json({ error: "閲覧権限がありません。" }, { status: 403, headers });

    const params = new URL(request.url).searchParams;
    const kind = params.get("kind");
    const date = params.get("date") ?? "";
    if ((kind !== "weekly" && kind !== "monthly") || !isReportDate(date)) {
      return Response.json({ error: "集計期間を確認してください。" }, { status: 400, headers });
    }
    return Response.json(await readChangeReport(reportPeriod(date, kind)), { headers });
  } catch {
    return Response.json({ error: "シフト変更の集計を読み込めませんでした。" }, { status: 500, headers });
  }
}
