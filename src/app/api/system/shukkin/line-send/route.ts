import { systemViewResponse } from "@/lib/auth/view-permission.server";
import { requireViewEmployee } from "@/lib/auth/system-view-api.server";
import { NextResponse } from "next/server";
import { requireStaff } from "@/app/system/mypage/_lib/submission-server";
import { getLineStaffQuota, pushLineStaff } from "@/lib/line/staff-client";
import { isShukkinLineLinked, loadEmployees, sendShukkinLineBlocks, type SendBlock } from "@/lib/line/shukkin-send.server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function normalizeEmployeeNumber(value: unknown) {
  return String(value ?? "").trim().padStart(4, "0");
}

function normalizeBlocks(value: unknown): SendBlock[] | null {
  if (!Array.isArray(value)) return null;
  const blocks = value.map((item) => {
    const row = item as { shift?: unknown; employeeNumbers?: unknown; message?: unknown };
    const shift = typeof row.shift === "string" ? row.shift.trim() : "";
    const message = typeof row.message === "string" ? row.message : "";
    const employeeNumbers = Array.isArray(row.employeeNumbers)
      ? row.employeeNumbers.map(normalizeEmployeeNumber).filter((number) => /^\d{4}$/.test(number))
      : [];
    if (!shift || !message.trim()) return null;
    return { shift, employeeNumbers: [...new Set(employeeNumbers)], message };
  });
  return blocks.every(Boolean) ? blocks as SendBlock[] : null;
}

function nowIso() {
  return new Date().toISOString();
}

async function ownLineUserId(employeeId: string) {
  const { data, error } = await getSupabaseAdmin()
    .from("root_employees")
    .select("line_user_id,line_link_source")
    .eq("employee_id", employeeId)
    .eq("is_active", true)
    .is("deleted_at", null)
    .maybeSingle<{ line_user_id?: string | null; line_link_source?: string | null }>();
  if (error) throw error;
  return data?.line_link_source === "unfollowed" ? null : data?.line_user_id ?? null;
}

export async function GET(request: Request) {
  const staff = await requireViewEmployee("system-forms", "input", "staff");
  if (!staff) return NextResponse.json({ ok: false }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const neededParam = params.get("needed");
  const needed = Math.max(0, Number(neededParam ?? "0") || 0);
  const employeeNumbers = [...new Set(params.getAll("employeeNumber").map(normalizeEmployeeNumber).filter((number) => /^\d{4}$/.test(number)))];
  const members = employeeNumbers.length > 0 ? [...(await loadEmployees(employeeNumbers)).values()].map((employee) => ({
    employeeNumber: String(employee.employee_number ?? ""),
    name: String(employee.name ?? ""),
    linked: isShukkinLineLinked(employee),
    blocked: employee.line_link_source === "unfollowed",
  })) : [];
  const ownLinked = Boolean(await ownLineUserId(String(staff.employee_id)).catch(() => null));
  const passwordRequired = sendPasswordRequired();
  try {
    const quota = await getLineStaffQuota();
    return NextResponse.json({
      ok: true,
      quota: quota.quota,
      used: quota.used,
      remaining: quota.remaining,
      needed,
      members,
      ownLinked,
      passwordRequired,
    });
  } catch {
    return NextResponse.json({ ok: true, quota: null, used: 0, remaining: null, needed, members, ownLinked, passwordRequired });
  }
}

// 送信パスワード（課金するまでの歯止め・2026-10-14 東海林さん）。環境変数 LINE_STAFF_SEND_PASSWORD が無ければ求めない
function sendPasswordRequired() {
  return Boolean(process.env.LINE_STAFF_SEND_PASSWORD);
}

function sendPasswordMatches(value: unknown) {
  const expected = process.env.LINE_STAFF_SEND_PASSWORD;
  if (!expected) return true;
  return typeof value === "string" && value.trim() === expected;
}

export async function POST(request: Request) {
  for (const scopeTab of ["input"]) {
    const viewDenied = await systemViewResponse("system-forms", scopeTab, true);
    if (viewDenied) return viewDenied;
  }

  const staff = await requireStaff();
  if (!staff) return NextResponse.json({ ok: false }, { status: 403 });
  const body = await request.json().catch(() => null) as { date?: unknown; blocks?: unknown; testOnly?: unknown; password?: unknown } | null;
  const workDate = typeof body?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date) ? body.date : "";
  const blocks = normalizeBlocks(body?.blocks);
  const testOnly = body?.testOnly === true;
  if (!workDate || !blocks || blocks.length === 0) return NextResponse.json({ ok: false, error: "送る内容を確認してください" }, { status: 400 });
  if (!sendPasswordMatches(body?.password)) return NextResponse.json({ ok: false, error: "送信パスワードが違います" }, { status: 403 });

  if (testOnly) {
    const client = getSupabaseAdmin();
    const sentAt = nowIso();
    const sent: Array<{ employeeNumber: string; name: string; shift: string }> = [];
    const failed: Array<{ employeeNumber: string; name: string; shift: string; error: string }> = [];
    const lineUserId = await ownLineUserId(String(staff.employee_id));
    if (!lineUserId) return NextResponse.json({ ok: false, error: "自分の LINE を先に連携してください" }, { status: 400 });
    // 試し送りは 1 通にまとめる（まとまりごとに送ると通数を無駄に使う・2026-10-14 東海林さん）
    const combined = blocks.map((block) => `【${block.shift}】\n${block.message}`).join("\n\n――――――――\n\n");
    try {
      await pushLineStaff([lineUserId], combined);
      sent.push({ employeeNumber: String(staff.employee_number ?? ""), name: String(staff.name ?? ""), shift: "試し送り" });
      await client.from("system_line_staff_message").insert({
        work_date: workDate,
        shift: "試し送り",
        employee_id: String(staff.employee_id),
        employee_number: String(staff.employee_number ?? ""),
        line_user_id: lineUserId,
        message: combined,
        status: "sent",
        sent_by_employee_id: String(staff.employee_id),
        sent_at: sentAt,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failed.push({ employeeNumber: String(staff.employee_number ?? ""), name: String(staff.name ?? ""), shift: "試し送り", error: message });
      await client.from("system_line_staff_message").insert({
        work_date: workDate,
        shift: "試し送り",
        employee_id: String(staff.employee_id),
        employee_number: String(staff.employee_number ?? ""),
        line_user_id: lineUserId,
        message: combined,
        status: "failed",
        error: message,
        sent_by_employee_id: String(staff.employee_id),
        sent_at: sentAt,
      });
    }
    return NextResponse.json({ ok: failed.length === 0, sent, unlinked: [], failed, sentAt });
  }

  const employeeMap = await loadEmployees(blocks.flatMap((block) => block.employeeNumbers));
  return NextResponse.json(await sendShukkinLineBlocks({
    workDate, blocks, employeeMap, actor: String(staff.employee_id),
  }));
}
