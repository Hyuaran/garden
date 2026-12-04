import { loadCallReportV3 } from "@/app/system/_lib/call-report-v3.server";
import { loadCallReportCounts } from "@/app/system/_lib/call-report-counts.server";
import { NextResponse } from "next/server";
import { createServerClient } from "@/app/_lib/supabase/server";
import { normalizeCallMetricsRpc, summarizeCallMetrics, type CallMetricsResponse } from "@/app/system/_lib/call-metrics";
import { mergeCallMetrics, type RootEmployeeForCallMetrics } from "@/app/system/_lib/call-metrics-merge";
import { loadLpContext } from "@/app/system/_lib/lp-context.server";
import { buildCallReport, parseReportDate } from "@/app/system/_lib/call-report";
import { CallReportChatworkError } from "@/app/system/_lib/chatwork";
import { deliverCallReport } from "@/app/system/_lib/call-report-delivery";
import { buildEffectiveRateAlert, deliverEffectiveRateAlert } from "@/app/system/_lib/call-report-alert";
import { isEmployeeActive } from "@/lib/auth/employee-access";
import type { GardenRole } from "@/app/root/_constants/types";
import { MANAGER_VIEW_ROLES } from "@/lib/auth/view-roles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const VIEW_ROLES = MANAGER_VIEW_ROLES;

async function loadRootEmployees(supabase: Awaited<ReturnType<typeof createServerClient>>): Promise<RootEmployeeForCallMetrics[]> {
  try {
    const result = await supabase
      .from("root_employees_with_team")
      .select("employee_id,name,filemaker_employee_name,innovera_extension,innovera_mobile_extension,is_active,deleted_at,current_team,kot_employee_id");
    const rows = "data" in result ? result.data : null;
    return Array.isArray(rows) ? rows as RootEmployeeForCallMetrics[] : [];
  } catch {
    return [];
  }
}

export async function POST(request: Request) {
  const supabase = await createServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ ok: false, error: "未ログインです" }, { status: 401 });

  const { data: employee, error: roleError } = await supabase
    .from("root_employees").select("garden_role,is_active,termination_date,deleted_at").eq("user_id", auth.user.id).eq("is_active", true).maybeSingle();
  if (roleError) return NextResponse.json({ ok: false, error: "権限確認に失敗しました" }, { status: 500 });
  if (!employee || !isEmployeeActive(employee) || !VIEW_ROLES.has(String(employee.garden_role) as GardenRole)) {
    return NextResponse.json({ ok: false, error: "閲覧権限がありません" }, { status: 403 });
  }

  let body: unknown;
  try { body = await request.json(); }
  catch { return NextResponse.json({ ok: false, error: "JSON本文が不正です" }, { status: 400 }); }
  if (!body || typeof body !== "object") {
    return NextResponse.json({ ok: false, error: "リクエストが不正です" }, { status: 400 });
  }
  const input = body as { mode?: unknown; date?: unknown };
  if (input.mode !== "preview" && input.mode !== "send" && input.mode !== "test") {
    return NextResponse.json({ ok: false, error: "modeはpreview・send・testのどれかを指定してください" }, { status: 400 });
  }
  let date: string;
  try { date = parseReportDate(input.date); }
  catch (error) { return NextResponse.json({ ok: false, error: (error as Error).message }, { status: 400 }); }

  const aggregateStarted = performance.now();
  const { data, error } = await supabase.rpc("system_call_metrics", {
    p_from: date, p_to: date, p_list_name: null, p_employee_name: null,
  });
  const aggregateMs = Math.round(performance.now() - aggregateStarted);
  if (error) {
    console.error("[system/call-report] RPC failed", { code: error.code, aggregateMs });
    return NextResponse.json({ ok: false, error: "集計の取得に失敗しました" }, { status: 500 });
  }

  const filemaker = normalizeCallMetricsRpc(data, { from: date, to: date, listName: null, employeeName: null });
  const rootEmployees = await loadRootEmployees(supabase);
  const now = new Date();
  const lpKintone = await loadLpContext({ client: supabase, from: date, to: date, asOf: now, hasInnoveraRows: true });
  const innoveraResult = await supabase.rpc("system_innovera_metrics", {
    p_from: date, p_to: date, p_lp_circuit_ids: lpKintone.lpCircuitIds, p_employee_id: null,
  });
  let metrics: CallMetricsResponse = {
    ...mergeCallMetrics({ filemaker, innovera: innoveraResult.error ? null : innoveraResult.data, lpScope: lpKintone.lpScope, lpApplicationCountsByBiz: lpKintone.lpApplicationCountsByBiz, lpRegisteredCountsByBiz: lpKintone.lpRegisteredCountsByBiz, lpCustomerOrderCountsByBiz: lpKintone.lpCustomerOrderCountsByBiz, rootEmployees, notes: lpKintone.notes }),
    lpFunnel: lpKintone.funnel,
    lpFormCount: lpKintone.formCount,
    lpUnmatchedOrders: lpKintone.lpUnmatchedOrders,
  };
  try {
    metrics = await loadCallReportCounts(supabase, metrics, lpKintone, now);
  } catch (error) {
    // 本文 v2 の新しい項目（受注の内訳・対応顧客数など）だけ取れないときは「-」のまま配信は送る（配信を止めない）
    console.error("[system/call-report/manual] report counts failed", { error: error instanceof Error ? error.message : String(error) });
  }
  metrics = await loadCallReportV3(supabase, metrics, rootEmployees);
  const summary = summarizeCallMetrics(filemaker);
  const report = buildCallReport(summary, now, metrics);
  if (report.skipped) {
    console.info("[system/call-report] completed", { mode: input.mode, date, skipped: true, aggregateMs, postMs: 0 });
    return NextResponse.json(input.mode === "preview"
      ? { ok: true, skipped: true, reason: report.reason, text: null, summary, aggregateMs }
      : { ok: true, skipped: true, reason: report.reason, sent: false, elapsedMs: { aggregate: aggregateMs, post: 0 } });
  }

  if (input.mode === "preview") {
    console.info("[system/call-report] completed", { mode: input.mode, date, skipped: false, aggregateMs, postMs: 0 });
    return NextResponse.json({ ok: true, skipped: false, text: report.text, alertText: buildEffectiveRateAlert(filemaker.employeeMetrics), summary, aggregateMs });
  }

  const postStarted = performance.now();
  try {
    // test＝本番と同じ文面・PDF を開発ルームへだけ送る
    await deliverCallReport(report.text, metrics, now, undefined, input.mode === "test" ? "dev" : "live");
  } catch (error) {
    const postMs = Math.round(performance.now() - postStarted);
    const chatworkStatus = error instanceof CallReportChatworkError ? error.status : null;
    console.error("[system/call-report] Chatwork failed", { date, aggregateMs, postMs, chatworkStatus });
    return NextResponse.json({ ok: false, error: "Chatwork送信に失敗しました", elapsedMs: { aggregate: aggregateMs, post: postMs } }, { status: 502 });
  }
  const postMs = Math.round(performance.now() - postStarted);
  const alert = await deliverEffectiveRateAlert(filemaker.employeeMetrics, input.mode === "test" ? "dev" : "live");
  console.info("[system/call-report] completed", { mode: input.mode, date, skipped: false, aggregateMs, postMs, alertSent: alert.sent });
  return NextResponse.json({ ok: true, skipped: false, sent: true, alertSent: alert.sent, elapsedMs: { aggregate: aggregateMs, post: postMs } });
}
