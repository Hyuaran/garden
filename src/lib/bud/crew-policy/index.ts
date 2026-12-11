export type RankId = "bronze" | "silver" | "gold" | "platinum" | "diamond" | "black";
export type GradeId = "SSSS" | "SSS" | "SS" | "S" | "A" | "B" | "C" | "D" | "E";

export type PolicyCalc = {
  ranks: { id: RankId; label: string; min: number; max: number; reviewFloor?: number }[];
  closer: {
    minHours: number; minWage: number; maxWage: number;
    grades: { id: GradeId; min: number | null; adjustments: Record<RankId, number | null> }[];
    goldDemotion: { belowEfficiency: number; months: number; firstGraceMonths: number; repeatGraceMonths: number; nextRank: RankId; effective: "decisionMonth" };
  };
  toss: {
    pointsPerSale: number; fixedWages: Record<"bronze" | "silver", number>; efficiency: number; sales: number;
    promotion: { effective: "nextMonth"; rankByClosingRole: { dual: RankId; closer: RankId } };
    demotion: { effective: "decisionMonth"; exclusiveMonths: number; exclusiveNextRank: RankId; dualGraceMonths: number; dualStartMonth: number; dualNextRole: "toss"; dualNextRank: RankId; bronzeAction: "flagForSales" };
  };
  incentives: {
    tossPerSale: number; closerPoints: [number, number][]; cancellation: [number, number][];
    presidentAwards: number[];
    referral: { amount: number; payAfterMonths: number; payAtMonthEnd: boolean; reducedAmount: number; pointsFactor: number };
    startup: { hours: number; targetWage: number; remainderWage: number };
  };
  attendanceMinutes: number;
};

export type PolicyPoster = {
  title: string; edition: string; monthLabel: string; revisedLabel: string; revisedDate: string; reviser: string;
  reviewTitle: string; gradeLabel: string; efficiencyLabel: string;
  groups: { label: string; span: number }[]; wageLabels: string[];
  notes: string[]; redNotes: string[]; contract: string[]; startup: string[];
  toss: string[]; tossNotes: string[]; closer: string[]; closerNotes: string[];
  referral: string[]; referralNotes: string[]; referralImage: string;
};

export type PolicyVersion = {
  id: string; label: string; effective_month: string; revised_on: string; reviser: string;
  created_at: string; poster: PolicyPoster; calc: PolicyCalc;
};
export type BaseWage = { effective_from: string; amount: number };
export type BaseWageRecord = BaseWage & { id: string; note: string; created_at: string };
export type PolicyData = { versions: PolicyVersion[]; wages: BaseWageRecord[]; today: string; canAdd: boolean };

export function policyVersionOn(versions: PolicyVersion[], date: string) {
  return versions.reduce<PolicyVersion | null>((latest, version) =>
    version.effective_month <= date && (!latest || latest.effective_month < version.effective_month)
      ? version : latest, null);
}

export function baseWageOn(date: string, history: readonly BaseWage[]) {
  return history.reduce<BaseWage | null>((latest, wage) =>
    wage.effective_from <= date && (!latest || latest.effective_from < wage.effective_from)
      ? wage : latest, null)?.amount ?? null;
}

export const yen = (amount: number) => amount.toLocaleString("ja-JP") + "円";
const signedYen = (amount: number) => (amount < 0 ? "−" : amount > 0 ? "+" : "") + yen(Math.abs(amount));

export function createCrewPolicy(calc: PolicyCalc) {
  const { closer } = calc;
  const rankEntry = (wage: number) => calc.ranks.find(rank => rank.min <= wage && wage <= rank.max);
  const rankForWage = (wage: number) => rankEntry(wage)?.id ?? null;
  const timeEfficiency = (points: number, hours: number) => hours > 0 ? points / hours : null;
  const tossEfficiency = (points: number, hours: number) => timeEfficiency(points / calc.toss.pointsPerSale, hours);
  const gradeEntry = (efficiency: number | null) => efficiency === null ? undefined :
    closer.grades.find(grade => grade.min === null || efficiency >= grade.min);
  const closerGrade = (efficiency: number | null) => gradeEntry(efficiency)?.id ?? null;

  function applyCloserReview({ wage, efficiency, hours }: { wage: number; efficiency: number | null; hours: number }) {
    const current = rankEntry(wage);
    let grade = gradeEntry(efficiency);
    let adjustment = current && grade ? grade.adjustments[current.id] : null;
    const basis: string[] = [];
    if (!current || !grade || efficiency === null || hours <= 0) {
      basis.push(!current ? "現在の時給に該当するランクがありません。" : "稼働時間または時間効率がないため査定できません。");
      return { nextWage: wage, rank: current?.id ?? null, grade: grade?.id ?? null, adjustment: null, basis };
    }

    if (hours < closer.minHours && (adjustment === null || adjustment > 0)) {
      // 効率から付与ポイントを復元する際の浮動小数点誤差を吸収する。
      const normalized = Number((efficiency * hours / closer.minHours).toPrecision(15));
      grade = gradeEntry(normalized)!;
      const normalizedAdjustment = grade.adjustments[current.id];
      basis.push(`稼働 ${hours} 時間のため ${closer.minHours} 時間で割って査定。`);
      if (normalizedAdjustment !== null && normalizedAdjustment <= 0) {
        adjustment = 0;
        basis.push(`段階 ${grade.id} は昇給に届かないため現状維持。`);
        return { nextWage: wage, rank: current.id, grade: grade.id, adjustment, basis };
      }
      adjustment = normalizedAdjustment;
    }

    if (adjustment === null) {
      basis.push(`段階 ${grade.id} は${current.label}に該当する査定幅がありません。`);
      return { nextWage: wage, rank: current.id, grade: grade.id, adjustment, basis };
    }

    const proposed = wage + adjustment;
    const rankFloor = current.reviewFloor;
    const floor = rankFloor ?? closer.minWage;
    const nextWage = Math.min(closer.maxWage, Math.max(floor, proposed));
    const review = `段階 ${grade.id}（${signedYen(adjustment)}）`;
    if (proposed < floor) {
      basis.push(`${review}。本来は ${yen(proposed)} ですが、${rankFloor !== undefined ? current.label + "の下限" : "下限"} ${yen(floor)} のため ${yen(nextWage)}。`);
    } else if (proposed > closer.maxWage) {
      basis.push(`${review}。本来は ${yen(proposed)} ですが、上限 ${yen(closer.maxWage)} のため ${yen(nextWage)}。`);
    } else {
      basis.push(`${review}。査定後の時給は ${yen(nextWage)}。`);
    }
    return { nextWage, rank: rankForWage(nextWage), grade: grade.id, adjustment, basis };
  }

  const startupIncentive = (baseWage: number) => Math.max(0, calc.incentives.startup.targetWage - baseWage);
  return { rankForWage, timeEfficiency, tossEfficiency, closerGrade, applyCloserReview, startupIncentive, baseWageOn };
}
