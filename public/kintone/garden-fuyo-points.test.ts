import { createRequire } from "node:module";
import { expect, it } from "vitest";

const { buildQuery, applyResult } = createRequire(import.meta.url)("./garden-fuyo-points.js") as {
  buildQuery: (record: Record<string, { value: string }>) => string | null;
  applyResult: (record: Record<string, { value: string }>, result: { points: number | null; toss?: number | null; reason?: string }, name: string) => string;
};

it("実績日を優先し、空の場合は受注日を使う", () => {
  const record = {
    商材名区分2: { value: "商材A" }, m_product: { value: "商材B" },
    事業名: { value: "自社" }, B_リスト名: { value: "WEB_広告" },
    実績日: { value: "2026-11-20" }, 受注日: { value: "2026-11-19" },
    付与件数: { value: "1" }, 顧客氏名: { value: "送信対象外" },
  };
  expect(Object.fromEntries(new URLSearchParams(buildQuery(record)!))).toEqual({
    product: "商材A", master: "商材B", business: "自社", list: "WEB_広告", date: "2026-11-20", construction: "",
  });
  record.実績日.value = "";
  expect(new URLSearchParams(buildQuery(record)!).get("date")).toBe("2026-11-19");
});

it("該当なしは現在の値を維持し、ゼロは反映する", () => {
  const record = { 付与件数: { value: "1.3" } };
  expect(applyResult(record, { points: null }, "商材A"))
    .toBe("付与ポイント表に無い商材です（商材A）。Garden の付与ポイント表に追加してください。");
  expect(record.付与件数.value).toBe("1.3");
  expect(applyResult(record, { points: 0 }, "商材A")).toBe("");
  expect(record.付与件数.value).toBe("0");
});

it("トス付与件数を表から入れ、トス分が無いときも空欄にせず 0 にする", () => {
  const record = { 付与件数: { value: "" }, トス付与件数_Garden: { value: "" } };
  applyResult(record, { points: 1.5, toss: 0.2 }, "商材A");
  expect(record).toEqual({ 付与件数: { value: "1.5" }, トス付与件数_Garden: { value: "0.2" } });
  applyResult(record, { points: 1.3, toss: 0 }, "商材A");
  expect(record.トス付与件数_Garden.value).toBe("0");
  applyResult(record, { points: 1.3 }, "商材A");
  expect(record.トス付与件数_Garden.value).toBe("0");
});

it("工事種別を優先して送り、空欄ならマスタを使う", () => {
  const record = {
    商材名区分2: { value: "docomo光" }, 実績日: { value: "2026-12-01" },
    ドロップダウン_39: { value: "新設　流用" }, m_work_type: { value: "転用" },
    付与件数: { value: "" },
  };
  expect(new URLSearchParams(buildQuery(record)!).get("construction")).toBe("新設　流用");
  record.ドロップダウン_39.value = "　";
  expect(new URLSearchParams(buildQuery(record)!).get("construction")).toBe("転用");
});

it("工事種別が空のときは既存の点数を消して入力を案内する", () => {
  const record = { 付与件数: { value: "1.4" }, トス付与件数_Garden: { value: "0.2" } };
  expect(applyResult(record, { points: null, reason: "工事種別が空です" }, "docomo光"))
    .toBe("工事種別が空です。入力してください（docomo光は工事種別で点数が変わります）");
  expect(record).toEqual({ 付与件数: { value: "" }, トス付与件数_Garden: { value: "" } });
});
