import { expect, it } from "vitest";
import { caseListHref, caseYearsFromQuery, fiscalYear } from "./cases";

import { kandenTab, orderTab } from "@/lib/leaf-kanden/tabs";

it("年度は日本時間の4月1日から切り替わる", () => {
  expect(fiscalYear(new Date("2026-03-31T14:59:59Z"))).toBe(2025);
  expect(fiscalYear(new Date("2026-03-31T15:00:00Z"))).toBe(2026);
});

it("タブと年度をURLに含め、不正なタブはエントリー待ちを使う", () => {
  expect(kandenTab("completed")).toBe("完了");
  expect(kandenTab("差し戻し")).toBe("差し戻し");
  expect(orderTab("保留")).toBe("差し戻し");
  expect(kandenTab(["completed"])).toBe("エントリー待ち");
  expect(kandenTab("forms")).toBe("エントリー待ち");
  const url = new URL(caseListHref([2024, 2026, 2024], "キャンセル", "山田"), "https://example.test");
  expect(url.pathname).toBe("/leaf/kanden");
  expect(Object.fromEntries(url.searchParams)).toEqual({ years: "2026,2024", tab: "キャンセル", q: "山田" });
});

it("新しい年度URLを優先して整列し、年度がなければ今年度を使う", () => {
  expect(caseYearsFromQuery("2025,2026,2025,0999,2026.5", "2024", 2027)).toEqual([2026, 2025]);
  expect(caseYearsFromQuery("", undefined, 2027)).toEqual([2027]);
});
