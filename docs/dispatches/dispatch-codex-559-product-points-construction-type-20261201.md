# Codex-559 付与ポイント表：工事種別（新規／事業者変更・転用）で点数を分ける（2026-12-01）

## 東海林さんの指示（2026-12-01）
- 12 月から docomo光：**新規 1.4P／事業者変更・転用 1.3P**（白地）。新しく「工事種別」での区別が要る
- 「新設 流用」は新規に入れる（了承）
- 工事種別の空欄は不可の運用。万が一空欄なら**指摘したい**（点数を決めずに知らせる）

## 今の作り
- 表 `soil_product_points`（product・channel・start_date・end_date・total_points・toss_points・kintone_names …）。重なり禁止の制約 `soil_product_points_no_overlap`（product の名前のキー・channel・期間）
- 点数の選び方 `src/lib/product-points/index.ts` の `pointFor(rows, {channel, orderDate, productName})`
- 使っている所：Kintone 顧客一覧（app10）の付与件数 `public/kintone/garden-fuyo-points.js` → `GET /api/kintone/product-points`（`src/lib/product-points/kintone-points.ts`）／管理表ポータル `src/app/system/kanri/_lib/kanri-points.server.ts`／配信文 v3 `src/app/system/_lib/call-report-v3.server.ts`／画面 `/soil/product-points`
- 顧客一覧の工事種別＝フィールド `ドロップダウン_39`（ラベル「工事種別」・値＝新設　新規／新設　流用／事業者変更／転用　他社転用／転用　自社転用）と `m_work_type`（工事種別（マスタ）・文字列）

## やること
### A. 表（migration は書くだけ・Claude が当てる）`supabase/migrations/20261201000562_soil_product_points_construction_type.sql`
- 列 `construction_type text`（null＝工事種別を問わない／`'新規'`／`'事業者変更・転用'`）。check で 3 通りに限る
- 重なり禁止の制約に `coalesce(construction_type,'')` を足す（同じ商材・獲得方法・期間でも工事種別が違えば別の行）
- `soil_product_point_at` を使っているなら同じく工事種別を受け取る

### B. 選び方（`src/lib/product-points/index.ts`）
- 工事種別の分け方の関数を 1 か所に：`新設　新規`・`新設　流用`・`新規`→「新規」／`事業者変更`・`転用　他社転用`・`転用　自社転用`・`転用`→「事業者変更・転用」（全角・半角の空白はどちらも）。それ以外の値はそのまま返さず「不明」
- `pointFor` に `constructionType` を足す：その商材・獲得方法・期間に工事種別つきの行があるときは、**工事種別が一致する行だけ**を使う（空欄・不明なら null＝点数なし＋理由「工事種別が空です」／「工事種別が分かりません（値）」）。工事種別つきの行が無い商材は今のまま（工事種別を見ない）
- 戻り値か別の関数で、点数が決まらない理由を返せるようにする

### C. 使っている所
- `public/kintone/garden-fuyo-points.js`：`ドロップダウン_39`（空なら `m_work_type`）を `construction` として送る。変わったときに計算し直す欄（`changes`）にも足す。理由が「工事種別が空です」のときは付与件数・トス付与件数を入れず、ヘッダーに「工事種別が空です。入力してください（docomo光は工事種別で点数が変わります）」と出す
- `/api/kintone/product-points`（`kintone-points.ts`）：`construction` を受け取り、結果に理由を返す
- 管理表ポータル・配信文 v3：顧客一覧の記録を読むところで工事種別も読み、`pointFor` に渡す。工事種別が要るのに空・不明の案件は点数に入れず、「要確認（工事種別なし）n 件」を今の注意書きと同じ所に出す
- `/soil/product-points` の画面：表に「工事種別」の列（空＝「すべて」）。編集の小窓で選べる（すべて／新規／事業者変更・転用）。並びは同じ商材・獲得方法の中で すべて→新規→事業者変更・転用

### D. データ（Claude が本番で入れる・Codex は書かない）
- docomo光 2026-12-01〜：白地 新規 1.4／事業者変更・転用 1.3、LP 新規 1.1／事業者変更・転用 1.0（LP＝白地−0.3）、アライアンスは工事種別なしの 0.2 のまま

### E. テスト
- 工事種別の分け方（5 つの値・空白の違い・不明）、`pointFor`（工事種別つきの行がある商材／無い商材／空欄で null と理由）、Kintone の JS（送る値・空欄の知らせ）、API、管理表・配信文の「要確認」、画面の列と編集

## 守ること
- **git 操作禁止**・**ブラウザ・computer-use 禁止**・**本番 DB と Kintone への書き込み禁止**
- 画面の文字はきちんとした日本語・ライト／ダーク・改行は LF
- `src/app/api/system/call-ingest`・`call-report/cron`・`call-metrics-pdf`・`supabase/migrations/20261201000561_*` は別の作業（Codex-558）が触っているので**読みもしない**
- 長い説明は不要・ファイルは必要な範囲だけ読む

## 確かめ
- `npx vitest run src/lib/product-points src/app/soil/product-points src/app/system/kanri src/app/system/_lib src/app/api/kintone public/kintone` が緑、`npx tsc --noEmit` でエラーなし

## 報告
`docs/dispatches/report-codex-559-product-points-construction-type-20261201.md`
