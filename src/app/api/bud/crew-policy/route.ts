import { isRoleAtLeast } from "@/app/root/_constants/types";
import { tokyoToday } from "@/app/system/kanri/_lib/kanri-core";
import { BUD_PAYROLL_ESTIMATE_SCOPE } from "@/lib/auth/bud-view-scopes";
import { budViewResponse } from "@/lib/auth/bud-view.server";
import { viewPermissionContext } from "@/lib/auth/view-permission.server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { PolicyData } from "@/lib/bud/crew-policy";

const fail = (error: string, status: number) => Response.json({ error }, { status });
const versionFields = "id,label,effective_month,revised_on,reviser,poster,calc,created_at";
const wageFields = "id,effective_from,amount,note,created_at";

export async function GET() {
  const denied = await budViewResponse(BUD_PAYROLL_ESTIMATE_SCOPE);
  if (denied) return denied;
  const { viewer } = await viewPermissionContext();
  const db = getSupabaseAdmin();
  const [versions, wages] = await Promise.all([
    db.from("bud_crew_policy_versions").select(versionFields).order("effective_month", { ascending: false }),
    db.from("bud_crew_base_wages").select(wageFields).order("effective_from", { ascending: false }),
  ]);
  if (versions.error || wages.error) return fail("人事制度を読み込めませんでした。", 500);
  return Response.json({
    versions: versions.data ?? [], wages: wages.data ?? [], today: tokyoToday(),
    canAdd: isRoleAtLeast(viewer.role, "manager"),
  } satisfies PolicyData, { headers: { "Cache-Control": "private, no-store" } });
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export async function POST(request: Request) {
  const denied = await budViewResponse(BUD_PAYROLL_ESTIMATE_SCOPE);
  if (denied) return denied;
  const { viewer, userId } = await viewPermissionContext();
  if (!isRoleAtLeast(viewer.role, "manager")) return fail("操作する権限がありません。", 403);

  const { effective_from, amount, note } = await request.json().catch(() => null) ?? {};
  if (!validDate(effective_from) || !Number.isInteger(amount) || amount <= 0 ||
    amount > 2147483647 || typeof note !== "string") {
    return fail("適用日と基本時給を確認してください。", 400);
  }
  const { data, error } = await getSupabaseAdmin().from("bud_crew_base_wages")
    .insert({ effective_from, amount, note: note.trim(), created_by: userId }).select(wageFields).single();
  if (error?.code === "23505") return fail("同じ適用日の基本時給が既に登録されています。", 409);
  if (error) return fail("基本時給を保存できませんでした。", 500);
  return Response.json(data, { status: 201 });
}
