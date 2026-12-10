import { systemViewResponse } from "@/lib/auth/view-permission.server";
import { requireViewEmployee } from "@/lib/auth/system-view-api.server";
import { NextResponse } from "next/server";
import { requireManager } from "@/app/system/mypage/_lib/submission-server";
import { SHUKKIN_GROUPS, type ShukkinGroup } from "@/app/system/forms/shukkin/_lib/shukkin";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { readShukkinMembers } from "@/app/system/forms/shukkin/_lib/members.server";

export const runtime = "nodejs";

type RequestMember = {
  employeeNumber?: unknown;
  groupName?: unknown;
  sortOrder?: unknown;
  active?: unknown;
  displayName?: unknown;
};

function validGroup(value: unknown): value is ShukkinGroup {
  return typeof value === "string" && (SHUKKIN_GROUPS as readonly string[]).includes(value);
}

function normalizeMembers(value: unknown) {
  if (!Array.isArray(value)) return null;
  const rows = value.map((item, index) => {
    const member = item as RequestMember;
    const employeeNumber = String(member.employeeNumber ?? "").trim().padStart(4, "0");
    if (!/^\d{4}$/.test(employeeNumber) || !validGroup(member.groupName)) return null;
    const sortOrder = Number(member.sortOrder ?? (index + 1) * 10);
    return {
      employee_number: employeeNumber,
      group_name: member.groupName,
      sort_order: Number.isFinite(sortOrder) ? sortOrder : (index + 1) * 10,
      active: member.active !== false,
      display_name: typeof member.displayName === "string" && member.displayName.trim() ? member.displayName.trim() : null,
    };
  });
  return rows.every(Boolean) ? rows : null;
}

export async function GET() {
  const staff = await requireViewEmployee("system-forms", "input", "staff");
  if (!staff) return NextResponse.json({ ok: false }, { status: 403 });
  try {
    return NextResponse.json({ ok: true, members: await readShukkinMembers() });
  } catch {
    return NextResponse.json({ ok: false, error: "並びの設定を読み込めませんでした" }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  for (const scopeTab of ["input"]) {
    const viewDenied = await systemViewResponse("system-forms", scopeTab, true);
    if (viewDenied) return viewDenied;
  }

  const manager = await requireManager();
  if (!manager) return NextResponse.json({ ok: false }, { status: 403 });
  const body = await request.json().catch(() => null) as { members?: unknown } | null;
  const rows = normalizeMembers(body?.members);
  if (rows?.length === 0) return NextResponse.json({ ok: false, error: "並びの設定を確認してください" }, { status: 400 });
  if (!rows) return NextResponse.json({ ok: false, error: "並びの設定を確認してください" }, { status: 400 });

  const client = getSupabaseAdmin();
  const activeNumbers = [...new Set(rows.map((row) => row!.employee_number))];
  const { error } = await client
    .from("system_shukkin_member")
    .upsert(rows.map((row) => ({ ...row, updated_by: manager.userId })), { onConflict: "employee_number" });
  if (error) return NextResponse.json({ ok: false, error: "並びの設定を保存できませんでした" }, { status: 500 });
  const { error: inactiveError } = await client
    .from("system_shukkin_member")
    .update({ active: false, updated_by: manager.userId })
    .not("employee_number", "in", `(${activeNumbers.join(",")})`);
  if (inactiveError) return NextResponse.json({ ok: false, error: "並びの設定を保存できませんでした" }, { status: 500 });
  try {
    return NextResponse.json({ ok: true, members: await readShukkinMembers(client) });
  } catch {
    return NextResponse.json({ ok: false, error: "並びの設定を保存できませんでした" }, { status: 500 });
  }
}
