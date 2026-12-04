// 有効率30%未満アラート：毎時のコール集計配信のすぐ後に、別メッセージで送る（2026-12-04 営業の依頼・東海林さん OK）。
// 対象＝その日の0時からのコールが30件以上で、有効率（有効数÷コール数）が30%未満の人。低い順。0人なら送らない。
import type { EmployeeCallMetricRow } from "./call-metrics";
import { sendCallReportMessage, type CallReportRoomTarget } from "./chatwork";

export const EFFECTIVE_RATE_ALERT_THRESHOLD = 0.3;
export const EFFECTIVE_RATE_ALERT_MIN_CALLS = 30;

// 数字1つ分の幅の空白（1桁の％の前に入れて右をそろえる）
const FIGURE_SPACE = String.fromCharCode(0x2007);

type AlertRow = Pick<EmployeeCallMetricRow, "employeeName" | "callCount" | "effectiveCount">;

export function buildEffectiveRateAlert(rows: AlertRow[]): string | null {
  const targets = rows
    .filter((row) => row.callCount >= EFFECTIVE_RATE_ALERT_MIN_CALLS)
    // 割り算の誤差を避けて整数で比べる（有効数 ÷ コール数 < 0.3）
    .filter((row) => row.effectiveCount * 10 < row.callCount * 3)
    .map((row) => ({ name: row.employeeName, rate: row.effectiveCount / row.callCount }))
    .sort((a, b) => a.rate - b.rate || a.name.localeCompare(b.name, "ja"));
  if (targets.length === 0) return null;
  // 名前の幅をそろえて％の列を縦に並べる（全角スペースで埋める）
  const nameWidth = Math.max(...targets.map((row) => displayWidth(row.name)));
  const lines = targets.map((row) => {
    const gap = nameWidth - displayWidth(row.name);
    const pad = "　".repeat(Math.floor(gap / 2)) + (gap % 2 ? " " : "");
    // 小数1桁は切り捨て（29.96% を「30.0%」と出さない）
    const percent = (Math.floor(row.rate * 1000) / 10).toFixed(1);
    return `${row.name}${pad}　${percent.length < 4 ? FIGURE_SPACE : ""}${percent}%`;
  });
  return ["(devil)有効率30%未満アラート(devil)", ...lines].join("\n");
}

// 全角＝2・半角（英数字・半角カナ）＝1 で数える
function displayWidth(text: string) {
  let width = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    width += code <= 0xff || (code >= 0xff61 && code <= 0xff9f) ? 1 : 2;
  }
  return width;
}

// 配信本体（PDF つき）は Chatwork がファイルを受け取ってから発言になるので、すぐ送るとアラートが先に並ぶ（2026-12-04 17:05 の実例）。
// 配信の後に並ぶよう、少し待ってから送る
export const EFFECTIVE_RATE_ALERT_WAIT_MS = 10_000;

// 配信本体を止めないよう、失敗はログだけ残して投げない
export async function deliverEffectiveRateAlert(
  rows: AlertRow[],
  target: CallReportRoomTarget = "live",
  send: typeof sendCallReportMessage = sendCallReportMessage,
  waitMs = EFFECTIVE_RATE_ALERT_WAIT_MS,
) {
  const text = buildEffectiveRateAlert(rows);
  if (!text) return { sent: false as const, reason: "no_targets" as const };
  if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
  try {
    await send(text, fetch, target);
    return { sent: true as const };
  } catch (error) {
    console.error("[system/call-report] effective rate alert failed", { error: error instanceof Error ? error.message : String(error) });
    return { sent: false as const, reason: "failed" as const };
  }
}
