import { monthRange } from "@/app/system/kanri/_lib/kanri-core";
import type { KotDailyWorking } from "@/app/root/_types/kot";
import { roundedMinutes, type Day } from ".";

type Working = Pick<KotDailyWorking, "employeeKey" | "employeeCode" | "workMinutes"> & {
  totalWorkMinutes?: number;
  workingMinutes?: number;
  totalWorkingMinutes?: number;
  currentWorkingTime?: number;
  // KING OF TIME の日別勤怠の実際の項目（分）。労働分＝所定＋所定外。
  // 残業（overtime）は所定・所定外と重なる別の切り口なので足さない（足すと 11 月の南薗さんが 298h になりアポランの 226h と合わない）。
  assigned?: number;
  unassigned?: number;
};
const kotMinutes = (row: Working) =>
  [row.assigned, row.unassigned].some(value => typeof value === "number")
    ? (row.assigned ?? 0) + (row.unassigned ?? 0) : undefined;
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
  for (let day = 1; day <= Number(end.slice(-2)); day++) {
    const date = start.slice(0, 8) + String(day).padStart(2, "0");
    const response = await read("/daily-workings/" + date);
    const batches = Array.isArray(response) ? response : [response];
    const seen = new Set<string>();
    for (const batch of batches) {
      if (!batch || batch.date !== date || !Array.isArray(batch.dailyWorkings)) {
        throw new Error(`KING OF TIME の ${date} の日別勤怠を確認できませんでした。`);
      }
      for (const row of batch.dailyWorkings as Working[]) {
        const code = byKey.get(String(row.employeeKey)) ?? row.employeeCode;
        const employee = code ? byCode.get(String(code)) : undefined;
        if (!employee) {
          warnings.add(`勤怠の社員コードを名簿と突き合わせできません：${code ?? row.employeeKey}`);
          continue;
        }
        if (seen.has(employee.employee_id)) throw new Error(`${date} の勤怠が重複しています：${employee.name}`);
        seen.add(employee.employee_id);
        const minutes = row.workMinutes ?? kotMinutes(row) ?? row.totalWorkMinutes ?? row.workingMinutes ?? row.totalWorkingMinutes ?? row.currentWorkingTime ?? 0;
        if (typeof minutes !== "number" || !Number.isInteger(minutes) || minutes < 0) {
          throw new Error(`${date} の労働分を確認できません：${employee.name}`);
        }
        days.push({ employee_id: employee.employee_id, work_date: date,
          work_minutes: minutes, rounded_minutes: roundedMinutes(minutes, unit) });
      }
    }
  }
  if (!days.length) throw new Error("名簿と突き合わせできる勤怠がありません。");
  return { days, warnings: [...warnings] };
}
