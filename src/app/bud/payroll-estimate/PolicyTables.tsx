import DataTable, { type DataColumn } from "@/app/system/_components/DataTable/DataTable";
import { createCrewPolicy, yen, type PolicyCalc } from "@/lib/bud/crew-policy";
import styles from "./payroll-estimate.module.css";
import policyStyles from "./crew-policy.module.css";

const percent = (rate: number) => (rate * 100).toLocaleString("ja-JP") + "%";
const signed = (amount: number | null) => amount === null ? "—" : amount === 0 ? "0" : (amount > 0 ? "+" : "−") + Math.abs(amount);
type Rule = { label: string; detail: string };

const ruleColumns: DataColumn<Rule>[] = [
  { id: "label", label: "項目", type: "text", value: row => row.label },
  { id: "detail", label: "条件・適用内容", type: "text", value: row => row.detail, wrap: true },
];

function Rules({ rows }: { rows: Rule[] }) {
  return <DataTable rows={rows} columns={ruleColumns} rowKey={row => row.label}
    defaultSort={{ id: "", direction: "asc" }} searchable={false} />;
}

export default function PolicyTables({ calc, baseWage }: { calc: PolicyCalc; baseWage: number | null }) {
  const { ranks, closer, toss, incentives, attendanceMinutes } = calc;
  const { goldDemotion } = closer;
  const { promotion, demotion } = toss;
  const label = (id: string) => ranks.find(rank => rank.id === id)?.label ?? id;
  const floor = (id: string) => yen(ranks.find(rank => rank.id === id)?.reviewFloor ?? closer.minWage);
  const columns: DataColumn<(typeof closer.grades)[number]>[] = [
    { id: "id", label: "段階", type: "text", value: row => row.id },
    { id: "min", label: "時間効率", type: "number", value: row => row.min ?? -1, render: row =>
      row.min === null ? closer.grades.at(-2)?.min?.toFixed(2) + "未満" : row.min.toFixed(2) + "以上" },
    ...ranks.map((rank): DataColumn<(typeof closer.grades)[number]> => ({
      id: rank.id, label: rank.label, type: "number", value: row => row.adjustments[rank.id] ?? "",
      render: row => signed(row.adjustments[rank.id]),
    })),
  ];
  const closerRules = [
    { label: "時給の範囲", detail: ranks.map(rank => rank.label + " " + yen(rank.min) + (rank.max === rank.min ? "" : "〜" + yen(rank.max))).join("、") },
    { label: "下限・上限", detail: `下限は ${yen(closer.minWage)}、上限は ${yen(closer.maxWage)}。ゴールドは ${floor("gold")} を下回らず、他のランクは査定後の時給に対応するランクになります。` },
    { label: "査定対象", detail: `時間効率は付与ポイント ÷ 稼働時間。昇給は ${closer.minHours} 時間以上が対象。${closer.minHours} 時間未満は付与ポイントを ${closer.minHours} 時間で割り、昇給に届いた段階で査定します。降給は稼働時間にかかわらず対象です。` },
    { label: "ゴールドの降格", detail: `時間効率 ${goldDemotion.belowEfficiency} 未満が ${goldDemotion.months} か月続いた月から ${label(goldDemotion.nextRank)}（${yen(toss.fixedWages.silver)}）。初回は ${goldDemotion.firstGraceMonths} か月の猶予があり、再任時は猶予なし。基準以上の月で連続回数を数え直します。` },
  ];
  const tossRules = [
    { label: "固定時給", detail: Object.entries(toss.fixedWages).map(([id, wage]) => label(id) + " " + yen(wage)).join("、") },
    { label: "昇格", detail: `トス効率 ${toss.efficiency} 以上または ${toss.sales} 成約以上。翌実績月から、その月の締めの役職一覧に従い、兼任は ${label(promotion.rankByClosingRole.dual)}、クローザーは ${label(promotion.rankByClosingRole.closer)} になります。` },
    { label: "シルバー（トス専任）の降格", detail: `トス効率 ${toss.efficiency} 未満かつ ${toss.sales} 成約未満が ${demotion.exclusiveMonths} か月続いた月から ${label(demotion.exclusiveNextRank)}。` },
    { label: "シルバー（兼任）の降格", detail: `${demotion.dualGraceMonths} か月の猶予後、${demotion.dualStartMonth} か月目からトス専任（時給 ${yen(toss.fixedWages.silver)}）。` },
    { label: "ブロンズの退職打診", detail: `トス効率 ${toss.efficiency} 未満かつ ${toss.sales} 成約未満の場合、営業の判断用に印を付けます。` },
  ];
  const { startup, referral } = incentives;
  const incentiveRules = [
    { label: "トス専任", detail: `1 成約ごとに ${yen(incentives.tossPerSale)}。` },
    { label: "クローザー件数", detail: incentives.closerPoints.map(([points, amount]) => points + "P 以上 " + yen(amount)).join("、") },
    { label: "当月取消率", detail: incentives.cancellation.map(([rate, payout]) => percent(rate) + "以上で " + percent(payout) + "支給").join("、") },
    { label: "社長賞（クローザーと社員）", detail: incentives.presidentAwards.map((amount, index) => index + 1 + "位 " + yen(amount)).join("、") },
    { label: "紹介", detail: `1 名につき ${yen(referral.amount)}。紹介者の入社月の ${referral.payAfterMonths} か月後の月末払い。` },
    { label: "スタートアップ", detail: `研修 ${startup.hours} 時間は基本時給と差額の合計で ${yen(startup.targetWage)}。${baseWage === null ? "" : "現在の基本時給 " + yen(baseWage) + " での差額は " + yen(createCrewPolicy(calc).startupIncentive(baseWage)) + "。"}月途中で達した場合、その月の残りは ${yen(startup.remainderWage)}。` },
    { label: "勤怠", detail: `${attendanceMinutes} 分単位。` },
  ];
  return <section className={`${styles.table} ${policyStyles.tables}`}>
    <h2>計算に使う表</h2>
    <h3>クローザー用</h3>
    <p>査定幅（円）　＋は昇給、−は降給、0 は現状維持、— は該当なし。</p>
    {/* 段階×ランクの決まった表なので、並べ替え・絞り込みは付けず、画面の幅に 8 列が収まる表にする */}
    <div className={policyStyles.gradeWrap} tabIndex={0} aria-label="クローザー用の査定幅">
      <table className={policyStyles.gradeTable}>
        <thead><tr>{columns.map(column => <th key={column.id} scope="col">{column.label}</th>)}</tr></thead>
        <tbody>{closer.grades.map(row => <tr key={row.id}>
          {columns.map((column, index) => <td key={column.id} className={index === 0 ? undefined : policyStyles.num}>
            {column.render ? column.render(row) : String(column.value(row))}</td>)}
        </tr>)}</tbody>
      </table>
    </div>
    <Rules rows={closerRules} />
    <h3>トス用</h3>
    <p>トス効率 ＝（付与ポイント ÷ {toss.pointsPerSale}）÷ 稼働時間。</p>
    <Rules rows={tossRules} />
    <h3>インセンティブ</h3>
    <Rules rows={incentiveRules} />
  </section>;
}
