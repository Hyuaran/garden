
"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { type Plugin, BarController, BarElement, CategoryScale, Chart as ChartJS, Legend, LinearScale, LineController, LineElement, PointElement, Tooltip, type ChartData } from "chart.js";
import { Chart } from "react-chartjs-2";
import StickyTable from "@/app/system/_components/StickyTable/useStickyTable";
import { accountAxes, accountDisplayName, corporationName } from "@/lib/bud/mf/corporations";
import { deltaLabel, orderedAxis } from "@/lib/bud/mf/matrix";
import { closingLabel, previousClosing, type MonthlyBalances } from "@/lib/bud/mf/monthly";
import BudTableLoading from "../_components/BudTableLoading";
import styles from "./bank.module.css";

ChartJS.register(BarController, BarElement, CategoryScale, Legend, LinearScale, LineController, LineElement, PointElement, Tooltip);

const yen = (value: number) => value.toLocaleString("ja-JP") + " 円";
const headers = ["締め日", "グループ合計", "前月との差"];
type Amount = { value: number | null; partial: boolean };
type Axis = "corp" | "bank";

// 文字の大きさの切り替えで画面全体に拡大率（html の zoom）がかかると、グラフ部品のマウス位置の計算がずれる
// （右へ行くほど離れた月の点が光る・2026-12-01）。画面上の位置と見た目の幅から、グラフの中の位置を計算し直す
const zoomAwarePointer: Plugin = {
  id: "zoomAwarePointer",
  beforeEvent(chart, args) {
    const event = args.event;
    const native = event.native as MouseEvent | null;
    if (!native || typeof native.clientX !== "number") return;
    const rect = chart.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    event.x = (native.clientX - rect.left) * chart.width / rect.width;
    event.y = (native.clientY - rect.top) * chart.height / rect.height;
    const area = chart.chartArea;
    args.inChartArea = event.x >= area.left && event.x <= area.right && event.y >= area.top && event.y <= area.bottom;
  },
};

function sum(values: (number | null)[]): Amount {
  const known = values.filter(value => value !== null);
  return {
    value: known.length ? known.reduce((total, value) => total + value, 0) : null,
    partial: known.length < values.length,
  };
}

function Money({ amount }: { amount: Amount }) {
  return <>{amount.value === null ? "—" : <>{yen(amount.value)}{amount.partial && <sup className={styles.trendMark}>※</sup>}</>}</>;
}

