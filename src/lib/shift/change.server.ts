import "server-only";
import { ChatworkClient } from "@/lib/chatwork";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { readDefaultOptions, readDefaultPatterns } from "./defaults.server";
import { pushKotShiftChange, publicError } from "./kot-push.server";
import {
  canChangeShift, kotResumeTime, shiftChangeMessage, unavailableShiftChange, validateChange,
  type NamedShiftChange, type ShiftChange,
} from "./change";
import { monthDays, type ShiftDay } from "./rules";

const db = getSupabaseAdmin;
function check(result: { error: unknown }) {
  if (result.error) throw new Error("シフトの変更を保存・取得できませんでした。");
}

async function notify(row: ShiftChange, name: string) {
  const room = process.env.SHIFT_CHANGE_CHATWORK_ROOM_ID || process.env.CHATWORK_DEV_ROOM_ID || "433894375";
  let error: string | null = null;
  try {
    await new ChatworkClient(process.env.CHATWORK_API_TOKEN ?? "", {
      fetchImpl: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15_000) }),
    }).sendMessage(room, shiftChangeMessage({ ...row, name }));
  } catch {
    error = "Chatwork に知らせを送信できませんでした。";
  }
  check(await db().from("system_shift_change").update({
    chatwork_error: error,
    chatwork_sent_at: error ? null : new Date().toISOString(),
  }).eq("id", row.id));
}

export async function deliverShiftChange(row: ShiftChange, delayed: boolean) {
  if (kotResumeTime()) return row;
  const claim = await db().rpc("claim_shift_change", { p_id: row.id });
  check(claim);
  const claimed = claim.data as ShiftChange | null;
  if (!claimed?.id || !claimed.claim_until) return row;
  const [person, current, latest] = await Promise.all([
    db().from("root_employees").select("name,kot_employee_id").eq("employee_id", row.employee_id).single(),
    db().from("system_shift_confirmed").select("updated_at")
      .eq("employee_id", row.employee_id).eq("work_date", row.work_date).maybeSingle(),
    db().from("system_shift_change").select("created_at")
      .eq("employee_id", row.employee_id).eq("work_date", row.work_date)
      .order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  [person, current, latest].forEach(check);
  let error: string | null = null;
  try {
    if (!current.data || current.data.updated_at !== latest.data?.created_at)
      throw new Error("確定シフトが更新されたため、この変更を送信できませんでした。");
    await pushKotShiftChange(claimed, person.data?.kot_employee_id ?? null);
  } catch (cause) {
    if (kotResumeTime() && cause instanceof Error && /予定を受け付けていません|止まっている時間です/.test(cause.message)) {
      check(await db().from("system_shift_change").update({ claim_until: null })
        .eq("id", row.id).eq("claim_until", claimed.claim_until));
      return row;
    }
    error = cause instanceof Error && /relay_timeout|タイムアウト/.test(cause.message)
      ? "KING OF TIME から応答がありません。"
      : publicError(cause);
  }
  const result = await db().rpc("finish_shift_change", {
    p_id: row.id, p_claim: claimed.claim_until, p_error: error,
    p_delayed: delayed && Boolean(kotResumeTime(new Date(row.created_at))),
  });
  check(result);
  const saved = result.data as ShiftChange | null;
  if (saved?.id) await notify(saved, person.data?.name || row.employee_id);
  return saved?.id ? saved : row;
}

export async function submitShiftChange(employeeId: string, input: Record<string, unknown>) {
  const { employees } = await import("./service.server");
  const date = input.work_date;
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !monthDays(date.slice(0, 7)).includes(date))
    throw new Error(unavailableShiftChange);
  const [people, month, confirmed] = await Promise.all([
    employees(),
    db().from("system_shift_month").select("year_month").eq("year_month", date.slice(0, 7)).maybeSingle(),
    db().from("system_shift_confirmed").select("work_date,day_kind,start_time,end_time,updated_at")
      .eq("employee_id", employeeId).eq("work_date", date).maybeSingle(),
  ]);
  [month, confirmed].forEach(check);
  const person = people.find(employee => employee.employee_id === employeeId);
  const before = confirmed.data as (ShiftDay & { updated_at: string }) | null;
  if (!person || !before || !canChangeShift(Boolean(month.data), before))
    throw new Error(unavailableShiftChange);
  if (input.expected !== before.updated_at)
    throw new Error("シフトが更新されました。画面を開き直してください。");
  const mode = person.shift_mode;
  const [pattern, options] = mode === "default"
    ? await Promise.all([readDefaultPatterns(employeeId), readDefaultOptions(employeeId)])
    : [[], []];
  const change = validateChange(before, input, mode, pattern, options);
  if (!canChangeShift(true, before, change.start)) throw new Error(unavailableShiftChange);
  const result = await db().rpc("save_shift_change", {
    p_employee: employeeId, p_date: date, p_expected: before.updated_at, p_kind: change.kind,
    p_start: change.start, p_end: change.end, p_reason: change.reason, p_telema: mode === "telema",
  });
  if (result.error && [unavailableShiftChange, "変更がありません。", "シフトが更新されました。画面を開き直してください。"]
    .includes(result.error.message)) throw new Error(result.error.message);
  check(result);
  const saved = result.data as ShiftChange;
  if (saved.status === "garden_only") await notify(saved, person.name);
  const row = saved.status === "pending" ? await deliverShiftChange(saved, false) : saved;
  return {
    status: row.status, kot_error: row.kot_error, resume: kotResumeTime(),
    row: { work_date: row.work_date, day_kind: row.after_kind, start_time: row.after_start,
      end_time: row.after_end, updated_at: row.created_at },
  };
}

export async function sendPendingShiftChanges() {
  const deadline = Date.now() + 240_000;
  const result = await db().from("system_shift_change").select("*").eq("status", "pending")
    .order("created_at").order("id").limit(1000);
  check(result);
  let sent = 0;
  let failed = 0;
  for (const row of (result.data ?? []) as ShiftChange[]) {
    if (Date.now() + 50_000 >= deadline || kotResumeTime()) break;
    const change = await deliverShiftChange(row, true);
    if (change.status === "sent") sent++;
    if (change.status === "failed") {
      failed++;
      if (/応答がありません|到達できませんでした|中継が止まっています|中継の係が古い/.test(change.kot_error ?? "")) break;
    }
  }
  return { sent, failed };
}

export async function readShiftChanges(days: string[]): Promise<NamedShiftChange[]> {
  const rows: NamedShiftChange[] = [];
  for (let offset = 0; ; offset += 1000) {
    const result = await db().from("system_shift_change").select("*,root_employees(name)")
      .gte("work_date", days[0]).lte("work_date", days.at(-1)!)
      .order("created_at", { ascending: false }).order("id").range(offset, offset + 999);
    check(result);
    const page = (result.data ?? []) as unknown as (ShiftChange & { root_employees: { name: string } | null })[];
    rows.push(...page.map(({ root_employees, ...row }) => ({ ...row, name: root_employees?.name || row.employee_id })));
    if (page.length < 1000) return rows;
  }
}
