import { requireViewEmployee } from "@/lib/auth/system-view-api.server";
import { NextResponse } from "next/server";
import { budViewResponse } from "@/lib/auth/bud-view.server";
import { BUD_PAYROLL_ESTIMATE_SCOPE } from "@/lib/auth/bud-view-scopes";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const query = new URL(request.url).searchParams;
  const sheet = query.get("sheet") ?? "kanri";
  const exportStatus = sheet === "payroll" && query.get("view") === "kanri-export";
  if (sheet === "payroll" && !exportStatus) {
    const denied = await budViewResponse(BUD_PAYROLL_ESTIMATE_SCOPE);
    if (denied) return denied;
  } else if (!await requireViewEmployee("system-kanri", exportStatus ? "" : sheet, "manager")) {
    return NextResponse.json({ ok: false }, { status: 403 });
  }
  const { id } = await context.params;
  const { data, error } = await getSupabaseAdmin()
    .from("system_kanri_result")
    .select(exportStatus ? "run_id" : "run_id,sheet,grid,calculated_at")
    .eq("run_id", id)
    .eq("sheet", sheet)
    .maybeSingle();
  if (error) return NextResponse.json({ ok: false, error: "計算結果を読み込めませんでした" }, { status: 500 });
  if (!data) return NextResponse.json({ ok: false, error: "計算結果が見つかりません" }, { status: 404 });
  return NextResponse.json(exportStatus ? { ok: true } : { ok: true, result: data });
}