function TrendChart({ dates, labels, grouped, totals }: {
  dates: string[]; labels: string[]; grouped: Amount[][]; totals: Amount[];
}) {
  const host = useRef<HTMLDivElement>(null);
  const [colors, setColors] = useState<string[]>([]);
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const read = () => {
      const next = Array.from(host.current?.querySelectorAll<HTMLElement>("[data-chart-color]") ?? [],
        swatch => getComputedStyle(swatch).color);
      setColors(next);
    };
    const observer = new MutationObserver(read);
    observer.observe(root, { attributes: true, attributeFilter: ["data-theme", "class", "style"] });
    observer.observe(document.body, { attributes: true, attributeFilter: ["data-theme", "class"] });
    media?.addEventListener("change", read);
    read();
    return () => { observer.disconnect(); media?.removeEventListener("change", read); };
  }, [labels.length]);

  const [tip, setTip] = useState<{ month: number; x: number; top: number; flip: boolean } | null>(null);
  const [ink, muted, grid, ...bars] = colors;
  const data: ChartData<"bar" | "line", (number | null)[]> = {
    labels: dates.map(date => date.slice(2, 7).replace("-", "/")),
    datasets: [
      { type: "line", label: "グループ合計", data: totals.map(a => a.value), stack: "total", borderColor: ink,
        backgroundColor: ink, borderWidth: 2, pointRadius: 2, order: 0 },
      ...labels.map((label, i) => ({
        type: "bar" as const, label, stack: "balances", data: grouped[i].map(a => a.value),
        backgroundColor: bars[i], hoverBackgroundColor: bars[i], order: 1,
      })),
    ],
  };
  return <div className={styles.trendScroll} role="region" aria-label="残高の推移グラフ" tabIndex={0} ref={el => { if (el && !el.dataset.scrolled) { el.scrollLeft = el.scrollWidth; el.dataset.scrolled = "1"; } }}>
    <div className={styles.trendChart} ref={host}>
      <span hidden>
        <span data-chart-color style={{ color: "var(--heading)" }} />
        <span data-chart-color style={{ color: "var(--sub)" }} />
        <span data-chart-color style={{ color: "var(--line)" }} />
        {labels.map((label, i) => <span key={label} data-chart-color
          style={{ color: `var(--series-${(i % 7) + 1})` }} />)}
      </span>
      {ink && <Chart type="bar" data={data} plugins={[zoomAwarePointer]} role="img" aria-label="締め日ごとの残高とグループ合計"
        options={{
          responsive: true, maintainAspectRatio: false, animation: false,
          interaction: { mode: "index", intersect: false },
          scales: {
            x: { stacked: true, ticks: { color: muted, minRotation: 45, maxRotation: 45, autoSkip: true, autoSkipPadding: 2 }, grid: { display: false } },
            y: { stacked: true, title: { display: true, text: "残高（万円）", color: muted },
              ticks: { color: muted, callback: value => (Number(value) / 10_000).toLocaleString("ja-JP") },
              grid: { color: grid } },
          },
          plugins: {
            legend: { onClick: () => {}, labels: { color: ink, boxWidth: 12 } },
            // 金額のお尻をそろえるため、画面の文字で小さな表を出す（canvas の吹き出しは右ぞろえができない）
            tooltip: {
              enabled: false,
              external: ({ chart, tooltip }) => {
                const month = tooltip.dataPoints?.[0]?.dataIndex;
                if (tooltip.opacity === 0 || month === undefined) { setTip(null); return; }
                const x = chart.canvas.offsetLeft + tooltip.caretX;
                const flip = tooltip.caretX > chart.width / 2;
                const top = chart.canvas.offsetTop + chart.chartArea.top;
                setTip(t => t && t.month === month && t.x === x && t.top === top ? t : { month, x, top, flip });
              },
            },
          },
        }} />}
      {tip && <div className={styles.trendTip} style={{ left: tip.x, top: tip.top, transform: tip.flip ? "translateX(calc(-100% - 12px))" : "translateX(12px)" }} role="status">
        <strong>{closingLabel(dates[tip.month])}締め</strong>
        <table className="garden-table-own"><tbody>
          <tr><th>グループ合計</th><td>{totals[tip.month].value === null ? "—" : yen(totals[tip.month].value!)}</td><td>{totals[tip.month].partial ? "※" : ""}</td></tr>
          {labels.map((label, i) => <tr key={label}><th><span className={styles.trendTipSwatch} style={{ background: bars[i] }} />{label}</th><td>{grouped[i][tip.month].value === null ? "—" : yen(grouped[i][tip.month].value!)}</td><td>{grouped[i][tip.month].partial ? "※" : ""}</td></tr>)}
        </tbody></table>
      </div>}
    </div>
  </div>;
}

