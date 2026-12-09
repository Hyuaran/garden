import { requireManager } from "@/app/system/mypage/_lib/submission-server";
import { systemViewResponse } from "@/lib/auth/view-permission.server";
import { parseJstDate } from "@/app/system/_lib/attendance";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { checked, punchRelay } from "@/lib/attendance/kot-punch-push.server";
import { absenceRows } from "@/lib/shift/change";
import { readShiftChanges } from "@/lib/shift/change.server";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
type DailyWorking = {
  employeeKey: string;
  isClosing?: boolean;
  holidaysObtained?: { fulltimeHoliday?: { name?: string } | null } | null;
};
type Day = {
  date: string;
  dailyWorkings?: DailyWorking[];
};

function asDays(result: Day | Day[] | null) {
  return Array.isArray(result) ? result : result ? [result] : [];
}
export async function GET(request: Request) {
  const denied = await systemViewResponse("system-kanri", "kanri", true);
  if (denied) return denied;
  const actor = await requireManager();
  if (!actor)
    return Response.json({ error: "閲覧権限がありません" }, { status: 403 });
  try {
    const date = parseJstDate(
      new URL(request.url).searchParams.get("date"),
    ).date;
    const employees = (await punchRelay(
      { method: "GET", path: "/employees?includeResigner=true" },
      actor.employee_id,
      false,
    )) as { key: string; code: string }[];
    const result = (await punchRelay(
      { method: "GET", path: "/daily-workings/" + date },
      actor.employee_id,
      false,
    )) as Day | Day[] | null;
    // 日を指定した日別勤怠は、配列ではなく 1 日分の形で返る。
    const days = asDays(result);
    if (!days.length || !Array.isArray(employees))
      throw new Error("KING OF TIME の締めを確認できませんでした。");
    const db = getSupabaseAdmin();
    const people =
      checked(
        await db
          .from("root_employees")
          .select("employee_id,kot_employee_id,name"),
      ) || [];
    const rows = days
      .flatMap((day) => day.dailyWorkings || [])
      .map((row) => {
        const code = employees.find(
          (person) => person.key === row.employeeKey,
        )?.code;
        const person = people.find((person) => person.kot_employee_id === code);
        return {
          employeeKey: row.employeeKey,
          name: person?.name || "氏名を確認できません",
          isClosing: row.isClosing === true,
        };
      });
    if (!rows.length) throw new Error("対象日の勤怠がありません。");

    const monthStart = date.slice(0, 7) + "-01";
    const pending = absenceRows(await readShiftChanges([monthStart, date]))
      .filter((row) => row.absence_checked_at === null);
    const workings = new Map([[date, days.flatMap((day) => day.dailyWorkings || [])]]);
    const deadline = Date.now() + 120_000;
    for (const workDate of new Set(pending.map((row) => row.work_date))) {
      if (workings.has(workDate)) continue;
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error("欠勤の入力を時間内に確かめられませんでした。");
      const result = (await punchRelay(
        { method: "GET", path: "/daily-workings/" + workDate },
        actor.employee_id,
        false,
        Math.min(15_000, remaining),
      ).catch(() => {
        throw new Error("KING OF TIME で欠勤の入力を確かめられませんでした。");
      })) as Day | Day[] | null;
      const days = asDays(result);
      if (!days.length) throw new Error("欠勤の入力を確かめられませんでした。");
      workings.set(workDate, days.flatMap((day) => day.dailyWorkings || []));
    }

    const absences = [];
    const checkedAt = new Date().toISOString();
    for (const { id, employee_id, name, work_date, reason } of pending) {
      const code = people.find((person) => person.employee_id === employee_id)?.kot_employee_id;
      const key = code ? employees.find((employee) => employee.code === code)?.key : undefined;
      const holiday = key ? workings.get(work_date)?.find((row) => row.employeeKey === key)
        ?.holidaysObtained?.fulltimeHoliday?.name : undefined;
      const entered = /欠勤|有休/.test(holiday ?? "");
      if (entered) {
        const { error } = await db.from("system_shift_change")
          .update({ absence_checked_at: checkedAt }).eq("id", id).is("absence_checked_at", null);
        if (error) throw new Error("欠勤の確認結果を保存できませんでした。");
      }
      absences.push({ name, work_date, reason, entered });
    }
    return Response.json(
      { date, rows, absences, confirmed: rows.every((row) => row.isClosing) && absences.every((row) => row.entered) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "締めを確かめられませんでした。",
      },
      { status: 400 },
    );
  }
}
