import { createCrewPolicy, baseWageOn, yen, type BaseWage, type PolicyCalc, type RankId } from "../crew-policy";

export const roles = ["トス", "トス/クローザー", "クローザー"] as const;
export type Role = typeof roles[number];
export type MonthlyOptions = {
  reviewRoles: Role[];
  dualDemotion: "flag";
  trainingCompletion: "nextMonthClosingRole";
};
export type Aporan = {
  department: string; status: string; wage: number | null;
  points: number | null; hours: number | null; efficiency: number | null;
};
export type ImportedPerson = {
  name: string; employee_id: string | null; role: Role | null;
  telema: number; credit: number; kanden: number; aporan: Aporan[];
};
export type State = {
  rank: RankId; wage: number; role: Role; closerCount: number; closerSince: string | null;
  lowGold: number; lowSilver: number; dualMonths: number; promotion: boolean;
  training: boolean; trainingHours: number; trainingCompleted: boolean; inferred?: boolean;
};
export type Day = { employee_id: string; work_date: string; work_minutes: number; rounded_minutes: number };
export type Difference = { label: string; sheet: string | number | null; garden: string | number | null };
export type Result = ReturnType<typeof calculatePerson>["result"];
// 社員・対象外・派遣と、アポランで部署が「退職」の人（その月は働いていない）は計算しない。
export const skipAporan = (row: Aporan) => ["社員", "対象外", "派遣"].includes(row.status) || row.department === "退職";
export const aporanFor = (person: ImportedPerson) => person.aporan[0];
export const roundedMinutes = (minutes: number, unit: number) => Math.floor(minutes / unit) * unit;

export function shiftMonth(month: string, offset: number) {
  const date = new Date(month + "T00:00:00Z");
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 10);
}

export function makeDraft(person: ImportedPerson, calc: PolicyCalc, month: string): State | null {
  const row = aporanFor(person);
  const rank = calc.ranks.find(item => item.label === row?.status)?.id;
  if (!row || skipAporan(row) || !rank || !row.wage) return null;
  const role = person.role ?? (rank === "bronze" ? "トス" : rank === "silver" ? "トス/クローザー" : "クローザー");
  return {
    rank, wage: row.wage, role, inferred: !person.role,
    closerCount: role === "クローザー" ? 2 : 0, closerSince: role === "クローザー" ? month : null,
    lowGold: 0, lowSilver: 0, dualMonths: 0, promotion: false,
    training: false, trainingHours: 0, trainingCompleted: false,
  };
}

