// 公式 LINE の画面で出す名前の形を 1 か所にそろえる（例：「東海林 美琴」＝姓と名の間は半角スペース 1 つ）。
export function personName(name: unknown) {
  return String(name ?? "").trim().replace(/\s+/g, " ");
}
