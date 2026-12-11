import { expect, it } from "vitest";
import { baseWageOn, createCrewPolicy, type GradeId, type RankId } from ".";
import { calc } from "./seed.test-fixture";

const policy = createCrewPolicy(calc);
const matrix: [GradeId, number, (number | null)[]][] = [
  ["SSSS", .29, [null, null, null, 200, 150, 100]],
  ["SSS", .26, [null, null, 200, 150, 100, 50]],
  ["SS", .23, [null, 200, 150, 100, 50, 0]],
  ["S", .20, [200, 150, 100, 50, 0, -50]],
  ["A", .17, [150, 100, 50, 0, -50, -75]],
  ["B", .15, [100, 50, 0, -50, -75, -100]],
  ["C", .13, [50, 0, -50, -75, -100, -125]],
  ["D", .10, [0, -50, -75, -100, -125, -150]],
  ["E", .099, [-50, -75, -100, -125, -150, -175]],
];
const ranks: [RankId, number][] = [
  ["bronze", 1231], ["silver", 1300], ["gold", 1400], ["platinum", 1600], ["diamond", 1800], ["black", 2000],
];
it.each(matrix.flatMap(([grade, efficiency, amounts]) =>
  ranks.map(([rank, wage], index) => ({ grade, efficiency, rank, wage, adjustment: amounts[index] }))))(
  "$grade × $rank = $adjustment", ({ grade, efficiency, rank, wage, adjustment }) => {
    expect(policy.rankForWage(wage)).toBe(rank);
    expect(policy.closerGrade(efficiency)).toBe(grade);
    expect(policy.applyCloserReview({ wage, efficiency, hours: 60 })).toMatchObject({ grade, adjustment });
  },
);

it.each([
  [1231, .05, 1231, "bronze", "ブロンズの下限 1,231円"],
  [1400, .10, 1400, "gold", "ゴールドの下限 1,400円"],
  [1300, .10, 1250, "bronze", "1,250円"],
  [1300, .05, 1231, "bronze", "下限 1,231円"],
  [1600, .10, 1500, "gold", "1,500円"],
  [1950, .29, 2000, "black", "上限 2,000円"],
])("applies the wage bounds to %i at %f", (wage, efficiency, nextWage, rank, reason) => {
  const result = policy.applyCloserReview({ wage, efficiency, hours: 60 });
  expect(result).toMatchObject({ nextWage, rank });
  expect(result.basis.join(" ")).toContain(reason);
});

it("reviews a short month at the adjusted grade when it still qualifies", () => {
  const result = policy.applyCloserReview({ wage: 1400, efficiency: 12 / 52, hours: 52 });
  expect(result).toMatchObject({ grade: "S", adjustment: 100, nextWage: 1500 });
  expect(result.basis).toContain("稼働 52 時間のため 60 時間で割って査定。");
});

it("keeps the wage when the short month falls below the raise threshold", () => {
  const result = policy.applyCloserReview({ wage: 1231, efficiency: .13, hours: 52 });
  expect(result).toMatchObject({ grade: "D", adjustment: 0, nextWage: 1231 });
  expect(result.basis.join(" ")).toContain("昇給に届かない");
});

it("uses actual hours for a cut and does not convert a disqualified raise into a cut", () => {
  expect(policy.applyCloserReview({ wage: 1600, efficiency: .10, hours: 52 }))
    .toMatchObject({ grade: "D", adjustment: -100, nextWage: 1500 });
  expect(policy.applyCloserReview({ wage: 1400, efficiency: .17, hours: 52 }))
    .toMatchObject({ grade: "C", adjustment: 0, nextWage: 1400 });
});

it("calculates both efficiencies and handles zero hours", () => {
  expect(policy.timeEfficiency(4, 50)).toBe(.08);
  expect(policy.tossEfficiency(4, 50)).toBe(.4);
  expect(policy.timeEfficiency(4, 0)).toBeNull();
  expect(policy.tossEfficiency(4, 0)).toBeNull();
  expect(policy.applyCloserReview({ wage: 1600, efficiency: null, hours: 0 }))
    .toMatchObject({ nextWage: 1600, grade: null, adjustment: null });
});

it("uses the applicable wage in an unordered history for the startup difference", () => {
  const history = [{ effective_from: "2027-01-01", amount: 1500 }, { effective_from: "2026-12-01", amount: 1231 }];
  expect(baseWageOn("2026-11-30", history)).toBeNull();
  expect(baseWageOn("2026-12-31", history)).toBe(1231);
  expect(baseWageOn("2027-01-01", history)).toBe(1500);
  expect(policy.startupIncentive(1231)).toBe(269);
  expect(policy.startupIncentive(1500)).toBe(0);
  expect(policy.startupIncentive(1600)).toBe(0);
  expect(createCrewPolicy({ ...calc, incentives: { ...calc.incentives, startup: { ...calc.incentives.startup, targetWage: 1600 } } })
    .startupIncentive(1231)).toBe(369);
});