export function calculatePerson(person: ImportedPerson, previous: State, days: Day[], month: string,
  calc: PolicyCalc & { monthly: MonthlyOptions }, wages: BaseWage[]) {
  const policy = createCrewPolicy(calc);
  const role = person.role ?? previous.role;
  const closer = role === "クローザー";
  const dual = role === "トス/クローザー";
  const state: State = { ...previous, role, inferred: false, promotion: false, trainingCompleted: false,
    dualMonths: dual ? (previous.role === role ? previous.dualMonths : 0) + 1 : 0 };
  const marks: string[] = [];
  const points = Number((person.telema + person.credit + person.kanden).toPrecision(14));
  const hours = days.reduce((sum, day) => sum + day.rounded_minutes, 0) / 60;
  const time = policy.timeEfficiency(points, hours);
  const toss = policy.tossEfficiency(points, hours);
  const sales = Number((points / calc.toss.pointsPerSale).toPrecision(14));
  const label = (rank: RankId) => calc.ranks.find(entry => entry.id === rank)!.label;
  const setRank = (rank: RankId) => {
    state.rank = rank;
    state.wage = calc.ranks.find(entry => entry.id === rank)!.min;
  };
  const basis = [`付与P ${points}（テレマ ${person.telema}・クレジットカード ${person.credit}・関電 ${person.kanden}）、日別切り捨て後の稼働 ${hours} 時間。`,
    `前の状態は${label(previous.rank)}・${yen(previous.wage)}。今月の役職は${role}。`];
  if (!person.role) basis.push("締めの役職を確認できないため、前の状態の役職を使用。");
  if (closer && (previous.role !== role || !state.closerCount)) {
    state.closerCount++;
    state.closerSince = month;
    state.lowGold = 0;
  }
  if (!closer) state.closerSince = null;
  const promoted = previous.promotion || (previous.trainingCompleted && calc.monthly.trainingCompletion === "nextMonthClosingRole");
  if (promoted) {
    setRank(calc.toss.promotion.rankByClosingRole[closer ? "closer" : "dual"]);
    basis.push(`${previous.trainingCompleted ? "前月の研修満了" : "前月の昇格予定"}を反映。今月の役職により${label(state.rank)}・${yen(state.wage)}。`);
  }
  if (!promoted && (closer ? state.rank === "bronze" : state.rank !== "bronze" && state.rank !== "silver")) {
    marks.push("役職とランクを確認");
  }
  const baseOn = (date: string) => {
    const amount = baseWageOn(date, wages);
    if (amount === null) throw new Error(`${date} に適用する基本時給がありません。`);
    return amount;
  };
  const segments: { date: string; kind: string; hours: number; wage: number; incentive: number }[] = [];
  if (state.training) {
    const startup = calc.incentives.startup;
    for (const day of days) {
      const daily = day.rounded_minutes / 60;
      if (!daily) continue;
      const training = Math.min(daily, Math.max(0, startup.hours - state.trainingHours));
      if (training) {
        const base = baseOn(day.work_date);
        segments.push({ date: day.work_date, kind: "研修", hours: training, wage: base, incentive: policy.startupIncentive(base) });
        state.trainingHours += training;
      }
      if (daily > training) segments.push({ date: day.work_date, kind: "研修満了後", hours: daily - training, wage: startup.remainderWage, incentive: 0 });
    }
    const training = segments.filter(row => row.kind === "研修").reduce((sum, row) => sum + row.hours, 0);
    state.trainingCompleted = state.trainingHours >= startup.hours;
    state.training = !state.trainingCompleted;
    state.wage = training || !hours ? startup.targetWage : startup.remainderWage;
    if (state.trainingCompleted) marks.push("研修満了（来月のランクは役職一覧で決定）");
    basis.push(`研修 ${training} 時間は基本時給と差額の合計 ${yen(startup.targetWage)}、残り ${hours - training} 時間は ${yen(startup.remainderWage)}。研修累計 ${state.trainingHours} / ${startup.hours} 時間。`);
    state.lowGold = state.lowSilver = 0;
  } else if (calc.monthly.reviewRoles.includes(role)) {
    const review = policy.applyCloserReview({ wage: state.wage, efficiency: time, hours });
    state.wage = review.nextWage;
    state.rank = review.rank ?? state.rank;
    basis.push(...review.basis);
    const demotion = calc.closer.goldDemotion;
    const grace = state.closerCount === 1 ? demotion.firstGraceMonths : demotion.repeatGraceMonths;
    const inGrace = Boolean(state.closerSince && month < shiftMonth(state.closerSince, grace));
    state.lowGold = state.rank === "gold" && !inGrace && time !== null && time < demotion.belowEfficiency ? state.lowGold + 1 : 0;
    state.lowSilver = 0;
    basis.push(inGrace ? `クローザー開始後 ${grace} か月の猶予中。` :
      `時間効率 ${demotion.belowEfficiency} 未満のゴールド査定が ${state.lowGold} か月連続。`);
    if (state.lowGold >= demotion.months) {
      setRank(demotion.nextRank);
      state.lowGold = 0;
      marks.push("今月 降格");
      basis.push(`連続 ${demotion.months} か月のため今月から${label(state.rank)}・${yen(state.wage)}。`);
    }
  } else {
    const rule = calc.toss;
    const passes = (toss ?? 0) >= rule.efficiency || sales >= rule.sales;
    state.promotion = passes;
    state.lowGold = 0;
    const rankBeforeDemotion = state.rank;
    state.lowSilver = !dual && state.rank === "silver" && !passes ? state.lowSilver + 1 : 0;
    basis.push(`トス効率 ${toss ?? "算出不可"}、成約 ${sales}。昇格基準は効率 ${rule.efficiency} 以上または ${rule.sales} 成約以上。`);
    if (passes) {
      marks.push("来月 昇格");
      basis.push("昇格基準を満たしたため、来月の締めの役職に応じたランクを適用。");
    }
    if (rankBeforeDemotion === "silver" && !dual) basis.push(`シルバー専任の基準未達が ${state.lowSilver} か月連続。`);
    if (state.lowSilver >= rule.demotion.exclusiveMonths) {
      setRank(rule.demotion.exclusiveNextRank);
      state.lowSilver = 0;
      marks.push("今月 降格");
    }
    if (rankBeforeDemotion === "bronze" && !passes) marks.push("退職の打診の対象（営業が判断）");
    if (dual && state.rank === "silver") {
      basis.push(`シルバー兼任 ${state.dualMonths} か月目（猶予 ${rule.demotion.dualGraceMonths} か月）。`);
      if (calc.monthly.dualDemotion === "flag" && state.dualMonths >= rule.demotion.dualStartMonth) marks.push("トス専任への降格を確認");
    }
    if (state.rank === "bronze") {
      for (const day of days) if (day.rounded_minutes) {
        segments.push({ date: day.work_date, kind: "基本時給", hours: day.rounded_minutes / 60, wage: baseOn(day.work_date), incentive: 0 });
      }
      state.wage = segments.at(-1)?.wage ?? baseOn(month);
    } else {
      state.wage = rule.fixedWages.silver;
      if (state.rank !== "silver") basis.push("締めの役職とランクが一致しないため、ランクを維持してトス系のシルバー固定時給を適用。");
    }
    basis.push(`トス系の固定時給を適用。表示時給 ${yen(state.wage)}。`);
  }
  const values = {
    name: person.name, department: aporanFor(person)?.department ?? "", role, rank: label(state.rank),
    wage: state.wage, hours, points, timeEfficiency: closer ? time : null, tossEfficiency: closer ? null : toss,
    sales: closer ? null : sales, marks,
  };
  return { state, result: { values, segments, basis, differences: compareAporan(aporanFor(person), values, time) } };
}

export function compareAporan(row: Aporan | undefined,
  values: { rank: string; wage: number; points: number; hours: number }, efficiency: number | null): Difference[] {
  if (!row || skipAporan(row)) return [];
  const digits = (value: number | null) => value === null ? null : Math.trunc(Number((value * 100).toPrecision(14))) / 100;
  return ([
    { label: "ランク", sheet: row.status, garden: values.rank },
    { label: "時給", sheet: row.wage, garden: values.wage },
    { label: "付与P", sheet: row.points, garden: values.points },
    { label: "稼働時間", sheet: row.hours, garden: values.hours },
    { label: "効率", sheet: digits(row.efficiency), garden: digits(efficiency) },
  ] satisfies Difference[]).filter(({ sheet, garden }) =>
    typeof sheet === "number" && typeof garden === "number" ? Math.abs(sheet - garden) > 1e-9 : sheet !== garden);
}
