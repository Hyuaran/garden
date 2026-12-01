export const ORDER_STATUSES = [
  "諸元待ち", "エントリー待ち", "申込書待ち", "郵送待ち", "入金待ち", "完了", "キャンセル", "保留", "差し戻し",
] as const;

export type OrderStatus = typeof ORDER_STATUSES[number];

export const LEGACY_CANCEL_REASON = "郵送前キャンセル（入金なし）";
export const PDF_REVIEW_REASON = "要確認（明細が PDF の月）";
// 入金明細が無い昔の受注（郵送済み）を完了として扱う印（2026-11-21 東海林さん）
export const LEGACY_DONE_REASON = "明細なし（完了扱い）";
// TimeTree の「請求前キャンセル」（FileMaker に入る前に取り消し・2026-11-23）
export const TIMETREE_CANCEL_REASON = "請求前キャンセル（TimeTree）";
// TimeTree の「請求後キャンセル」（2026-12-01）
export const TIMETREE_AFTER_CANCEL_REASON = "請求後キャンセル（TimeTree）";
// TimeTree で「エントリー済み」だが FileMaker に無い案件を完了として持つ印（2026-12-01 東海林さん「まずは完了（TimeTree のみ）」）
export const TIMETREE_DONE_REASON = "完了（TimeTreeのみ）";

export type StatusInput = Partial<Record<
  "ordered_on" | "jisseki_month" | "specs_on" | "entered_on" | "application_received_on" |
  "mailed_on" | "paid_on" | "refunded_on" | "cancelled_on" | "timetree_label" | "cancel_reason",
  string | null
>> & { status?: OrderStatus | null };

// 諸元の写メがあるだけでは進めない（2026-11-24 東海林さん：諸元が足りない等あるため）。第2引数は互換のため残す。
export function orderStatus(order: StatusInput, _hasSpecsPhoto = false): OrderStatus {
  if (order.status === "保留" || order.status === "差し戻し") return order.status;
  if (order.cancelled_on || order.refunded_on ||
      (order.cancel_reason === LEGACY_CANCEL_REASON && !order.mailed_on && !order.paid_on) ||
      ((order.cancel_reason === TIMETREE_CANCEL_REASON || order.cancel_reason === TIMETREE_AFTER_CANCEL_REASON) && !order.paid_on)) return "キャンセル";
  if (order.paid_on || (order.cancel_reason === LEGACY_DONE_REASON && order.mailed_on) ||
      order.cancel_reason === TIMETREE_DONE_REASON) return "完了";
  if (order.mailed_on) return "入金待ち";
  if (order.application_received_on) return "郵送待ち";
  if (order.entered_on) return "申込書待ち";
  const label = order.timetree_label?.trim();
  if (order.specs_on || (label && label !== "諸元待ち")) return "エントリー待ち";
  return "諸元待ち";
}

export function performanceMonth(order: StatusInput): string | null {
  return order.jisseki_month?.trim() || order.ordered_on?.slice(0, 7) || null;
}
