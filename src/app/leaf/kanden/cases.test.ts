import { expect, it } from "vitest";
import { caseListHref, fiscalYear } from "./cases";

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
  const url = new URL(caseListHref(2024, "キャンセル", "山田"), "https://example.test");
  expect(url.pathname).toBe("/leaf/kanden");
  expect(Object.fromEntries(url.searchParams)).toEqual({ year: "2024", tab: "キャンセル", q: "山田" });
});
