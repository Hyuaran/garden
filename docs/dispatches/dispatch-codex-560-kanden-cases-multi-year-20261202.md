# Codex-560 関電 案件一覧：受注した年度を複数選べるように・件数の行を整える（2026-12-02）

## 東海林さんの指摘（2026-12-02）
- 「受注した年度」が 1 つしか選べない（ラジオ）→ 複数選べるように
- 「件数 146 件 ／ 写メあり 113 件　理由列を表示」の表記がガタついていて美しくない（チェックボックスが文字の上に乗っている）

## 今の作り
- 画面 `src/app/leaf/kanden/KandenCases.tsx`：`BoxSelect label="受注した年度" multiple={false}`、`year: number`。URL は `caseListHref(year, tab, search)`（`cases.ts`）＝ `?year=2026&tab=…`
- サーバー `page.tsx`（`query.year`）→ `readCaseList(year, …)`（`case-queries.server.ts`）→ RPC `leaf_kanden_case_page(p_year integer, p_tab, p_query, p_counts)`（最新の定義は `supabase/migrations/20261201000560_leaf_kanden_status_tabs_urgent.sql` 99 行目〜）と `leaf_kanden_tab_counts(p_year integer)`（同 18 行目〜）。`case-list-actions.ts` の `loadCaseList(year, …)`
- 年度＝4/1〜翌 3/31（`fiscalYear`）
- `src/app/leaf/kanden/entry/` の事務入力にも同じ関数を使っている所があれば、年度 1 つの呼び方は壊さない

## やること
### A. 年度を複数
- `BoxSelect` を `multiple`（既定の複数選択・「すべて選択／すべて解除」つき）にする。初期値は今年度だけ（今と同じ）
- URL：`?years=2025,2026`（並びは新しい順）。古い `?year=2026` も読めるようにする（1 つの年度として）
- migration（書くだけ・Claude が当てる）`supabase/migrations/20261202000564_leaf_kanden_case_page_years.sql`：
  - `leaf_kanden_case_page(p_years integer[], p_tab text, p_query jsonb, p_counts boolean)` と `leaf_kanden_tab_counts(p_years integer[])` を新しく作る（年度の条件＝受注日がどれかの年度の 4/1〜翌 3/31）。中身は 560 の定義をそのまま写し、年度の条件だけ変える
  - 今の `integer` 版は消さずに、新しい配列版を `array[p_year]` で呼ぶ形に置き換える（ほかの呼び出し元が壊れないように）
  - `grant`／`revoke` は今の関数と同じ
  - **SQL の関数本体は必ず `$$ … $$`**（`$` 1 つは不可。前回これで本番が壊れかけた）
- `readCaseList`・`loadCaseList`・`page.tsx`・`caseListHref`・`KandenCases` を `years: number[]` に。`loadCaseList` の年度の確かめ（1000〜9999 の整数）は配列の各要素に。空の配列は今年度にする
- `InitialUrlView` の `key` も年度の並びで変わるように

### B. 件数の行
- `summary` を、口座残高の明細（`src/app/bud/bank/TransactionDetail.tsx` の `statBox`）と同じ「数字の箱」にする：箱 2 つ＝「件数」「写メあり」（1 行目に小さな見出し・2 行目に大きな数字＋「件」・数字は右ぞろえ）。CSS は `src/app/soil/soil.module.css` か `case-dialog.module.css` に、bank の `.statBox` と同じ値で足す（ライト／ダーク両方。色は今ある変数だけ）
- 「理由列を表示」：チェックボックスと文字を **横 1 行**にして、箱の並び（高さ）にそろえる。DataTable の `.topRow .controls > label` が縦並び（grid）にしているので、この label だけ横並びの class を付ける（DataTable の共通 CSS は変えない）

### C. テスト
- `KandenCases.test.tsx`：年度を 2 つ選ぶと `?years=…` に進む・古い `?year=` を読む・件数の箱 2 つ・チェックボックスが同じ行
- `src/app/leaf/kanden` と `src/lib/leaf-kanden` の既存テストが緑

## 守ること
- **git 操作禁止**・**ブラウザ・computer-use 禁止**・**本番 DB への書き込み禁止**（migration は書くだけ）
- `src/app/system/_components/SystemTabs/`・`src/app/leaf/kanden/entry/EntryFlow.tsx`・`entry.module.css`・`supabase/migrations/20261202000563_*` は Claude が同時に触っているので**読みもしない**
- 画面の文字はきちんとした日本語・改行は LF・長い説明は不要

## 確かめ
- `npx vitest run src/app/leaf src/lib/leaf-kanden` が緑、`npx tsc --noEmit` でエラーなし

## 報告
`docs/dispatches/report-codex-560-kanden-cases-multi-year-20261202.md`
