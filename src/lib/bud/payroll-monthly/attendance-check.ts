type Holiday = { name?: string; hours?: number; minutes?: number; start?: string; end?: string };
export type AttendanceSchedule = {
  clockInSchedule?: string;
  clockOutSchedule?: string;
  holidaysObtained?: {
    fulltimeHoliday?: Holiday | null;
    halfdayHolidays?: Holiday[] | null;
    hourHolidays?: Holiday[] | null;
  } | null;
};
export type AttendancePunch = { code: string; time: string };
type PersonDay = { employee_id: string; name: string; date: string };
export type AttendanceIssue = PersonDay & { shift: string; clockIn: string; clockOut: string; reason: string };
export type AttendanceNotice = PersonDay & { hours?: number };

export const attendanceIssueMessage = (count: number) =>
  `勤怠に確認が必要なところが ${count} 件あります。KING OF TIME を直してから［勤怠を取り込む］をやり直してください。`;

const minute = (time: string) => {
  const value = Math.floor(Date.parse(time) / 60_000);
  if (!Number.isFinite(value)) throw new Error("KING OF TIME の勤怠の時刻を確認できませんでした。");
  return value;
};
const timeLabel = (value: number) => new Date((value + 9 * 60) * 60_000).toISOString().slice(11, 16);

export function checkAttendance(day: PersonDay, schedule: AttendanceSchedule | undefined, punches: AttendancePunch[]) {
  const start = schedule?.clockInSchedule ? minute(schedule.clockInSchedule) : undefined;
  const end = schedule?.clockOutSchedule ? minute(schedule.clockOutSchedule) : undefined;
  const arrivals: number[] = [];
  const departures: number[] = [];
  for (const punch of punches) {
    if (punch.code === "1") arrivals.push(minute(punch.time));
    if (punch.code === "2") departures.push(minute(punch.time));
  }
  const first = arrivals.length ? Math.min(...arrivals) : undefined;
  const last = departures.length ? Math.max(...departures) : undefined;
  const reasons: string[] = [];
  if (start !== undefined || end !== undefined) {
    if (start === undefined) reasons.push("シフトの開始が空欄");
    if (end === undefined) reasons.push("シフトの終わりが空欄");
    if (first === undefined && last === undefined) reasons.push("シフトありで打刻なし");
  } else if (first !== undefined || last !== undefined) {
    reasons.push("シフトなしで打刻あり");
  }
  if (first !== undefined && last === undefined) reasons.push("退勤打刻なし");
  if (last !== undefined && first === undefined) reasons.push("出勤打刻なし");
  if (arrivals.length > 1) reasons.push("出勤打刻が2回以上");
  if (departures.length > 1) reasons.push("退勤打刻が2回以上");
  if (start !== undefined && first !== undefined && first > start) reasons.push("遅刻");
  if (end !== undefined && last !== undefined && last < end) reasons.push("早退");
  const issues: AttendanceIssue[] = reasons.map(reason => ({
    ...day, reason,
    shift: start === undefined && end === undefined ? "—" :
      `${start === undefined ? "" : timeLabel(start)}-${end === undefined ? "" : timeLabel(end)}`,
    clockIn: first === undefined ? "—" : timeLabel(first),
    clockOut: last === undefined ? "—" : timeLabel(last),
  }));

  const holidays = schedule?.holidaysObtained;
  const paid = [holidays?.fulltimeHoliday, ...(holidays?.halfdayHolidays ?? []), ...(holidays?.hourHolidays ?? [])]
    .filter(holiday => holiday?.name?.includes("有休") || holiday?.name?.includes("有給"));
  const durations = paid.map(holiday => {
    if (holiday?.hours != null) return holiday.hours;
    if (holiday?.minutes != null) return holiday.minutes / 60;
    if (holiday?.start && holiday.end) return (Date.parse(holiday.end) - Date.parse(holiday.start)) / 3_600_000;
    return undefined;
  });
  const notice: AttendanceNotice | undefined = paid.length ? {
    ...day,
    hours: durations.every(hours => typeof hours === "number" && Number.isFinite(hours) && hours > 0)
      ? durations.reduce<number>((total, hours) => total + (hours ?? 0), 0) : undefined,
  } : undefined;
  return { issues, notice };
}
