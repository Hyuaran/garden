import { normalizeKanriNo } from "../../src/lib/leaf-kanden/kanri-no";

// TimeTree の予定のタイトル「①②山根　サイガタカシさま」・メモ「・管理番号 1522290」から
// 営業・お客様名・管理番号を拾う（2026-12-02）。書き方の揺れ：
//   丸数字が営業名の前後どちらにもある（瀧①モリマサエイジ様）・空白が無い（①瀧オオノトシコ様）
//   ➅➆ のような別の丸数字・【急】・「リスト外」が名前の前に付く・敬称が無い
export type TimeTreeFields = { sales: string | null; name: string | null; kanriNo: string | null };

const MARKS = /^[\s\d★☆①-⑳㉑-㉟㊱-㊿➀-➓❶-❿⓪-⓿,，、.．・~〜\-－‐]+/u;
const TAGS = /^(?:【[^】]*】|\[[^\]]*\]|リスト外|リスト内|奪還|再獲得|飛び込み)\s*/u;
const HONORIFIC = /\s*(?:様|さま|サマ|さん|殿|御中)\s*$/u;

function clean(text: string): string {
  // 辻󠄀 の異体字セレクタ（U+E0100 など）は落として「辻」にそろえる
  return text.normalize("NFKC").replace(/[\u{E0100}-\u{E01EF}︀-️]/gu, "").trim();
}

function sorted(names: readonly string[]): string[] {
  return names.map(clean).filter(Boolean).sort((a, b) => b.length - a.length);
}

function stripFront(text: string): string {
  let rest = text;
  for (let before = ""; before !== rest;) {
    before = rest;
    rest = rest.replace(MARKS, "").replace(TAGS, "");
  }
  return rest;
}

export function parseTimeTreeTitle(title: string, knownSales: readonly string[]): Omit<TimeTreeFields, "kanriNo"> {
  let rest = stripFront(clean(title));
  let sales: string | null = null;
  const known = sorted(knownSales).find((name) => rest.startsWith(name));
  if (known) {
    sales = known;
    rest = rest.slice(known.length);
  } else {
    const head = rest.match(/^(\p{Script=Han}{1,3})\s+/u);
    if (head) {
      sales = head[1];
      rest = rest.slice(head[0].length);
    }
  }
  let name = stripFront(rest).replace(HONORIFIC, "").replace(/別拠点$/u, "");
  // 営業名が後ろに付いた書き方（ウエハラヒロキ瀧様・リヨウイカリ様瀧）
  const tail = sorted(knownSales).find((sale) => name.endsWith(sale) && name.length > sale.length);
  if (tail) {
    sales ??= tail;
    name = name.slice(0, -tail.length).replace(HONORIFIC, "");
  }
  name = name.replace(/\s+/g, "");
  return { sales, name: name || null };
}

export function parseTimeTreeKanriNo(note: string): string | null {
  const line = clean(note).split("\n").find((text) => text.includes("管理番号"));
  // 「1615504の別拠点」「1529911他」「リスト外」は、その案件の番号ではないので拾わない
  const match = line?.match(/管理番号\s*[:：]?\s*((?:PD)?\d{6,9}(?:\s*\(\d+\))?)\s*$/i);
  const number = match ? normalizeKanriNo(match[1]) : null;
  return number && number !== "0" ? number : null;
}

export function parseTimeTreeEvent(event: { title: string; note: string }, knownSales: readonly string[]): TimeTreeFields {
  return { ...parseTimeTreeTitle(event.title, knownSales), kanriNo: parseTimeTreeKanriNo(event.note) };
}
