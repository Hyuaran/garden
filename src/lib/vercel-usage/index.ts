import { gunzipSync } from "node:zlib";

export type UsageRow = { day: string; service: string; usage: number; unit: string; cost_usd: number };
export type Alert = { key: string; active: boolean; since: string | null; last_notified_at: string | null; detail: Record<string, unknown> };
const DAY = 86400000;
export const INCLUDED_USAGE_USD = 20;
const seat = (service: string) => ["Pro", "Additional Team Seats"].includes(service);
export function billingPeriod(now: Date) {
  // Vercel の 1 日はアメリカ西海岸の 0 時で区切られる（明細の ChargePeriodStart＝07:00Z／冬は 08:00Z）。
  // 日本の朝に見ると西海岸はまだ前の日なので、8 時間引いた日付を「今日」とし、締まった日だけを数える
  const la = new Date(now.getTime() - 8 * 3600000);
  const today = new Date(Date.UTC(la.getUTCFullYear(), la.getUTCMonth(), la.getUTCDate()));
  const month = now.getUTCMonth() - (now.getUTCDate() < 20 ? 1 : 0);
  return { today, start: new Date(Date.UTC(now.getUTCFullYear(), month, 20)), end: new Date(Date.UTC(now.getUTCFullYear(), month + 1, 20)) };
}

