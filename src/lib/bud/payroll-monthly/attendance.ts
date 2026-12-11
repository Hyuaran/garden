import { monthRange } from "@/app/system/kanri/_lib/kanri-core";
import { roundedMinutes, type Day } from ".";

// 給与の稼働時間は KING OF TIME の「スケジュール（予定）の勤務時間」＝出勤予定〜退勤予定から休憩予定を引いた時間。
// 打刻の労働時間ではない（2026-12-11 東海林さん決定。11 月はこの数え方で 17 人ともアポランの稼働時間と一致）。
type Schedule = {
  employeeKey?: string;
  employeeCode?: string;
  clockInSchedule?: string;
  clockOutSchedule?: string;
  startEndBreakSchedule?: { start?: string; end?: string }[];
};
const span = (from?: string, to?: string) => {
  const minutes = (Date.parse(to ?? "") - Date.parse(from ?? "")) / 60_000;
  return Number.isFinite(minutes) ? minutes : NaN;
};
const scheduleMinutes = (row: Schedule) => {
  if (!row.clockInSchedule && !row.clockOutSchedule) return 0;
  const breaks = (row.startEndBreakSchedule ?? []).reduce((sum, item) => sum + span(item.start, item.end), 0);
  return span(row.clockInSchedule, row.clockOutSchedule) - breaks;
};
type Roster = { employee_id: string; name: string; kot_employee_id: string | null };

export async function readMonthlyAttendance(month: string, people: Roster[], unit: number,
  relay: (path: string, timeout: number) => Promise<unknown>) {
  const { start, end } = monthRange(month);
  const deadline = Date.now() + 240_000;
  const read = (path: string) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("KING OF TIME の勤怠を時間内に取り込めませんでした。");
    return relay(path, Math.min(15_000, remaining));
  };
  const employees = await read("/employees?includeResigner=true");
  if (!Array.isArray(employees)) throw new Error("KING OF TIME の名簿を確認できませんでした。");
  const byKey = new Map<string, string>(employees.map(row => [String(row.key), String(row.code)]));
  const byCode = new Map<string, Roster>();
  for (const row of people) if (row.kot_employee_id) {
    if (byCode.has(row.kot_employee_id)) throw new Error("名簿の KING OF TIME 社員コードが重複しています。");
    byCode.set(row.kot_employee_id, row);
  }
  const warnings = new Set<string>();
  const days: Day[] = [];
  const response = await read(`/daily-schedules?start=${start}&end=${end}`);
  const batches = Array.isArray(response) ? response : [response];
  const seen = new Set<string>();
  for (const batch of batches) {
    if (!batch || typeof batch.date !== "string" || batch.date < start || batch.date > end || !Array.isArray(batch.dailySchedules)) {
      throw new Error("KING OF TIME のスケジュールを確認できませんでした。");
    }
    const date = batch.date as string;
    for (const row of batch.dailySchedules as Schedule[]) {
      const code = byKey.get(String(row.employeeKey)) ?? row.employeeCode;
      const employee = code ? byCode.get(String(code)) : undefined;
      if (!employee) {
        warnings.add(`勤怠の社員コードを名簿と突き合わせできません：${code ?? row.employeeKey}`);
        continue;
      }
      if (seen.has(employee.employee_id + date)) throw new Error(`${date} のスケジュールが重複しています：${employee.name}`);
      seen.add(employee.employee_id + date);
      const minutes = scheduleMinutes(row);
      if (!Number.isInteger(minutes) || minutes < 0) {
        throw new Error(`${date} のスケジュールの勤務時間を確認できません：${employee.name}`);
      }
      days.push({ employee_id: employee.employee_id, work_date: date,
        work_minutes: minutes, rounded_minutes: roundedMinutes(minutes, unit) });
    }
  }
  if (!days.length) throw new Error("名簿と突き合わせできる勤怠がありません。");
  return { days, warnings: [...warnings] };
}
