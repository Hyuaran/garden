import { expect, it, vi } from "vitest";
import { checkAttendance, type AttendanceSchedule } from "./attendance-check";
import { readMonthlyAttendance } from "./attendance";

const date = "2026-11-01";
const day = { date, employee_id: "1", name: "試験 花子" };
const time = (clock: string) => `${date}T${clock}+09:00`;
const punch = (code: string, clock: string) => ({ code, time: time(clock) });
const start = { clockInSchedule: time("10:00:00") };
const end = { clockOutSchedule: time("21:00:00") };
const shift = { ...start, ...end };
const normal = [punch("1", "10:00:00"), punch("2", "21:00:00")];

it.each([
  ["遅刻", shift, [punch("1", "10:01:00"), normal[1]], ["遅刻"]],
  ["早退", shift, [normal[0], punch("2", "20:59:59")], ["早退"]],
  ["出勤・退勤の重複", shift, [punch("1", "10:05:00"), punch("2", "20:55:00"), ...normal],
    ["出勤打刻が2回以上", "退勤打刻が2回以上"]],
  ["打刻なし", shift, [], ["シフトありで打刻なし"]],
  ["シフトなし", undefined, normal, ["シフトなしで打刻あり"]],
  ["出勤だけ", shift, [normal[0]], ["退勤打刻なし"]],
  ["退勤だけ", shift, [normal[1]], ["出勤打刻なし"]],
  ["シフト開始だけ", start, normal, ["シフトの終わりが空欄"]],
  ["シフト終了だけ", end, normal, ["シフトの開始が空欄"]],
  ["早い出勤・遅い退勤", shift, [punch("1", "09:59:59"), punch("2", "21:01:00")], []],
  ["秒の切り捨て", shift, [punch("1", "10:00:59"), punch("2", "21:00:01")], []],
  ["全日欠勤", { holidaysObtained: { fulltimeHoliday: { name: "欠勤" } } }, [], []],
] as const)("%s", (_label, schedule, punches, reasons) => {
  expect(checkAttendance(day, schedule, [...punches]).issues.map(issue => issue.reason)).toEqual(reasons);
});

it.each<{ schedule: AttendanceSchedule; hours?: number }>([
  { schedule: { holidaysObtained: { fulltimeHoliday: { name: "有休" } } } },
  { schedule: { ...shift, holidaysObtained: { halfdayHolidays: [{ name: "午前有休" }] } } },
  { schedule: { ...shift, holidaysObtained: { hourHolidays: [{ name: "時間有給", minutes: 90 }] } }, hours: 1.5 },
])("有休を確認事項にせず氏名・日付・分かる時間数を返す %#", ({ schedule, hours }) => {
  expect(checkAttendance(day, schedule, schedule.clockInSchedule ? normal : [])).toEqual({
    issues: [], notice: { ...day, hours },
  });
});

it("片側のシフトと打刻だけの日を保存対象にし、名簿外の打刻は警告にする", async () => {
  const next = "2026-11-02";
  const relay = vi.fn()
    .mockResolvedValueOnce([{ key: "key", code: "code" }, { key: "other", code: "other-code" }])
    .mockResolvedValueOnce([{ date, dailySchedules: [{ employeeKey: "key", ...start }] }])
    .mockResolvedValueOnce([
      { date, dailyWorkings: [{ date, employeeKey: "key", timeRecord: normal }] },
      { date: next, dailyWorkings: [
        { date: next, employeeKey: "key", timeRecord: normal.map(record => ({ ...record, time: record.time.replace(date, next) })) },
        { date: next, employeeKey: "other", timeRecord: [] },
      ] },
    ]);
  const result = await readMonthlyAttendance(date, [{ ...day, kot_employee_id: "code" }], 30, relay);
  expect(result.days).toEqual([]);
  expect(result.warnings).toEqual(["勤怠の社員コードを名簿と突き合わせできません：other-code"]);
  expect(result.issues).toEqual([
    { ...day, shift: "10:00-", clockIn: "10:00", clockOut: "21:00", reason: "シフトの終わりが空欄" },
    { ...day, date: next, shift: "—", clockIn: "10:00", clockOut: "21:00", reason: "シフトなしで打刻あり" },
  ]);
});
