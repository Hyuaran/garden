export type ReportKind = "weekly" | "monthly";

export type ReportCounts = {
  changes: number;
  absences: number;
  additions: number;
  timeChanges: number;
};

export type ReportPerson = ReportCounts & {
  employeeId: string;
  name: string;
  team: string;
};

export type ChangeReport = { rows: ReportPerson[]; total: ReportCounts };

export const emptyReportText = "この期間のシフト変更はありませんでした。";
const tokyo = { timeZone: "Asia/Tokyo" };

export function tokyoDate(now: Date) {
  return now.toLocaleDateString("sv-SE", tokyo);
}

function calendarDate(date: string) {
  return new Date(date + "T00:00:00Z");
}

export function isReportDate(date: string) {
  const day = calendarDate(date);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(day.getTime()) &&
    day.toISOString().slice(0, 10) === date;
}

export function moveReportDate(date: string, kind: ReportKind, amount: number) {
  const day = calendarDate(date);
  if (kind === "monthly") day.setUTCMonth(day.getUTCMonth() + amount, 1);
  else day.setUTCDate(day.getUTCDate() + amount * 7);
  return day.toISOString().slice(0, 10);
}

export function reportPeriod(date: string, kind: ReportKind) {
  const day = calendarDate(date);
  if (kind === "monthly") day.setUTCDate(1);
  else day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
  const start = day.toISOString().slice(0, 10);
  const next = moveReportDate(start, kind, 1);
  const end = calendarDate(next);
  end.setUTCDate(end.getUTCDate() - 1);
  return { start, next, last: end.toISOString().slice(0, 10) };
}

export function scheduledReportKind(now: Date): ReportKind | undefined {
  const date = tokyoDate(now);
  const hour = Number(now.toLocaleString("en-GB", { ...tokyo, hour: "2-digit", hourCycle: "h23" }));
  if (hour === 10 && calendarDate(date).getUTCDay() === 1) return "weekly";
  if (hour === 21 && date === reportPeriod(date, "monthly").last) return "monthly";
}

export function shortReportDate(date: string) {
  return Number(date.slice(5, 7)) + "/" + Number(date.slice(8));
}
