import { expect, it } from "vitest";
import { canChangeShift, shiftChangeMessage, validateChange, type NamedShiftChange } from "./change";

const work = { work_date: "2026-12-18", start_time: "14:00", end_time: "21:00" };
const rest = { ...work, start_time: null, end_time: null };
const jst = (time: string) => new Date("2026-12-18T" + time + "+09:00");
const change = { kind: "work", start: "18:00", end: "21:00", reason: "通院のため" };

it("日本時間で現在の開始前まで、休みから出勤は変更後の開始前まで", () => {
  expect(canChangeShift(true, work, "18:00", jst("13:59"))).toBe(true);
  expect(canChangeShift(true, work, "18:00", jst("14:00"))).toBe(false);
  expect(canChangeShift(true, work, null, jst("14:01"))).toBe(false);
  expect(canChangeShift(true, rest, "18:00", jst("17:59"))).toBe(true);
  expect(canChangeShift(true, rest, "18:00", jst("18:00"))).toBe(false);
});

it("過去と未確定を拒否し、先の確定月を受け付ける", () => {
  expect(canChangeShift(true, { ...work, work_date: "2026-12-17" }, undefined, jst("00:00"))).toBe(false);
  expect(canChangeShift(false, work, undefined, jst("09:00"))).toBe(false);
  expect(canChangeShift(true, { ...work, work_date: "2027-01-02" }, undefined, jst("23:59"))).toBe(true);
});

it("テレマは本人提出と同じ開始と終了を検査", () => {
  expect(validateChange(work, change, "telema", [], [])).toEqual(change);
  expect(() => validateChange(work, { ...change, start: "13:30" }, "telema", [], [])).toThrow("平日14:00");
  expect(validateChange({ ...rest, work_date: "2026-12-19" }, { ...change, start: "10:00" }, "telema", [], []).start).toBe("10:00");
  expect(() => validateChange(work, { ...change, end: "20:00" }, "telema", [], [])).toThrow("終了は21:00");
});

it("既定勤務と平日の登録済み候補だけを受け付ける", () => {
  const pattern = [{ weekday: 5, start_time: "10:30", end_time: "14:30" }];
  const options = [{ label: "出社", start_time: "12:00", end_time: "17:00" }];
  expect(validateChange(rest, { ...change, start: "10:30", end: "14:30" }, "default", pattern, options).start).toBe("10:30");
  expect(validateChange(rest, { ...change, start: "12:00", end: "17:00" }, "default", pattern, options).end).toBe("17:00");
  expect(() => validateChange(rest, change, "default", pattern, options)).toThrow("既定の勤務");
});

it.each([" ", "理由\n理由", "理由\t理由", "理由\u0085理由", "長".repeat(201)])("理由の制限を検査", reason => {
  expect(() => validateChange(work, { ...change, reason }, "telema", [], [])).toThrow("理由を");
});

it("勤務時刻が同じ場合と休みのままの場合は拒否", () => {
  expect(() => validateChange(work, { ...change, start: "14:00" }, "telema", [], [])).toThrow("変更がありません。");
  expect(() => validateChange(rest, { ...change, kind: "rest" }, "telema", [], [])).toThrow("変更がありません。");
});

const message = {
  name: "姓　　名", work_date: work.work_date, before_kind: "work",
  before_start: "14:00", before_end: "21:00", after_kind: "work", after_start: "18:00",
  after_end: "21:00", reason: change.reason, status: "sent", needs_absence: false,
  is_team_holiday: false, delayed: false,
} as NamedShiftChange;

it("出勤時刻の変更を通知する", () => {
  expect(shiftChangeMessage(message)).toBe("[info][title]シフト変更のお知らせ[/title]姓 名さん\n12/18（金）\n14:00〜21:00 → 18:00〜21:00（KING OF TIME に反映済み）\n理由：通院のため[/info]");
});

it("休みは予定の削除と欠勤入力を通知する", () => {
  expect(shiftChangeMessage({ ...message, after_kind: "rest", after_start: null, after_end: null, needs_absence: true }))
    .toContain("休み（KING OF TIME の予定を消しました）\n※管理表のときに KING OF TIME で欠勤の入力が必要です");
});

it("定休日の出勤と後送を通知する", () => {
  const text = shiftChangeMessage({ ...message, is_team_holiday: true, delayed: true });
  expect(text).toContain("（テレマの定休日の出勤）\n");
  expect(text).toMatch(/※KING OF TIME停止中期間のため、遅れてお知らせを送信しています\[\/info\]$/);
});

it("失敗時は理由を通知する", () => {
  expect(shiftChangeMessage({ ...message, status: "failed", kot_error: "打刻があるため変更できません" }))
    .toContain("（KING OF TIME に反映できませんでした：打刻があるため変更できません）");
});

it("未送信月はまとめて送ることを通知する", () => {
  expect(shiftChangeMessage({ ...message, status: "garden_only" }))
    .toContain("（Garden の確定シフトを変更しました。KING OF TIME へはまとめて送ります）");
});
