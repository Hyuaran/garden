import { describe, expect, it, vi } from "vitest";
import { calc } from "../crew-policy/seed.test-fixture";
import { calculatePerson, compareAporan, skipAporan, type Day, type ImportedPerson, type MonthlyOptions, type State } from ".";
import { readMonthlyAttendance } from "./attendance";

const policy = { ...calc, monthly: {
  reviewRoles: ["クローザー"], dualDemotion: "flag", trainingCompletion: "nextMonthClosingRole",
} satisfies MonthlyOptions };
const december = "2026-12-01";
const person: ImportedPerson = { employee_id: "1", name: "試験 花子", role: "クローザー", telema: 0, credit: 0, kanden: 0, aporan: [] };
const gold: State = {
  rank: "gold", wage: 1400, role: "クローザー", closerCount: 2, closerSince: december,
  lowGold: 0, lowSilver: 0, dualMonths: 0, promotion: false, training: false, trainingHours: 0, trainingCompleted: false,
};
const calculate = (previous: State, points: number, month = december, role = person.role, hours = 60) =>
  calculatePerson({ ...person, telema: points, role }, previous, [{
    employee_id: "1", work_date: month, work_minutes: hours * 60, rounded_minutes: hours * 60,
  }], month, policy, [{ effective_from: december, amount: 1231 }]);

describe("月ごとの状態", () => {
  it("クローザーの昇給と降給を当月に反映し、ゴールドの下限と査定根拠を残す", () => {
    expect(calculate(gold, 12).state.wage).toBe(1500);
    expect(calculate({ ...gold, wage: 1550 }, 0).state.wage).toBe(1450);
    const floor = calculate(gold, 0);
    expect(floor.state.wage).toBe(1400);
    expect(floor.result.basis.join(" ")).toMatch(/段階 E.*本来は.*1,300.*下限.*1,400/);
    expect(calculate(gold, 12, december, "クローザー", 52).result.basis.join(" ")).toContain("60 時間で割って査定");
  });

  it("初回は最初の2か月を除外し4か月目、再任は2か月目に降格する", () => {
    const dates = [december, "2027-01-01", "2027-02-01", "2027-03-01"];
    const first = { ...gold, closerCount: 1 };
    const assessments = dates.map((month, index) => ({
      month, expected: index < 3 ? 1400 : 1300,
    }));
    let previous = first;
    for (const { month, expected } of assessments) {
      const { state, result } = calculate(previous, 0, month);
      expect(state.wage).toBe(expected);
      if (month === december) expect(result.basis.join(" ")).toContain("猶予中");
      previous = state;
    }
    expect(calculate(calculate(gold, 0).state, 0, dates[1]).state.wage).toBe(1300);
    const reset = calculate(calculate(gold, 0).state, 6, dates[1]).state;
    expect(reset.lowGold).toBe(0);
    expect(calculate(reset, 0, dates[2]).state.wage).toBe(1400);
  });

  it("トスの昇格を翌月の役職別に適用する", () => {
    const bronze = { ...gold, role: "トス" as const, rank: "bronze" as const, wage: 1231, closerCount: 0, closerSince: null };
    const decemberResult = calculate(bronze, 2, december, "トス", 150);
    expect(decemberResult.state).toMatchObject({ wage: 1231, promotion: true });
    expect(decemberResult.result.values.marks).toContain("来月 昇格");
    const january = "2027-01-01";
    expect(calculate(decemberResult.state, 0, january, "トス/クローザー").state.wage).toBe(1300);
    expect(calculate(decemberResult.state, 6, january, "クローザー").state).toMatchObject({
      rank: "gold", wage: 1400, closerCount: 1, closerSince: january,
    });
  });

  it("専任を当月降格させ、ブロンズと兼任の確認印を出す", () => {
    const silver = { ...gold, role: "トス" as const, rank: "silver" as const, wage: 1300 };
    const first = calculate(silver, 0, december, "トス");
    const second = calculate(first.state, 0, "2027-01-01", "トス");
    expect(first.state.wage).toBe(1300);
    expect(second.state.wage).toBe(1231);
    expect(calculate(second.state, 0, "2027-02-01", "トス").result.values.marks).toContain("退職の打診の対象（営業が判断）");
    const dual = calculate({ ...silver, role: "トス/クローザー", dualMonths: 2 }, 0, december, "トス/クローザー");
    expect(dual.state.wage).toBe(1300);
    expect(dual.result.values.marks).toContain("トス専任への降格を確認");
  });

  it("研修を日別の基本時給、差額、満了後の時給に分け、翌月の役職でランクを決める", () => {
    const days: Day[] = [{ employee_id: "1", work_date: "2026-12-02", work_minutes: 480, rounded_minutes: 480 }];
    const { state, result } = calculatePerson({ ...person, role: "トス" }, { ...gold, training: true, trainingHours: 116 },
      days, december, policy, [{ effective_from: december, amount: 1231 }, { effective_from: "2026-12-02", amount: 1250 }]);
    expect(result.segments).toMatchObject([{ hours: 4, wage: 1250, incentive: 250 }, { hours: 4, wage: 1300, incentive: 0 }]);
    expect(state).toMatchObject({ trainingHours: 120, training: false, trainingCompleted: true });
    expect(result.values.marks).toContain("研修満了（来月のランクは役職一覧で決定）");
    expect(calculate(state, 0, "2027-01-01", "トス").state.rank).toBe("silver");
  });

  it("アポランの相違項目だけ残し、社員と対象外を除く", () => {
    const aporan = { department: "営業", status: "ゴールド", wage: 1450, hours: 60, points: 6, efficiency: 0.10 };
    const values = { rank: "ゴールド", wage: 1400, hours: 60, points: 6 };
    expect(compareAporan(aporan, values, 0.109)).toEqual([{ label: "時給", sheet: 1450, garden: 1400 }]);
    expect(compareAporan({ ...aporan, status: "社員" }, values, 0)).toEqual([]);
    expect(compareAporan({ ...aporan, status: "対象外" }, values, 0)).toEqual([]);
  });
});

