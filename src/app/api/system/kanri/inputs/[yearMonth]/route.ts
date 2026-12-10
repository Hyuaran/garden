import { systemViewResponse } from "@/lib/auth/view-permission.server";
import { requireViewEmployee } from "@/lib/auth/system-view-api.server";
import { NextResponse } from "next/server";
import { requireManager } from "@/app/system/mypage/_lib/submission-server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { emptyInputs, inputsWithPreviousSettings, validInputs, validYearMonth } from "@/app/system/kanri/_lib/kanri-inputs.server";

export const runtime = "nodejs";

export async function GET(_request: Request, context: { params: Promise<{ yearMonth: string }> }) {
  const manager = await requireViewEmployee("system-kanri", "settings", "manager");
  if (!manager) return NextResponse.json({ ok: false }, { status: 403 });
  const { yearMonth } = await context.params;
  if (!validYearMonth(yearMonth)) return NextResponse.json({ ok: false }, { status: 400 });

  const inputResult = await inputsWithPreviousSettings(yearMonth);
  if (inputResult.error) return NextResponse.json({ ok: false, error: "入力値を読み込めませんでした" }, { status: 500 });
  return NextResponse.json({
    ok: true,
    inputs: inputResult.data?.inputs ?? emptyInputs(),
    run: inputResult.data?.run ?? null,
  });
}

export async function PUT(request: Request, context: { params: Promise<{ yearMonth: string }> }) {
  for (const scopeTab of ["settings"]) {
    const viewDenied = await systemViewResponse("system-kanri", scopeTab, true);
    if (viewDenied) return viewDenied;
  }

  const manager = await requireManager();
  if (!manager) return NextResponse.json({ ok: false }, { status: 403 });
  const { yearMonth } = await context.params;
  if (!validYearMonth(yearMonth)) return NextResponse.json({ ok: false }, { status: 400 });
  const body = await request.json().catch(() => null) as { inputs?: unknown } | null;
  if (!validInputs(body?.inputs)) return NextResponse.json({ ok: false, error: "入力値を確認してください" }, { status: 400 });

  const { data, error } = await getSupabaseAdmin().rpc("system_kanri_save_month_inputs", {
    p_month: yearMonth + "-01",
    p_result_run: null,
    p_person: null,
    p_values: {},
    p_portal_inputs: body.inputs,
  });
  if (error) return NextResponse.json({ ok: false, error: "入力値を保存できませんでした" }, { status: 500 });
  if (!data) return NextResponse.json({ ok: false, error: "先にデータを取り込んでください" }, { status: 404 });
  return NextResponse.json({ ok: true, inputs: data.inputs, run: data.run });
}
