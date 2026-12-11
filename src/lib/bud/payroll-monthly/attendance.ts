import { monthRange } from "@/app/system/kanri/_lib/kanri-core";
import { roundedMinutes, type Day } from ".";
import { checkAttendance, type AttendanceIssue, type AttendanceNotice, type AttendancePunch, type AttendanceSchedule } from "./attendance-check";

// 給与の稼働時間は KING OF TIME の「スケジュール（予定）の勤務時間」＝出勤予定〜退勤予定から休憩予定を引いた時間。
// 打刻の労働時間ではない（2026-12-11 東海林さん決定。11 月はこの数え方で 17 人ともアポランの稼働時間と一致）。
type Schedule = AttendanceSchedule & {
  employeeKey?: string;
  employeeCode?: string;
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
  const match = (row: { employeeKey?: string; employeeCode?: string }) => {
    const code = byKey.get(String(row.employeeKey)) ?? row.employeeCode;
    const employee = code ? byCode.get(String(code)) : undefined;
    if (!employee) warnings.add(`勤怠の社員コードを名簿と突き合わせできません：${code ?? row.employeeKey}`);
    return employee;
  };
  const days: Day[] = [];
  const query = `start=${start}&end=${end}`;
  const response = await read(`/daily-schedules?${query}`);
  const batches = Array.isArray(response) ? response : [response];
  const personDays = new Map<string, {
    date: string; employee: Roster; schedule?: Schedule; punches: AttendancePunch[];
  }>();
  const dayKey = (employee: Roster, date: string) => `${employee.employee_id}:${date}`;
  for (const batch of batches) {
    if (!batch || typeof batch.date !== "string" || batch.date < start || batch.date > end || !Array.isArray(batch.dailySchedules)) {
      throw new Error("KING OF TIME のスケジュールを確認できませんでした。");
    }
    const date = batch.date as string;
    for (const row of batch.dailySchedules as Schedule[]) {
      const employee = match(row);
      if (!employee) continue;
      const key = dayKey(employee, date);
      if (personDays.has(key)) throw new Error(`${date} のスケジュールが重複しています：${employee.name}`);
      personDays.set(key, { date, employee, schedule: row, punches: [] });
      // 片側だけのシフトからは勤務時間を作らず、確認事項として保存する。
      if (Boolean(row.clockInSchedule) !== Boolean(row.clockOutSchedule)) continue;
      const minutes = scheduleMinutes(row);
      if (!Number.isInteger(minutes) || minutes < 0) {
        throw new Error(`${date} のスケジュールの勤務時間を確認できません：${employee.name}`);
      }
      days.push({ employee_id: employee.employee_id, work_date: date,
        work_minutes: minutes, rounded_minutes: roundedMinutes(minutes, unit) });
    }
  }
  const records = await read(`/daily-workings/timerecord?${query}`);
  const recordError = "KING OF TIME の打刻を確認できませんでした。";
  if (!Array.isArray(records)) throw new Error(recordError);
  for (const batch of records) {
    if (!batch || typeof batch.date !== "string" || batch.date < start || batch.date > end || !Array.isArray(batch.dailyWorkings)) {
      throw new Error(recordError);
    }
    const date = batch.date as string;
    for (const row of batch.dailyWorkings) {
      if (!row || (row.date != null && row.date !== date)) throw new Error(recordError);
      const employee = match(row);
      if (!employee) continue;
      const punches = row.timeRecord ?? [];
      if (!Array.isArray(punches)) throw new Error(recordError);
      const key = dayKey(employee, date);
      const day = personDays.get(key) ?? { date, employee, punches: [] };
      for (const punch of punches) {
        if (!punch || typeof punch.code !== "string") throw new Error(recordError);
        if (punch.code === "1" || punch.code === "2") {
          if (typeof punch.time !== "string") throw new Error(recordError);
          day.punches.push(punch);
        }
      }
      personDays.set(key, day);
    }
  }
  const issues: AttendanceIssue[] = [];
  const notices: AttendanceNotice[] = [];
  for (const { date, employee, schedule, punches } of personDays.values()) {
    const checked = checkAttendance({ employee_id: employee.employee_id, name: employee.name, date }, schedule, punches);
    issues.push(...checked.issues);
    if (checked.notice) notices.push(checked.notice);
  }
  if (!days.length && !issues.length) throw new Error("名簿と突き合わせできる勤怠がありません。");
  return { days, warnings: [...warnings], issues, notices };
}