export default function BalanceTrend({ data }: { data: MonthlyBalances | null }) {
  const [axis, setAxis] = useState<Axis>("corp");
  const [expanded, setExpanded] = useState<string | null>(null);
  if (!data) return <BudTableLoading headers={headers} rows={8} rowHeight={48} tableClassName={styles.matrix} />;
  if (!data.rows.length) return <p>まだ記録がありません。毎月 16 日に前月 16 日〜15 日の分を記録します</p>;

  const accounts = data.accounts.map(a => ({ ...a, ...accountAxes(a.name) }));
  const corps = orderedAxis(accounts.map(a => a.corp_code), "corp", data.axes);
  const banks = orderedAxis(accounts.map(a => a.bank_name), "bank", data.axes);
  const keys = axis === "corp" ? corps : banks;
  const labels = axis === "corp" ? corps.map(corporationName) : banks;
  const months = new Map<string, Map<string, number | null>>();
  for (const row of data.rows) {
    if (!months.has(row.closing_date)) months.set(row.closing_date, new Map());
    months.get(row.closing_date)!.set(row.mf_account_id, row.balance);
  }
  const dates = [...months.keys()].sort();
  const read = (date: string, id: string) => months.get(date)?.get(id) ?? null;
  const cell = (date: string, corp?: string, bank?: string) =>
    sum(accounts.filter(a => (!corp || a.corp_code === corp) && (!bank || a.bank_name === bank))
      .map(a => read(date, a.mf_account_id)));
  const totals = dates.map(date => cell(date));
  const grouped = keys.map(key => dates.map(date => axis === "corp" ? cell(date, key) : cell(date, undefined, key)));
  const notes = accounts.flatMap(account => {
    const missing = dates.some(date => read(date, account.mf_account_id) === null);
    if (!missing) return [];
    const name = accountDisplayName(account.name);
    const first = dates.find(date => read(date, account.mf_account_id) !== null);
    return [first
      ? `${name}は ${closingLabel(first).replace(/15日$/, "")}からの記録です。`
      : `${name}はまだ記録がありません。`];
  });

  return <div className={styles.trend}>
    <fieldset className={styles.trendChoices} aria-label="表示">
      <span aria-hidden="true">表示</span>
      <label><input type="radio" name="balance-trend-axis" checked={axis === "corp"} onChange={() => setAxis("corp")} />法人別</label>
      <label><input type="radio" name="balance-trend-axis" checked={axis === "bank"} onChange={() => setAxis("bank")} />銀行別</label>
    </fieldset>
    <TrendChart dates={dates} labels={labels} grouped={grouped} totals={totals} />
    <div className={styles.trendScroll} role="region" aria-label="締め日ごとの残高" tabIndex={0}>
      <StickyTable className={`garden-table-own ${styles.trendTable}`}>
        <thead><tr>{[...headers, ...labels].map((label, i) => <th key={i} scope="col">{label}</th>)}</tr></thead>
        <tbody>{dates.map((date, i) => {
          const total = totals[i];
          const previous = totals[dates.indexOf(previousClosing(date))];
          const delta = total.value === null || previous?.value == null ? null : total.value - previous.value;
          const open = expanded === date;
          const toggle = () => setExpanded(open ? null : date);
          const detailId = `balance-trend-detail-${date}`;
          return <Fragment key={date}>
            <tr className={styles.trendMonth} data-stripe={i % 2} onClick={toggle}>
              <th scope="row"><button type="button" aria-expanded={open} aria-controls={open ? detailId : undefined}>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
                  <rect x="1.5" y="1.5" width="13" height="13" rx="2" /><path d={open ? "M4 8h8" : "M4 8h8M8 4v8"} />
                </svg>{closingLabel(date)}
              </button></th>
              <td><Money amount={total} /></td>
              <td className={delta === null ? undefined : delta > 0 ? styles.increase : delta < 0 ? styles.decrease : styles.unchanged}>
                {delta === null ? "—" : <>{deltaLabel(delta)} 円{(total.partial || previous.partial) && <sup className={styles.trendMark}>※</sup>}</>}
              </td>
              {grouped.map((values, j) => <td key={keys[j]}><Money amount={values[i]} /></td>)}
            </tr>
            {open && <tr><td className={styles.trendDetails} colSpan={headers.length + labels.length} id={detailId}>
              <div className={styles.trendDetailScroll} role="region" aria-label={closingLabel(date) + "の法人別・銀行別口座残高"} tabIndex={0}>
                <table className={`garden-table garden-table-own ${styles.trendTable}`}>
                  <thead><tr><th scope="col">法人</th>{banks.map(bank => <th key={bank} scope="col">{bank}</th>)}<th scope="col">合計</th></tr></thead>
                  <tbody>{corps.map((corp, j) => <tr key={corp} data-stripe={j % 2}><th scope="row">{corporationName(corp)}</th>
                    {banks.map(bank => {
                      const balances = accounts.filter(a => a.corp_code === corp && a.bank_name === bank);
                      return <td key={bank}>{balances.length ? balances.map(a => {
                        const value = read(date, a.mf_account_id);
                        return <div key={a.mf_account_id}>{value === null ? "—" : yen(value)}</div>;
                      }) : "—"}</td>;
                    })}
                    <td><Money amount={cell(date, corp)} /></td>
                  </tr>)}</tbody>
                  <tfoot><tr><th scope="row">合計</th>{banks.map(bank => <td key={bank}><Money amount={cell(date, undefined, bank)} /></td>)}<td><Money amount={total} /></td></tr></tfoot>
                </table>
              </div>
            </td></tr>}
          </Fragment>;
        }).reverse()}</tbody>
      </StickyTable>
    </div>
    {notes.length > 0 && <ul className={styles.trendNotes}>
      <li>記録の無い口座は「—」。※は、一部の口座の記録がそろっていない金額です。</li>
      {notes.map(note => <li key={note}>{note}</li>)}
    </ul>}
  </div>;
}