it("スケジュールの勤務時間（出勤予定〜退勤予定−休憩予定）を1回の問い合わせで読み、日別に30分で切り捨てる", async () => {
  const relay = vi.fn(async (path: string) => path.startsWith("/employees") ? [{ key: "key", code: "code" }] :
    path.startsWith("/daily-workings/") ? [] : [
    { date: "2027-02-01", dailySchedules: [{ employeeKey: "key", clockInSchedule: "2027-02-01T10:00+09:00",
      clockOutSchedule: "2027-02-01T21:00+09:00", startEndBreakSchedule: [{ start: "2027-02-01T13:00+09:00", end: "2027-02-01T14:00+09:00" }] }] },
    { date: "2027-02-02", dailySchedules: [{ employeeKey: "key", clockInSchedule: "2027-02-02T18:00+09:00", clockOutSchedule: "2027-02-02T21:20+09:00" }] },
    { date: "2027-02-03", dailySchedules: [{ employeeKey: "key" }] },
  ]);
  const result = await readMonthlyAttendance("2027-02-01", [{ name: "試験", employee_id: "1", kot_employee_id: "code" }], 30, relay);
  expect(relay).toHaveBeenCalledTimes(3);
  expect(relay).toHaveBeenNthCalledWith(2, "/daily-schedules?start=2027-02-01&end=2027-02-28", expect.any(Number));
  expect(relay).toHaveBeenNthCalledWith(3, "/daily-workings/timerecord?start=2027-02-01&end=2027-02-28", expect.any(Number));
  expect(result.days).toEqual([
    { employee_id: "1", work_date: "2027-02-01", work_minutes: 600, rounded_minutes: 600 },
    { employee_id: "1", work_date: "2027-02-02", work_minutes: 200, rounded_minutes: 180 },
    { employee_id: "1", work_date: "2027-02-03", work_minutes: 0, rounded_minutes: 0 },
  ]);
});

it("スケジュールの形が違う月は取り込まない", async () => {
  const relay = vi.fn(async (path: string) => path.startsWith("/employees") ? [] : [{ date: "2027-03-01", dailySchedules: [] }]);
  await expect(readMonthlyAttendance("2027-02-01", [], 30, relay)).rejects.toThrow("スケジュールを確認できませんでした");
});

it("中継の最初の失敗で残りの日を読まない", async () => {
  const relay = vi.fn().mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("timeout"));
  await expect(readMonthlyAttendance(december, [], 30, relay)).rejects.toThrow("timeout");
  expect(relay).toHaveBeenCalledTimes(2);
});

it("アポランで部署が退職の人は計算しない", () => {
  const row = { department: "退職", status: "ゴールド", wage: 1500, points: 0, hours: 0, efficiency: 0 };
  expect(skipAporan(row)).toBe(true);
  expect(skipAporan({ ...row, department: "宮永チーム" })).toBe(false);
  expect(skipAporan({ ...row, department: "宮永チーム", status: "社員" })).toBe(true);
});
