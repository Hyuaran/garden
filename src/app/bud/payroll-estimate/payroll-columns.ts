import type { DataColumn } from "@/app/system/_components/DataTable/DataTable";
import type { PayrollRow } from "@/app/system/kanri/_lib/calc/payroll-sheet";

const formats = [0, 1, 2].map(digits => new Intl.NumberFormat("ja-JP", {
  minimumFractionDigits: digits, maximumFractionDigits: digits,
}));

type NumericKey = { [Key in keyof PayrollRow]: PayrollRow[Key] extends string ? never : Key }[keyof PayrollRow];

function numeric(id: NumericKey, label: string, digits = 0, align: "number" | "mark" = "number"): DataColumn<PayrollRow> {
  return {
    id, label, type: "number", align,
    value: row => row[id] ?? "",
    render: row => {
      const value = row[id];
      return typeof value === "number" ? formats[digits].format(value) : value ?? "—";
    },
  };
}

export const payrollColumns: DataColumn<PayrollRow>[] = [
  numeric("rank", "順位", 0, "mark"),
  { id: "department", label: "部署", type: "text", value: row => row.department },
  { id: "personName", label: "氏名", type: "text", value: row => row.personName },
  { id: "currentStatus", label: "現ステータス", type: "text", align: "mark", value: row => row.currentStatus ?? "—" },
  numeric("timeEfficiency", "効率", 2),
  numeric("currentWage", "現時給"),
  { id: "nextStatus", label: "次月ステータス", type: "text", align: "mark", value: row => row.nextStatus || "—" },
  numeric("wageAdjustment", "査定±"),
  numeric("nextWage", "次月時給"),
  numeric("apHourlyWage", "AP時給"),
  numeric("acquiredPoints", "獲得P", 1),
  numeric("referralPoints", "紹介P", 1),
  numeric("totalPoints", "合計P", 1),
  numeric("basePay", "基本"),
  numeric("apIncentive", "APインセン"),
  numeric("trainingHours", "研修h", 1),
  numeric("trainingAllowance", "研修手当"),
  numeric("presidentAward", "社長賞"),
  numeric("pointAward", "件数賞"),
  numeric("hiringBonus", "入社祝い金"),
  numeric("talentReferralIncentive", "人材紹介"),
  numeric("dealIncentive", "案件"),
  numeric("totalPayout", "支給合計"),
  numeric("scheduledHours", "所定h", 1),
  numeric("workDays", "勤務日数"),
  numeric("commuteDailyAllowance", "交通費往復"),
  numeric("commuteTotal", "交通費合計"),
];
