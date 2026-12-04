import { loadCallReportV3 } from "@/app/system/_lib/call-report-v3.server";
import { loadCallReportCounts } from "@/app/system/_lib/call-report-counts.server";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { verifyCronRequest } from "@/lib/cron-auth";
import { normalizeCallMetricsRpc, summarizeCallMetrics, type CallMetricsResponse } from "@/app/system/_lib/call-metrics";
import { mergeCallMetrics, type RootEmployeeForCallMetrics } from "@/app/system/_lib/call-metrics-merge";
import { loadLpContext } from "@/app/system/_lib/lp-context.server";
import { buildCallReport } from "@/app/system/_lib/call-report";
import { shouldDeliverAt } from "@/app/system/_lib/call-report-schedule";
import { CallReportChatworkError } from "@/app/system/_lib/chatwork";
import { deliverCallReport } from "@/app/system/_lib/call-report-delivery";
import { deliverEffectiveRateAlert } from "@/app/system/_lib/call-report-alert";
import { inferInnoveraDailyExtension } from "@/app/system/_lib/innovera-inference.server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = verifyCronRequest(request);
  if (!auth.ok) return NextResponse.json({ ok: false, error: auth.reason }, { status: auth.status });

  const now = new Date();
  const schedule = shouldDeliverAt(now);
  const base = { fired_at: schedule.firedAt, today_type: schedule.todayType, in_window: schedule.inWindow };
  if (!schedule.deliver) {
    console.info("[system/call-report/cron] completed", { ...base, skipped: true, reason: "out_of_window", sent: false, aggregateMs: 0, postMs: 0 });
    return NextResponse.json({ ok: true, ...base, skipped: true, reason: "out_of_window", sent: false, aggregateMs: 0, postMs: 0 });
  }

  const aggregateStarted = performance.now();
  const admin = getSupabaseAdmin();
  if (schedule.firedAt.startsWith(`${schedule.date}T21:`)) {
    await inferInnoveraDailyExtension(admin, schedule.date, "system/call-report/cron");
  }
  const { data, error } = await admin.rpc("system_call_metrics", {
    p_from: schedule.date, p_to: schedule.date, p_list_name: null, p_employee_name: null,
  });
  const aggregateMs = Math.round(performance.now() - aggregateStarted);
  const rpcAuthorized = data && typeof data === "object" && "authorized" in data && data.authorized === true;
  if (error || !rpcAuthorized || "error" in data) {
    console.error("[system/call-report/cron] RPC failed", { ...base, aggregateMs });
    return NextResponse.json({ ok: false, ...base, error: "集計の取得に失敗しました", aggregateMs, postMs: 0 }, { status: 500 });
  }

  const filemaker = normalizeCallMetricsRpc(data, { from: schedule.date, to: schedule.date, listName: null, employeeName: null });
  let rootEmployees: RootEmployeeForCallMetrics[] = [];
  try {
    const result = await admin.from("root_employees_with_team").select("employee_id,name,filemaker_employee_name,innovera_extension,innovera_mobile_extension,is_active,deleted_at,current_team,kot_employee_id");
    rootEmployees = Array.isArray(result.data) ? result.data : [];
  } catch {}
  const lpKintone = await loadLpContext({ client: admin, from: schedule.date, to: schedule.date, asOf: now, hasInnoveraRows: true });
  const innoveraResult = await admin.rpc("system_innovera_metrics", {
    p_from: schedule.date, p_to: schedule.date, p_lp_circuit_ids: lpKintone.lpCircuitIds, p_employee_id: null,
  });
  let metrics: CallMetricsResponse = {
    ...mergeCallMetrics({ filemaker, innovera: innoveraResult.error ? null : innoveraResult.data, lpScope: lpKintone.lpScope, lpApplicationCountsByBiz: lpKintone.lpApplicationCountsByBiz, lpRegisteredCountsByBiz: lpKintone.lpRegisteredCountsByBiz, lpCustomerOrderCountsByBiz: lpKintone.lpCustomerOrderCountsByBiz, rootEmployees, notes: lpKintone.notes }),
    lpFunnel: lpKintone.funnel,
    lpFormCount: lpKintone.formCount,
    lpUnmatchedOrders: lpKintone.lpUnmatchedOrders,
  };
  try {
    metrics = await loadCallReportCounts(admin, metrics, lpKintone, now);
  } catch (error) {
    // 本文 v2 の新しい項目（受注の内訳・対応顧客数など）だけ取れないときは「-」のまま配信は送る（配信を止めない）
    console.error("[system/call-report/cron] report counts failed", { error: error instanceof Error ? error.message : String(error) });
  }
  metrics = await loadCallReportV3(admin, metrics, rootEmployees);
  const summary = summarizeCallMetrics(filemaker);
  const report = buildCallReport(summary, now, metrics);
  if (report.skipped) {
    console.info("[system/call-report/cron] completed", { ...base, skipped: true, reason: "no_calls", sent: false, aggregateMs, postMs: 0 });
    return NextResponse.json({ ok: true, ...base, skipped: true, reason: "no_calls", sent: false, aggregateMs, postMs: 0 });
  }

  const postStarted = performance.now();
  try {
    await deliverCallReport(report.text, metrics, now);
  } catch (error) {
    const postMs = Math.round(performance.now() - postStarted);
    const chatworkStatus = error instanceof CallReportChatworkError ? error.status : null;
    console.error("[system/call-report/cron] Chatwork failed", { ...base, aggregateMs, postMs, chatworkStatus });
    return NextResponse.json({ ok: false, ...base, error: "Chatwork送信に失敗しました", aggregateMs, postMs }, { status: 502 });
  }
  const postMs = Math.round(performance.now() - postStarted);
  // 有効率30%未満アラート（別メッセージ・失敗しても配信は成功のまま）
  const alert = await deliverEffectiveRateAlert(filemaker.employeeMetrics);
  console.info("[system/call-report/cron] completed", { ...base, skipped: false, sent: true, aggregateMs, postMs, alertSent: alert.sent });
  return NextResponse.json({ ok: true, ...base, skipped: false, sent: true, aggregateMs, postMs, alertSent: alert.sent });
}
