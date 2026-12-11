import { describe, expect, it } from "vitest";
import { reportEmployeeCount, reportWorkSeconds, reportOrders, reportPoints, reportRanking, telemaEmployees } from "./call-report-v3";
import { kotReportHours } from "./call-report-v3.server";
import { buildCallReport } from "./call-report";
import { normalizeCallMetricsRpc, summarizeCallMetrics } from "./call-metrics";
import type { PointRow } from "@/lib/product-points";

const date = "2026-11-10";
const employee = (name: string, current_team: string | null, code: string) => ({ name, current_team, kot_employee_id: code });
const people = [employee("宮永 ひかり", "宮永チーム", "1"), employee("小泉 翔", "小泉チーム", "2"), employee("石原 孝志朗", "石原チーム", "3"), employee("新人 花子", "新人チーム", "4"), employee("上田 太郎", "宮永チーム", "5"), employee("無所属 太郎", null, "6")];
const metric = (name: string, acquired: number, toss: number) => normalizeCallMetricsRpc({ employee_metrics: [{ employee_name: name, call_count: 2, acquired_count: acquired, toss_count: toss }] }, { from: date, to: date, listName: null, employeeName: null }).employeeMetrics[0];
const row = (product: string, channel: PointRow["channel"], report_group: PointRow["report_group"], total_points: number): PointRow => ({ id: product, category: "kaisen", toss_points: 0, closer_points: total_points, unit_price: null, has_option: null, sort_order: 0, note: null, updated_at: date, updated_by: null, product, kintone_names: [], channel, report_group, total_points, start_date: date, end_date: null });
const record = (fields: Record<string, string>) => Object.fromEntries(Object.entries(fields).map(([k, value]) => [k, { value }]));