// FOCUS v1.3: https://vercel.com/docs/rest-api/billing/list-focus-billing-charges
export async function fetchBillingCharges(from: Date, to: Date, token = process.env.VERCEL_BILLING_TOKEN, request: typeof fetch = fetch): Promise<{ skipped: "no_token"; rows: UsageRow[] } | { rows: UsageRow[] }> {
  if (!token) return { skipped: "no_token", rows: [] };
  const url = new URL("https://api.vercel.com/v1/billing/charges");
  url.searchParams.set("from", from.toISOString()); url.searchParams.set("to", to.toISOString()); url.searchParams.set("slug", "hyuaran-5e506769");
  const response = await request(url, { headers: { Authorization: `Bearer ${token}`, "Accept-Encoding": "gzip" }, cache: "no-store", signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`Billing request failed (${response.status})`);
  let bytes = Buffer.from(await response.arrayBuffer());
  // Native fetch already decompresses; magic bytes also support raw gzip responses.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = gunzipSync(bytes);
  const rows = new Map<string, UsageRow>();
  for (const line of bytes.toString("utf8").split(/\r?\n/).filter(l => l.trim())) {
    const item = JSON.parse(line);
    if (seat(item.ServiceName)) continue;
    const date = new Date(item.ChargePeriodStart);
    // BilledCost は込み分（月 20 ドル）を差し引いた後の請求額。使用額は EffectiveCost（差し引く前）で数える
    const cost = Number(item.EffectiveCost ?? item.BilledCost), usage = Number(item.ConsumedQuantity ?? 0);
    if (!item.ServiceName || !Number.isFinite(date.getTime()) || !Number.isFinite(cost) || !Number.isFinite(usage) || item.BillingCurrency !== "USD") throw new Error("Invalid billing charge");
    if (date < from || date >= to) continue;
    const day = date.toISOString().slice(0, 10), service = String(item.ServiceName), key = `${day}:${service}`;
    const old = rows.get(key);
    if (old && old.unit !== (item.ConsumedUnit ?? "")) throw new Error("Inconsistent billing units");
    rows.set(key, { day, service, usage: (old?.usage ?? 0) + usage, unit: item.ConsumedUnit ?? "", cost_usd: (old?.cost_usd ?? 0) + cost });
  }
  return { rows: [...rows.values()] };
}

// 月末の見込み（2026-12-07 直し）。Vercel の明細は 1〜2 日遅れて届き、届いた最後の日も途中までの数字のことがある。
// 前は「直近 3 日（届いていない日は 0）の平均 × 今日から月末までの日数」で、毎回少なめに出ていた（12/7 の知らせ 19.60 ドル→実際は約 23 ドルの見込み）。
// 今は「届いた最後の日より前の、届いている日の直近 3 日の平均」を 1 日分とし、届いた最後の日から月末までをその平均で埋める。
// 届いた最後の日が 4 日以上前（明細が止まっている等）のときは、それ以降を足さない（前と同じ＝spent のまま）。
export function projectUsage(valid: UsageRow[], start: Date, end: Date, spent: number, staleBefore: string) {
  const totals = new Map<string, number>();
  for (const r of valid) totals.set(r.day, (totals.get(r.day) ?? 0) + r.cost_usd);
  const days = [...totals.keys()].sort();
  const lastDay = days.at(-1);
  if (!lastDay || lastDay < staleBefore) return spent;
  const settled = days.filter(d => d < lastDay).slice(-3);
  const average = settled.length ? settled.reduce((sum, d) => sum + (totals.get(d) ?? 0), 0) / settled.length : totals.get(lastDay) ?? 0;
  const startDay = start.toISOString().slice(0, 10);
  const fillFrom = lastDay < startDay ? startDay : lastDay;
  const kept = days.filter(d => d >= startDay && d < fillFrom).reduce((sum, d) => sum + (totals.get(d) ?? 0), 0);
  const remaining = Math.max(0, (end.getTime() - new Date(fillFrom + "T00:00:00Z").getTime()) / DAY);
  return kept + average * remaining;
}

export function judgeUsage(rows: UsageRow[], previous: Alert[], now = new Date(), included = INCLUDED_USAGE_USD) {
  const { today, start, end } = billingPeriod(now);
  const day = (offset: number) => new Date(today.getTime() - offset * DAY).toISOString().slice(0,10);
  const valid = rows.filter(r => !seat(r.service) && r.day < day(0));
  const current = valid.filter(r => r.day >= start.toISOString().slice(0,10));
  const spent = current.reduce((sum,r) => sum + r.cost_usd, 0);
  const projected = projectUsage(valid, start, end, spent, day(3));
  const conditions = [{ key: "projected_over", active: projected > included }, { key: "spent_over", active: spent > included }];
  const spikes: { service: string; cost: number; median: number }[] = [];
  for (const service of new Set(valid.map(r => r.service))) {
    const total = (d: string) => valid.filter(r => r.day === d && r.service === service).reduce((s,r) => s+r.cost_usd,0);
    const baseline = Array.from({length:7},(_,i)=>total(day(i+2))).sort((a,b)=>a-b);
    const cost = total(day(1)), median = baseline[3];
    if (cost >= 0.20 && cost >= median * 2) { spikes.push({ service, cost, median }); conditions.push({key:`spike:${service}:${day(1)}`,active:true}); }
  }
  const changes = conditions.flatMap(c => {
    const old = previous.find(p => p.key === c.key);
    if ((old?.active ?? false) === c.active) return [];
    return [{ ...c, since: c.active ? now.toISOString() : null, last_notified_at: now.toISOString(), detail: { spent, projected, included } } satisfies Alert];
  });
  const jst = new Date(now.getTime()+9*3600000);
  const weeklyKey = `weekly:${jst.toISOString().slice(0,10)}`;
  const monday = jst.getUTCDay() === 1;
  if (monday && !previous.some(p=>p.key===weeklyKey)) changes.push({key:weeklyKey,active:true,since:now.toISOString(),last_notified_at:now.toISOString(),detail:{spent,projected,included}});
  const totals = new Map<string,number>();
  current.forEach(r=>totals.set(r.service,(totals.get(r.service)??0)+r.cost_usd));
  // 先週のまとめの見込み（同じ請求期間のときだけ比べる）
  const lastWeekly = previous.filter(p => p.key.startsWith("weekly:") && p.key !== weeklyKey && p.since && new Date(p.since) >= start && Number.isFinite(Number(p.detail?.projected)))
    .sort((a,b) => a.key < b.key ? 1 : -1)[0];
  const lastWeeklyProjected = lastWeekly ? Number(lastWeekly.detail.projected) : null;
  return { spent, projected, included, start, end, spikes, changes, lastWeeklyProjected, top: [...totals].sort((a,b)=>b[1]-a[1]).slice(0,3) };
}

const labels: Record<string,string> = { "Fluid Provisioned Memory":"処理のメモリ", "Fast Origin Transfer":"データの送受信", "Observability Events":"サーバーの動きの記録", "Function Invocations":"処理の呼び出し回数", "Fluid Active CPU":"処理の計算時間", "Build CPU Minutes":"配備の作業時間" };
// 円は決まった率で出す（その日の率を取りに行くと外のサービスが 1 つ増えるため）
export const YEN_PER_USD = 155;
export function usageNotice(result: ReturnType<typeof judgeUsage>, change: Alert, now = new Date()) {
  const money = (n:number)=>n.toFixed(2);
  const yen = (n:number)=>`約${(Math.round(n * YEN_PER_USD / 10) * 10).toLocaleString("ja-JP")}円`;
  const pct = (n:number)=>result.included > 0 ? `${Math.round(n / result.included * 100)}%` : "—";
  const date = (d:Date)=>`${d.getUTCMonth()+1}/${d.getUTCDate()}`;
  const period = `${date(result.start)}〜${date(new Date(result.end.getTime() - DAY))}`;
  const { spent, projected, included } = result;
  const weekly = change.key.startsWith("weekly:");
  // 請求期間の初日に「超えた」が消えるのは、使用量が 0 に戻っただけ（使い過ぎが収まったわけではない）
  const newPeriod = !change.active && now.getTime() - result.start.getTime() < DAY;
  const spike = result.spikes.find(s=>change.key===`spike:${s.service}:${new Date(now.getTime()-DAY).toISOString().slice(0,10)}`);
  const spentOver = spent > included, projectedOver = projected > included, tight = !projectedOver && projected > included * 0.8;
  const extra = spentOver ? `今の時点で ${money(spent - included)} ドル（${yen(spent - included)}）の追加料金が出ています。月末には ${money(projected - included)} ドル（${yen(projected - included)}）の見込みです。`
    : projectedOver ? `このままだと、月末に ${money(projected - included)} ドル（${yen(projected - included)}）の追加料金が出ます。`
    : `このままなら、今月（${period}）は追加料金なし（0円）で収まります。`;
  const title = newPeriod ? "新しい月が始まりました（使用量は 0 から数え直しです）"
    : !change.active ? (projectedOver ? "無料分は超えていませんが、追加料金が出る見込みのままです" : "追加料金なしの見込みに戻りました")
    : change.key === "spent_over" ? `無料分を超えました。追加料金が出ています（今 ${yen(spent - included)}）`
    : change.key === "projected_over" ? `今月は追加料金が出る見込みです（${yen(projected - included)}）`
    : spike ? "昨日の使用量が急に増えました"
    : spentOver ? `追加料金が出ています（今 ${yen(spent - included)}）`
    : projectedOver ? `今月は追加料金が出る見込みです（${yen(projected - included)}）`
    : tight ? "今月は追加料金なしの見込みですが、無料分の残りが少なくなっています"
    : "今月は追加料金なしの見込みです";
  const diff = result.lastWeeklyProjected === null ? null : projected - result.lastWeeklyProjected;
  const lines = [
    `結論：${extra}`,
    `・無料で使える分は月 ${money(included)} ドル（${yen(included)}）。今は ${money(spent)} ドル（${pct(spent)}）使用。月末の見込みは ${money(projected)} ドル（${pct(projected)}）`,
    projectedOver ? `・超える分：${money(projected - included)} ドル（${yen(projected - included)}）` : `・余裕：あと ${money(Math.max(included - projected, 0))} ドル（${yen(Math.max(included - projected, 0))}）`,
    ...(weekly && diff !== null ? [`・先週の見込みと比べて：${diff >= 0 ? "＋" : "−"}${money(Math.abs(diff))} ドル（${Math.abs(diff) < 1 ? "ほぼ同じ" : diff > 0 ? "増えた" : "減った"}）`] : []),
    ...(spike ? [`・昨日増えたもの：${labels[spike.service]??spike.service} ${money(spike.cost)} ドル（${spike.median ? `いつもの ${(spike.cost/spike.median).toFixed(1)} 倍` : "これまでの使用なし"}）`] : []),
    `・使っている順：${result.top.map(([s,c])=>`${labels[s]??s} ${money(c)} ドル`).join("／") || "使用なし"}`,
  ];
  const needAction = !newPeriod && (projectedOver || spentOver || (change.active && !!spike));
  const action = needAction ? "対応：要。Claude が原因を調べて直す案を出します。\n確認：https://vercel.com/hyuaran-5e506769/garden/observability/vercel-functions" : tight ? "対応：今は不要（増え方を見ておきます）" : "対応：不要";
  return `[info][title]Vercel の料金：${title}${weekly ? "（毎週月曜のまとめ）" : ""}[/title]${lines.join("\n")}\n${action}\n（1 ドル＝${YEN_PER_USD} 円で計算）[/info]`;
}
