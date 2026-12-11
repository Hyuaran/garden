import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { AUTO_NOTICE_TEAMS, claimNotice, sendShiftChatwork } from "./auto-notice.server";
import type { ShiftChange } from "./change";
import {
  emptyReportText, moveReportDate, reportPeriod, shortReportDate, tokyoDate,
  type ChangeReport, type ReportCounts, type ReportKind, type ReportPerson,
} from "./change-report";

type ReportChange = Pick<ShiftChange, "employee_id" | "before_kind" | "after_kind">;

const zeroCounts = (): ReportCounts => ({ changes: 0, absences: 0, additions: 0, timeChanges: 0 });

function countChange(counts: ReportCounts, row: ReportChange) {
  counts.changes++;
  if (row.before_kind === "work" && row.after_kind === "rest") counts.absences++;
  if (row.before_kind === "rest" && row.after_kind === "work") counts.additions++;
  if (row.before_kind === "work" && row.after_kind === "work") counts.timeChanges++;
}

function teamOrder(team: string) {
  const index = AUTO_NOTICE_TEAMS.indexOf(team);
  return index >= 0 ? index : AUTO_NOTICE_TEAMS.length + Number(team === "その他");
}

export async function readChangeReport(
  period: ReturnType<typeof reportPeriod>, through?: Date,
): Promise<ChangeReport> {
  const db = getSupabaseAdmin();
  const counts = new Map<string, ReportCounts>();
  const total = zeroCounts();
  for (let offset = 0; ; offset += 1000) {
    const query = db.from("system_shift_change")
      .select("employee_id,before_kind,after_kind")
      .eq("is_team_holiday", false).neq("status", "failed")
      .gte("created_at", period.start + "T00:00:00+09:00")
      .lt("created_at", period.next + "T00:00:00+09:00");
    if (through) query.lte("created_at", through.toISOString());
    const result = await query.order("created_at").order("id").range(offset, offset + 999);
    if (result.error) throw result.error;
    const page = (result.data ?? []) as ReportChange[];
    for (const row of page) {
      const personCounts = counts.get(row.employee_id) ?? zeroCounts();
      countChange(personCounts, row);
      counts.set(row.employee_id, personCounts);
      countChange(total, row);
    }
    if (page.length < 1000) break;
  }
  const employees = new Map<string, { name: string; current_team: string | null }>();
  const ids = [...counts.keys()];
  for (let offset = 0; offset < ids.length; offset += 100) {
    const result = await db.from("root_employees_with_team")
      .select("employee_id,name,current_team").in("employee_id", ids.slice(offset, offset + 100));
    if (result.error) throw result.error;
    for (const employee of result.data ?? []) employees.set(employee.employee_id, employee);
  }
  const rows: ReportPerson[] = [...counts].map(([employeeId, personCounts]) => {
    const employee = employees.get(employeeId);
    return {
      employeeId,
      name: employee?.name.trim().split(/[\s　]+/).join(" ") || employeeId,
      team: employee?.current_team?.trim() || "その他",
      ...personCounts,
    };
  });
  rows.sort((a, b) =>
    teamOrder(a.team) - teamOrder(b.team) || a.team.localeCompare(b.team, "ja") ||
    b.changes - a.changes || a.name.localeCompare(b.name, "ja") ||
    a.employeeId.localeCompare(b.employeeId));
  return { rows, total };
}

function signed(count: number) {
  return count > 0 ? "+" + count : count < 0 ? "−" + Math.abs(count) : "0";
}

export function changeReportText(label: string, report: ChangeReport, previous?: ReportCounts) {
  const lines: string[] = [];
  let team = "";
  for (const row of report.rows) {
    if (team !== row.team) {
      team = row.team;
      lines.push(`＜${team}＞`);
    }
    const details = [
      row.absences && `欠勤 ${row.absences}`,
      row.additions && `出勤を追加 ${row.additions}`,
      row.timeChanges && `時間の変更 ${row.timeChanges}`,
    ].filter(Boolean).join("・");
    lines.push(`${row.name}　変更 ${row.changes}回${details ? `（${details}）` : ""}`);
  }
  const { changes, absences } = report.total;
  lines.push(lines.length ? `合計：変更 ${changes}回・欠勤 ${absences}回` : emptyReportText);
  if (previous) {
    lines.push(`前の月と比べて：変更 ${signed(changes - previous.changes)}回・欠勤 ${signed(absences - previous.absences)}回`);
  }
  return `[info][title]シフト変更・欠勤の集計（${label}）[/title]${lines.join("\n")}[/info]`;
}

function monthClose(period: ReturnType<typeof reportPeriod>) {
  return new Date(period.last + "T21:00:00+09:00");
}

export async function runShiftChangeReport({ kind, now, dryRun, test }: {
  kind: ReportKind; now: Date; dryRun: boolean; test: boolean;
}) {
  const date = tokyoDate(now);
  const monthly = kind === "monthly";
  const period = reportPeriod(monthly ? date : moveReportDate(date, kind, -1), kind);
  const prior = reportPeriod(moveReportDate(period.start, "monthly", -1), "monthly");
  const cutoff = monthly && now > monthClose(period) ? monthClose(period) : now;
  const [report, previous] = await Promise.all([
    readChangeReport(period, monthly ? cutoff : undefined),
    monthly ? readChangeReport(prior, monthClose(prior)) : undefined,
  ]);
  const label = monthly
    ? `${period.start.slice(0, 4)}年${Number(period.start.slice(5, 7))}月`
    : `${shortReportDate(period.start)}〜${shortReportDate(period.last)}`;
  const chatworkText = changeReportText(label, report, previous?.total);
  if (dryRun) return { kind, chatworkText, dryRun: true };

  const key = `report/${period.start}${test ? "/test" : ""}`;
  const shift = monthly ? "shift_change_report_monthly" : "shift_change_report_weekly";
  if (!await claimNotice(key, period.start.slice(0, 7), shift)) return { kind, skipped: true };
  await sendShiftChatwork(chatworkText, test ? "433894375" : undefined);
  return { kind, sent: true };
}
