import { assertKotAvailable, fetchKotDailySchedules, kotFetchViaRelay } from "@/app/root/_lib/kot-api";
import type { KotEmployee } from "@/app/root/_types/kot";
import type { KotDailyRow } from "@/app/system/kanri/_lib/kot-daily";
import type { ShukkinMember } from "./shukkin";

type Schedule = {
  employeeKey: string;
  clockInSchedule?: string | null;
  clockOutSchedule?: string | null;
  scheduleTypeName?: string;
  workDayTypeName?: string;
  fulltimeHoliday?: { name?: string } | null;
};

const clockFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});

function toDailyRow(date: string, employee: KotEmployee, schedule: Schedule): KotDailyRow {
  const start = Date.parse(schedule.clockInSchedule ?? "");
  const end = Date.parse(schedule.clockOutSchedule ?? "");
  if ((schedule.clockInSchedule && !Number.isFinite(start)) ||
      (schedule.clockOutSchedule && !Number.isFinite(end))) {
    throw new Error("KING OF TIME の予定時刻を確認できませんでした");
  }
  const holiday = schedule.fulltimeHoliday;
  return {
    employeeCode: employee.code,
    name: [employee.lastName, employee.firstName].filter(Boolean).join(" "),
    employmentKind: employee.employmentType ?? "",
    date,
    workdayKind: holiday?.name || schedule.workDayTypeName || "",
    patternName: schedule.scheduleTypeName ?? "",
    plannedClockIn: !holiday && Number.isFinite(start) ? clockFormatter.format(start) : "",
    plannedClockOut: !holiday && Number.isFinite(end) ? clockFormatter.format(end) : "",
    plannedHours: !holiday && Number.isFinite(start) && Number.isFinite(end) ? (end - start) / 3_600_000 : 0,
    roundedClockIn: "", roundedClockOut: "", clockIn: "", clockOut: "",
    breakHours: 0, actualHours: 0, scheduledHours: 0, lateHours: 0, earlyLeaveHours: 0, varianceHours: 0, payload: {},
  };
}

export async function readShukkinKotSchedule(date: string, members: ShukkinMember[]) {
  if (!members.length) return [];
  assertKotAvailable();
  const deadline = Date.now() + 60_000;
  const employees = await kotFetchViaRelay<KotEmployee[]>(`/employees?date=${date}&includeResigner=true`, 15_000);
  if (!Array.isArray(employees) || !employees.length) throw new Error("KING OF TIME の従業員を確認できませんでした");
  const memberNumbers = new Set(members.map((member) => member.employeeNumber));
  const relevant = employees.filter((employee) => memberNumbers.has(employee.code.trim().padStart(4, "0")));
  const divisions = new Set(relevant.flatMap((employee) => employee.divisionCode ? [employee.divisionCode] : []));
  const byKey = new Map(employees.map((employee) => [employee.key, employee]));
  const rows = new Map<string, KotDailyRow>();
  for (const division of divisions) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error("KING OF TIME の予定を時間内に確認できませんでした");
    const days = await fetchKotDailySchedules(division, date, Math.min(15_000, remaining)) as
      { date: string; dailySchedules: Schedule[] }[];
    if (!Array.isArray(days)) throw new Error("KING OF TIME の予定を確認できませんでした");
    for (const day of days) {
      if (day?.date !== date || !Array.isArray(day.dailySchedules)) {
        throw new Error("KING OF TIME の対象日の予定を確認できませんでした");
      }
      for (const schedule of day.dailySchedules) {
        const employee = byKey.get(schedule.employeeKey);
        if (!employee) throw new Error("KING OF TIME の予定の従業員を確認できませんでした");
        rows.set(employee.code, toDailyRow(date, employee, schedule));
      }
    }
  }
  return [...rows.values()];
}
