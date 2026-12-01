
import type { AxisOrder } from "./types";

export type MonthlyBalances = {
  accounts: { mf_account_id: string; name: string }[];
  axes: AxisOrder[];
  recordedAt?: string;
  rows: { closing_date: string; mf_account_id: string; balance: number | null }[];
};

export function closingLabel(date: string) {
  const [year, month, day] = date.split("-").map(Number);
  return `${year}年${month}月${day}日`;
}

export function previousClosing(date: string) {
  const [year, month] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 2, 15)).toISOString().slice(0, 10);
}