describe("本文v3の集計", () => {
  it("四チームのリーダーを含め、上田とチーム無しを時間と人数から除く", () => {
    expect(telemaEmployees(people)).toHaveLength(4);
    const codes = new Map(people.map((p, i) => [String(i), p.kot_employee_id]));
    const scheduled = (employeeKey: string, start = "10:00", end = "18:00", breaks: { start: string; end: string }[] = []) => ({ date, employeeKey, clockInSchedule: date + "T" + start + "+09:00", clockOutSchedule: date + "T" + end + "+09:00", startEndBreakSchedule: breaks });
    const raw = [{ date, dailySchedules: [
      scheduled("0", "10:00", "18:00", [{ start: date + "T12:00+09:00", end: date + "T13:00+09:00" }]),
      scheduled("1"),
      { date, employeeKey: "2", clockOutSchedule: date + "T18:00+09:00" },
      { date, employeeKey: "3", clockInSchedule: date + "T10:00+09:00" },
      scheduled("4"), scheduled("5"),
    ] }];
    expect(kotReportHours(raw, date, people, codes)).toBe(15);
    expect(kotReportHours([], date, people, codes)).toBe(0);
    expect(kotReportHours([{ date, dailySchedules: [scheduled("0", "10:00", "11:30")] }], date, people, codes)).toBe(2);
    // 休憩の予定が無い人は startEndBreakSchedule の欄そのものが無い（実物）→ 休憩 0 分で数える
    expect(kotReportHours([{ date, dailySchedules: [{ date, employeeKey: "0", clockInSchedule: date + "T10:00+09:00", clockOutSchedule: date + "T17:00+09:00" }] }], date, people, codes)).toBe(7);
    expect(() => kotReportHours([{ date, dailySchedules: [scheduled("0", "bad")] }], date, people, codes)).toThrow();
    expect(reportEmployeeCount([metric("宮永　ひかり", 0, 0), metric("小泉 翔", 0, 0), metric("上田 太郎", 0, 0), metric("無所属 太郎", 0, 0)], people)).toBe(2);
    // 平均コール数/ｈの時間も人数と同じ人だけ（前確の上田・チーム無しは外す）
    const worked = (name: string, hours: number) => ({ ...metric(name, 0, 0), workSeconds: hours * 3600 });
    expect(reportWorkSeconds([worked("宮永　ひかり", 5), worked("小泉 翔", 3), worked("上田 太郎", 7), worked("無所属 太郎", 2)], people)).toBe(8 * 3600);
    expect(() => kotReportHours(raw, "2026-11-11", people, codes)).toThrow();
    expect(() => kotReportHours([{ date, employeeCode: "1", employeeKey: "1" }], date, people, codes)).toThrow();
  });
  it("獲得とトスを前確OKと独立して順位付けし、同数全員とゼロ非表示を扱う", () => {
    expect(reportRanking([metric("南薗 太郎", 2, 0), metric("宮永 ひかり", 2, 0), metric("宮本 桃華", 0, 4)])).toBe("\n\n当日獲得ランキング1位\nクローザー：2件 南薗さん・宮永さん\nトス：4件 宮本さん");
    expect(reportRanking([metric("宮本 桃華", 0, 4)])).not.toContain("クローザー");
    expect(reportRanking([metric("南薗 太郎", 2, 0)])).not.toContain("トス：");
    expect(reportRanking([metric("南薗 太郎", 0, 0)])).toBe("");
  });
  it("当日の受注と獲得方法・キャンセル除外・クレカ代替欄を扱う", () => {
    const customer = (extra: Record<string, string>) => record({ 受注日: date, 実績日: date, 実績可否: "可", 商材名区分2: "コラボ", 事業名: "自社", ...extra });
    const orders = reportOrders([customer({}), customer({ B_リスト名: "WEB_ヒカリのプロ" }), customer({ 事業名: "アライアンス" }), customer({ 商材ステータス: "キャンセル" }), customer({ 実績日: "2026-11-09" }), customer({ 実績可否: "" }), customer({ 事業名: "他社" })], date);
    expect(orders.map(o => o.channel)).toEqual(["hakuchi", "lp", "alliance"]);
    expect(reportOrders([record({ 紹介日: date, 商材名区分2: "カード" })], date, true)[0].channel).toBe("hakuchi");
    expect(reportOrders([record({ 日付_4: date, ドロップダウン_12: "カード", 文字列__1行__14: "アライアンス" })], date, true)[0].channel).toBe("alliance");
    expect(reportOrders([record({ 日付_4: date, ドロップダウン_12: "カード", 事業名: "自社", リスト名: "WEB_カード" })], date, true)[0].channel).toBe("lp");
  });
  it("当日受注と立ち上げを別の行に出し、実績可否が否の案件を省く", () => {
    const customer = (extra: Record<string, string>) => record({ 受注日: date, 実績日: date, 実績可否: "可", 商材名区分2: "コラボ", 事業名: "自社", ...extra });
    const orders = reportOrders([
      customer({}),
      customer({ 受注日: "2026-11-09", 立ち上げ日: date, B_リスト名: "WEB_ヒカリのプロ", 商材名区分2: "NURO" }),
      customer({ 立ち上げ日: date, 実績可否: "否" }),
      customer({ 立ち上げ日: date }),
      customer({ 実績日: "" }),
    ], date);
    expect(orders.map(o => o.kind)).toEqual(["today", "tachiage", "tachiage"]);
    const result = reportPoints(orders, [row("コラボ", "hakuchi", "collab", 1.1), row("NURO", "lp", "nuro", 1.4)]);
    expect(result.text).toBe("\n\n【テレマ全体】\n合計件数：3.6P\n白地：1.1P\n　コラボ1.1P（コラボ 1件）\n立ち上げ：2.5P\n　白地-コラボ1.1P（コラボ 1件）\n　LP-NURO1.4P（NURO 1件）");
  });
  it("管理会社回収の受注は「管理会社回収」の行に出し、合計に含める", () => {
    const customer = (extra: Record<string, string>) => record({ 受注日: "2026-11-09", 実績日: date, 実績可否: "可", 商材名区分2: "コラボ", 事業名: "自社", ...extra });
    const orders = reportOrders([
      customer({ 管理会社回収日: date }),
      customer({ 立ち上げ日: date }),
      customer({ 立ち上げ日: "2026-11-09", 管理会社回収日: date, B_リスト名: "WEB_ヒカリのプロ", 商材名区分2: "NURO" }),
    ], date);
    expect(orders.map(o => o.kind)).toEqual(["kaishu", "tachiage", "kaishu"]);
    const result = reportPoints(orders, [row("コラボ", "hakuchi", "collab", 1.1), row("NURO", "lp", "nuro", 1.2)]);
    expect(result.text).toBe("\n\n【テレマ全体】\n合計件数：3.4P\n立ち上げ：1.1P\n　白地-コラボ1.1P（コラボ 1件）\n管理会社回収：2.3P\n　白地-コラボ1.1P（コラボ 1件）\n　LP-NURO1.2P（NURO 1件）");
  });
  it("12/11の同日リトライ立ち上げを除き、前日以前のリトライは立ち上げに含める", () => {
    const day = "2026-12-11";
    const customer = (product: string, retryDate?: string) => record({
      実績日: day, 実績可否: "可", 商材名区分2: product, 事業名: "自社", B_リスト名: "WEB_窓口",
      ...(retryDate ? { 立ち上げ日: day, リトライ日: retryDate } : {}),
    });
    const orders = reportOrders([
      customer("Softbank光", day), customer("エネワンガス", "2026-12-06"), customer("当日受注"),
    ], day);
    const result = reportPoints(orders, [
      row("Softbank光", "lp", "collab", 0.7), row("エネワンガス", "lp", "denki", 0.2), row("当日受注", "lp", "collab", 0.4),
    ]);
    expect(orders).toHaveLength(2);
    expect(result.text).toContain("合計件数：0.6P\nLP：0.4P");
    expect(result.text).toContain("立ち上げ：0.2P\n　LP-でんき0.2P（エネワンガス 1件）");
    expect(result.text).not.toContain("Softbank光");
  });
  it("ポイント表の合計付与Pと配信の内訳を使い、ゼロを消し不明商材を警告する", () => {
    const orders = reportOrders([record({ 受注日: date, 実績日: date, 実績可否: "可", 商材名区分2: "コラボ", 事業名: "自社" }), record({ 受注日: date, 実績日: date, 実績可否: "可", 商材名区分2: "au光プラス", 事業名: "自社" })], date);
    const result = reportPoints(orders, [row("コラボ", "hakuchi", "collab", 1.2)]);
    expect(result.text).toBe("\n\n【テレマ全体】\n合計件数：1.2P\n白地：1.2P\n　コラボ1.2P（コラボ 1件）");
    expect(reportPoints([], []).text).toBe("\n\n【テレマ全体】\n合計件数：0.0P");
    expect(result.text).not.toContain("AU0");
    expect(result.warnings).toEqual(["⚠au光プラス（タイプ未入力）1件"]);
  });
  it("ポイント表の商品名でまとめ、件数の降順と同数なら商品名順で表示する", () => {
    const orders = reportOrders(["BB光", "Ichi光", "AI光", "Ichi光の別名"].map(product => record({
      受注日: date, 実績日: date, 実績可否: "可", 商材名区分2: product, 事業名: "自社",
    })), date);
    const result = reportPoints(orders, [
      row("BB光", "hakuchi", "collab", 1.2),
      { ...row("Ichi光", "hakuchi", "collab", 1.1), kintone_names: ["Ichi光の別名"] },
      row("AI光", "hakuchi", "collab", 1.5),
    ]);
    expect(result.text).toBe("\n\n【テレマ全体】\n合計件数：4.9P\n白地：4.9P\n　コラボ4.9P（Ichi光 2件・AI光 1件・BB光 1件）");
    expect(result.warnings).toEqual([]);
  });
  it("事業を指定順に並べ、開始受付を除きフレッツを出し、LP受注率を出さない", () => {
    const m = normalizeCallMetricsRpc({ metrics: [{ call_count: 172 }] }, { from: date, to: date, listName: null, employeeName: null });
    const codes: Record<string, string> = { "ヒカリのプロ": "hikari-pro", "電気お申込み受付窓口": "denki-uketsuke", "フレッツ": "flets" };
    const business = (bizName: string) => ({ bizCode: codes[bizName], bizName, inbound: 15, outbound: 7, reportCustomers: { handled: 17, effective: 13 }, customerOrders: 1 });
    m.lp = { businesses: ["フレッツ", "電気お申込み受付窓口", "ヒカリのプロ"].map(business) as NonNullable<typeof m.lp>["businesses"], totals: null, notes: [], unregisteredExtensionSummary: null };
    m.reportV3 = { employeeCount: 7, hours: 109, points: "", ranking: "", warnings: [] };
    const text = buildCallReport(summarizeCallMetrics(m), new Date(date + "T06:00:00Z"), m).text!;
    expect(text).toContain("【アウトテレマ】従業員7名／109ｈ／総コール172回");
    expect(text).toContain("平均コール数/ｈ：-");
    expect(text).toContain("有効顧客率：76.5％（13件）");
    expect(text).not.toContain("電気開始受付センター");
    expect(text.indexOf("■ヒカリのプロ")).toBeLessThan(text.indexOf("■電気お申込み受付窓口"));
    expect(text.indexOf("■電気お申込み受付窓口")).toBeLessThan(text.indexOf("■フレッツ"));
    expect(text.split("■").slice(1).join("■")).not.toContain("受注率：");
  });
  it("商材名区分2 で表に無いときは「商材区分2（マスタ）」で探す（タイプなしの au光プラス）", () => {
    const rec = (fields: Record<string, string>) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, { value: v }]));
    const orders = reportOrders([
      rec({ 受注日: date, 実績日: date, 実績可否: "可", 事業名: "自社", B_リスト名: "", 商材名区分2: "au光プラス", m_product: "au光プラス タイプ3", ドロップダウン_18: "auひかりプラス　タイプ1　ホーム1G", 商材ステータス: "" }),
      rec({ 受注日: date, 実績日: date, 実績可否: "可", 事業名: "自社", 商材名区分2: "au光プラス", ドロップダウン_18: "auひかりプラス　タイプ１　ホーム1G" }),
      rec({ 受注日: date, 実績日: date, 実績可否: "可", 事業名: "自社", B_リスト名: "", 商材名区分2: "au光プラス", m_product: "", 商材ステータス: "" }),
    ] as never, date);
    const row = (product: string, total: number) => ({ id: product, product, channel: "hakuchi", category: "kaisen", report_group: "au", start_date: date, end_date: null, total_points: total, toss_points: 0.2, closer_points: total - 0.2, unit_price: null, has_option: null, kintone_names: [], sort_order: 0, note: null, updated_at: date, updated_by: null });
    const result = reportPoints(orders, [row("au光プラス タイプ3", 2.0), row("au光プラス タイプ1", 1.6)] as never);
    expect(result.text).toContain("合計件数：3.6P");
    expect(result.warnings).toEqual(["⚠au光プラス（タイプ未入力）1件"]);
  });
});

it("配信文では工事種別なし・不明の受注を加算せず注意書きを出す", () => {
  const customer = (extra: Record<string, string>) => record({
    受注日: date, 実績日: date, 実績可否: "可", 商材名区分2: "docomo光", 事業名: "自社", ...extra,
  });
  const orders = reportOrders([
    customer({ ドロップダウン_39: "新設　新規" }),
    customer({ m_work_type: "転用　他社転用" }),
    customer({}),
    customer({ ドロップダウン_39: "未分類" }),
  ], date);
  const result = reportPoints(orders, [
    { ...row("docomo光", "hakuchi", "collab", 1.4), construction_type: "新規" },
    { ...row("docomo光", "hakuchi", "collab", 1.3), construction_type: "事業者変更・転用" },
  ]);
  expect(result.text).toContain("合計件数：2.7P");
  expect(result.warnings).toEqual(["⚠要確認（工事種別なし）2 件"]);
});
