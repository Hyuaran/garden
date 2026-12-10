import { BUD_PAYROLL_ESTIMATE_SCOPE } from "@/lib/auth/bud-view-scopes";
import { budViewResponse } from "@/lib/auth/bud-view.server";
import { canView, systemViewResponse, viewPermissionContext } from "@/lib/auth/view-permission.server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { isRoleAtLeast } from "@/app/root/_constants/types";
import { requireManager } from "@/app/system/mypage/_lib/submission-server";
import { monthRange, tokyoToday } from "@/app/system/kanri/_lib/kanri-core";
import { inputsWithPreviousSettings, latestRunForMonth, validYearMonth } from "@/app/system/kanri/_lib/kanri-inputs.server";
import type { PayrollSheetGrid } from "@/app/system/kanri/_lib/calc/payroll-sheet";
import { personFields, wageFields, type PayrollEstimateData } from "@/app/bud/payroll-estimate/payroll-fields";

const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function GET(request: Request) {
  const denied = await budViewResponse(BUD_PAYROLL_ESTIMATE_SCOPE);
  if (denied) return denied;
  const requested = new URL(request.url).searchParams.get("month");
  if (requested !== null && !validYearMonth(requested)) return fail("対象月を確認してください。", 400);

  const admin = getSupabaseAdmin();
  const runs = new Map<string, string>();
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await admin.from("system_kanri_run")
      .select("id,target_date,system_kanri_result!inner(run_id)")
      .eq("system_kanri_result.sheet", "payroll")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + pageSize - 1);
    if (error) return fail("給与試算の対象月を読み込めませんでした。", 500);
    for (const run of data ?? []) {
      const month = String(run.target_date).slice(0, 7);
      if (!runs.has(month)) runs.set(month, run.id);
    }
    if ((data?.length ?? 0) < pageSize) break;
  }

  const months = [...runs.keys()].sort().reverse();
  const month = requested ?? months[0] ?? monthRange(tokyoToday()).yearMonth;
  const { viewer } = await viewPermissionContext();
  const manager = isRoleAtLeast(viewer.role, "manager");
  const canEdit = manager && await canView("system-kanri", "settings", viewer, true);
  const savedRunId = runs.get(month);
  const [result, inputs, latest] = await Promise.all([
    savedRunId ? admin.from("system_kanri_result").select("grid,calculated_at")
      .eq("run_id", savedRunId).eq("sheet", "payroll").maybeSingle() : null,
    inputsWithPreviousSettings(month),
    manager && !savedRunId ? latestRunForMonth(month) : null,
  ]);
  if (result?.error || inputs.error || latest?.error) return fail("給与試算を読み込めませんでした。", 500);
  return Response.json({
    months, month, canEdit, canCalculate: manager,
    runId: savedRunId ?? latest?.data?.id ?? null,
    calculatedAt: result?.data?.calculated_at ?? null,
    grid: (result?.data?.grid ?? null) as PayrollSheetGrid | null,
    people: canEdit ? inputs.data?.inputs.payrollByPerson ?? {} : {},
    wages: inputs.data?.inputs.monthlySettings?.payroll ?? {},
  } satisfies PayrollEstimateData, { headers: { "Cache-Control": "private, no-store" } });
}

function validatedValues(value: unknown, fields: typeof personFields | typeof wageFields) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (!entries.length || !entries.every(([key, entry]) => fields.some(field => field.key === key) &&
    (key === "nextStatus" ? typeof entry === "string" : (entry === null && fields === wageFields) || Number.isFinite(entry)))) return null;
  return Object.fromEntries(entries);
}

export async function PATCH(request: Request) {
  const denied = await budViewResponse(BUD_PAYROLL_ESTIMATE_SCOPE);
  if (denied) return denied;
  if (!await requireManager()) return fail("操作する権限がありません。", 403);
  const settingsDenied = await systemViewResponse("system-kanri", "settings", true);
  if (settingsDenied) return settingsDenied;

  const body = await request.json().catch(() => null);
  const { month, person, values, runId } = body ?? {};
  const fields = person === undefined ? wageFields : personFields;
  const patch = validatedValues(values, fields);
  if (typeof month !== "string" || !validYearMonth(month) || !patch ||
    (person !== undefined && (typeof person !== "string" || !person.trim() ||
      typeof runId !== "string" || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(runId)))) {
    return fail("入力値を確認してください。", 400);
  }
  const { data, error } = await getSupabaseAdmin().rpc("system_kanri_save_month_inputs", {
    p_month: `${month}-01`,
    p_result_run: person === undefined ? null : runId,
    p_person: person ?? null,
    p_values: patch,
  });
  if (error) return fail("入力値を保存できませんでした。", 500);
  if (!data) return fail("保存先または対象者が見つかりませんでした。", 404);
  return Response.json({ ok: true });
}
