import { ORDER_STATUSES, type OrderStatus } from "./status";

export const KANDEN_TABS = ORDER_STATUSES.filter(status => status !== "保留");
export type KandenTab = typeof KANDEN_TABS[number];
export type KandenCounts = Partial<Record<KandenTab, number>>;
export const DEFAULT_KANDEN_TAB: KandenTab = "エントリー待ち";

export function orderTab(status: OrderStatus): KandenTab {
  return status === "保留" ? "差し戻し" : status;
}

export function kandenTab(value: unknown): KandenTab {
  if (value === "completed") return "完了";
  if (value === "cancelled") return "キャンセル";
  return KANDEN_TABS.find(tab => tab === value) ?? DEFAULT_KANDEN_TAB;
}
