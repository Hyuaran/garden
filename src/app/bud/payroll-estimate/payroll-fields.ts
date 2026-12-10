export const personFields = [
  { key: "nextStatus", label: "次月ステータス", step: undefined },
  { key: "wageAdjustment", label: "査定時給±", step: 1 },
  { key: "referralPoints", label: "紹介ポイント", step: 0.1 },
  { key: "trainingHours", label: "研修時間", step: 0.1 },
  { key: "hiringBonus", label: "入社祝い金", step: 1 },
  { key: "talentReferralIncentive", label: "人材紹介インセン", step: 1 },
  { key: "dealIncentive", label: "案件インセン", step: 1 },
] as const;

export const wageFields = [
  { key: "baseWage", label: "基準時給", step: 1 },
  { key: "trainingWage", label: "研修時給", step: 1 },
] as const;

export type PayrollEstimateData = {
  months: string[];
  month: string;
  canEdit: boolean;
  canCalculate: boolean;
  runId: string | null;
  calculatedAt: string | null;
  grid: import("@/app/system/kanri/_lib/calc/payroll-sheet").PayrollSheetGrid | null;
  people: NonNullable<import("@/app/system/kanri/_lib/calc/kanri-sheet").KanriManualInputs["payrollByPerson"]>;
  wages: NonNullable<import("@/app/system/kanri/_lib/calc/kanri-sheet").KanriMonthlySettings["payroll"]>;
};
