import { monthDays, validateDays, validateDefaultDays, type DefaultOption, type DefaultPattern, type ShiftDay } from "./rules";

export const unavailableShiftChange = "この日は変更できません。";
export const absenceNotice = "管理表のときに KING OF TIME で欠勤の入力が必要です";
export type ChangeStatus = "pending" | "sent" | "failed" | "garden_only";
export type ShiftChange = {
  id: string;
  employee_id: string;
  work_date: string;
  before_kind: "work" | "rest" | "paid";
  before_start: string | null;
  before_end: string | null;
  after_kind: "work" | "rest";
  after_start: string | null;
  after_end: string | null;
  reason: string;
  status: ChangeStatus;
  kot_error: string | null;
  is_team_holiday: boolean;
  needs_absence: boolean;
  absence_checked_at: string | null;
  delayed: boolean;
  created_at: string;
  claim_until: string | null;
};
export type NamedShiftChange = ShiftChange & { name: string };

// 出勤に戻した日を除くため、全変更から最後の行を選んでから絞り込む。
export function absenceRows(rows: NamedShiftChange[]) {
  const latest = new Map<string, NamedShiftChange>();
  for (const row of rows) {
    const key = row.employee_id + "|" + row.work_date;
    const seen = latest.get(key);
    if (!seen || row.created_at > seen.created_at) latest.set(key, row);
  }
  return [...latest.values()].filter(row => row.needs_absence)
    .sort((x, y) => x.work_date.localeCompare(y.work_date) || x.name.localeCompare(y.name, "ja"));
}

export function jstClock(now: Date) {
  return {
    date: now.toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }),
    time: now.toLocaleTimeString("en-GB", { timeZone: "Asia/Tokyo", hour12: false }).slice(0, 5),
  };
}

export function canChangeShift(confirmed: boolean, before: ShiftDay, afterStart?: string | null, now = new Date()) {
  if (!confirmed) return false;
  const { date, time } = jstClock(now);
  const cutoff = (before.start_time ?? afterStart)?.slice(0, 5);
  return before.work_date > date ||
    (before.work_date === date && (!cutoff ? afterStart === undefined : time < cutoff));
}

export function validateChange(
  before: ShiftDay, input: Record<string, unknown>,
  mode: "telema" | "default", pattern: DefaultPattern[], options: DefaultOption[],
) {
  const { kind, start, end, reason } = input;
  if (typeof reason !== "string" || !reason.trim() || reason.length > 200 ||
      /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(reason))
    throw new Error("理由を改行なしで1〜200文字で入力してください。");
  if (kind !== "work" && kind !== "rest")
    throw new Error("出勤か休みを選んでください。");
  if (kind === "work" && (typeof start !== "string" || !start || typeof end !== "string" || !end))
    throw new Error("開始と終了の時刻を入力してください。");
  const row: ShiftDay = {
    work_date: before.work_date,
    day_kind: kind,
    start_time: kind === "work" ? start as string : null,
    end_time: kind === "work" ? end as string : null,
  };
  const month = row.work_date.slice(0, 7);
  // 他の日の変更は受け付けず、既存の本人提出と同じ検証に通す。
  const rows = monthDays(month).map(work_date => work_date === row.work_date ? row :
    { work_date, day_kind: "rest", start_time: null, end_time: null });
  if (mode === "default") validateDefaultDays(month, rows, pattern, false, options);
  else validateDays(month, rows);
  const beforeKind = before.day_kind ?? (before.start_time ? "work" : "rest");
  if (beforeKind === kind && (before.start_time?.slice(0, 5) ?? null) === row.start_time &&
      (before.end_time?.slice(0, 5) ?? (before.start_time && mode === "telema" ? "21:00" : null)) === row.end_time)
    throw new Error("変更がありません。");
  return { kind, start: row.start_time, end: row.end_time ?? null, reason: reason.trim() };
}

export function shiftChangeDate(date: string) {
  const weekday = "日月火水木金土"[new Date(date + "T00:00:00Z").getUTCDay()];
  return Number(date.slice(5, 7)) + "/" + Number(date.slice(8)) + "（" + weekday + "）";
}

export function shiftChangeTime(kind: string | undefined, start: string | null, end?: string | null) {
  if (kind === "paid") return "有給";
  return start ? start.slice(0, 5) + "〜" + (end?.slice(0, 5) ?? "21:00") : "休み";
}

export function kotResumeTime(now = new Date()) {
  const { time } = jstClock(now);
  if (time >= "08:30" && time < "10:00") return "10:00";
  if (time >= "17:30" && time < "18:30") return "18:30";
  return null;
}

export function changeResult(status: ChangeStatus, error: string | null, resume?: string | null) {
  switch (status) {
    case "sent": return "KING OF TIME に反映済み";
    case "failed": return "KING OF TIME に反映できませんでした（" + error + "）";
    case "garden_only": return "KING OF TIME へはまとめて送ります";
    case "pending": return resume ? "停止中のため " + resume + " 以降に反映します" : "KING OF TIME への反映を待っています";
  }
}

export function shiftChangeDialogResult(status: ChangeStatus, error: string | null, resume?: string | null) {
  if (status === "sent") return "KING OF TIME に反映しました。";
  if (status === "failed")
    return "送信しましたが、KING OF TIME に反映できませんでした。理由：" +
      (error || "詳細不明") + "　リーダーに連絡してください。";
  if (status === "pending" && resume) {
    const [hour, minute] = resume.split(":").map(Number);
    return hour + "時" + minute + "分以降に KING OF TIME に反映します。";
  }
  return changeResult(status, error) + "。";
}

export function shiftChangeMessage(row: NamedShiftChange) {
  const plain = (value: string) => value.replaceAll("[", "［").replaceAll("]", "］");
  const result = row.status === "sent"
    ? (row.after_kind === "rest" ? "KING OF TIME の予定を消しました" : "KING OF TIME に反映済み")
    : row.status === "garden_only"
      ? "Garden の確定シフトを変更しました。KING OF TIME へはまとめて送ります"
      : "KING OF TIME に反映できませんでした：" + plain(row.kot_error ?? "");
  return [
    "[info][title]シフト変更のお知らせ[/title]" + plain(row.name.trim().replace(/\s+/g, " ")) + "さん",
    shiftChangeDate(row.work_date),
    shiftChangeTime(row.before_kind, row.before_start, row.before_end) + " → " +
      shiftChangeTime(row.after_kind, row.after_start, row.after_end) + "（" + result + "）" +
      (row.is_team_holiday ? "（テレマの定休日の出勤）" : ""),
    ...(row.needs_absence ? ["※" + absenceNotice] : []),
    "理由：" + plain(row.reason),
    ...(row.delayed ? ["※KING OF TIME停止中期間のため、遅れてお知らせを送信しています"] : []),
  ].join("\n") + "[/info]";
}
