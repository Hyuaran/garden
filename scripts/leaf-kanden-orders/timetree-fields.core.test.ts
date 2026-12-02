import { describe, expect, it } from "vitest";
import { parseTimeTreeEvent, parseTimeTreeKanriNo, parseTimeTreeTitle } from "./timetree-fields.core";

const SALES = ["山根", "萩尾", "辻", "瀧", "佐藤", "神田", "田中", "河野", "井上"];

describe("TimeTree のタイトルから営業とお客様名", () => {
  it.each([
    ["①②山根　サイガタカシさま", "山根", "サイガタカシ"],
    ["③④萩尾　ホッカホッカテイヒガシオオシマテン様", "萩尾", "ホッカホッカテイヒガシオオシマテン"],
    ["⑥⑦辻󠄀 ツナミタツヤ様", "辻", "ツナミタツヤ"],
    ["①瀧オオノトシコ様", "瀧", "オオノトシコ"],
    ["瀧①モリマサエイジ様", "瀧", "モリマサエイジ"],
    ["⑤佐藤 ハッタノブヨシ 様", "佐藤", "ハッタノブヨシ"],
    ["★①②神田　ハナトミサオ様", "神田", "ハナトミサオ"],
    ["★①② 田中 イダシゲル様", "田中", "イダシゲル"],
    ["➅➆河野　ヤマダタロウ様", "河野", "ヤマダタロウ"],
    ["③河野　リスト外フジイタカオ", "河野", "フジイタカオ"],
    ["【急】①②井上　カネミツフーズ様", "井上", "カネミツフーズ"],
    ["①②ウエハラヒロキ瀧様", "瀧", "ウエハラヒロキ"],
    ["①山根　キタムラマツセイサクショ別拠点", "山根", "キタムラマツセイサクショ"],
    ["②芝本　ホリカワ　ヨシオ", "芝本", "ホリカワヨシオ"],
    ["①②株式会社コレット様", null, "株式会社コレット"],
  ])("%s", (title, sales, name) => {
    expect(parseTimeTreeTitle(title, SALES)).toEqual({ sales, name });
  });

  it("タイトルが空なら名前も空", () => {
    expect(parseTimeTreeTitle("", SALES)).toEqual({ sales: null, name: null });
  });
});

describe("TimeTree のメモから管理番号", () => {
  it.each([
    ["・本日 2/4件です。\n・管理番号 1522290\n・獲得業種 飲食店", "1522290"],
    ["・管理番号　１５２２２９０", "1522290"],
    ["・管理番号 PD1505129（2）", "1505129"],
    ["・管理番号 1615504の別拠点", null],
    ["・管理番号 1517639(別拠点)", null],
    ["・管理番号 1529911他", null],
    ["・管理番号 リスト外", null],
    ["・管理番号 0000000", null],
    ["メモなし", null],
  ])("%s", (note, expected) => {
    expect(parseTimeTreeKanriNo(note)).toBe(expected);
  });
});

it("予定 1 件をまとめて読む", () => {
  expect(parseTimeTreeEvent({ title: "①萩尾　シマタニヒサコ様", note: "・管理番号 1527105" }, SALES))
    .toEqual({ sales: "萩尾", name: "シマタニヒサコ", kanriNo: "1527105" });
});
