# Codex-562 コール集計：論点まとめ 1・2・4 の直し（2026-12-04）

作業ツリー：C:\garden\a-bloom-008
**git は触らないでください（ブランチ・add・commit をしない）。コミットは人間側が行います。**
**computer-use・ブラウザは使わないでください。** 長い説明は不要です。ファイルは必要な範囲だけ読んでください。

## 背景
毎時のコール集計（Chatwork 配信文・PDF・画面 /system/call-metrics）で、営業から指摘が出た。

## 直すこと

### 1. 電気の行を 1 つにまとめる（PDF・画面・配信文）
- Kintone 239（LP事業マスタ）で「稼働中」の行に、電気が 2 行ある：
  - `denki-uketsuke`「電気開始受付センター」：回線 lines＝166・133、customer_app＝235、parent_biz 空
  - `denki-kaishi`「電気お申込み受付窓口」：lines 空、customer_app＝235、parent_biz＝`denki-uketsuke`
- 両方とも顧客アプリ 235 を読むので、PDF の「事業別の小計」などで申込みが 2 行に二重に出る。
- **直し方**：`src/app/system/_lib/lp-kintone.ts` の `loadLpScope()` で、239 の `parent_biz` を読み（BIZ_FIELDS に足す）、
  **回線が無く parent_biz が稼働中の別の行を指している行は、親の行に 1 つにまとめる**。
  - まとめた行の bizCode＝親のコード（`denki-uketsuke`）・回線＝親の回線・customerApp＝親・recordOrder＝親
  - **表示名 bizName＝子の名前（「電気お申込み受付窓口」）**（LP が子に切り替わったため。正しい名前はこちら）
  - `LpScopeBusiness` に `orderListNames: string[]`（顧客一覧のリスト名 `WEB_〇〇` の〇〇として受け付ける名前）を足し、親の元の名前・子の名前の両方を入れる
- `src/app/system/_lib/call-report.ts` の `buildLpBlock` にある電気の特別扱い（`denkiName`・`code === "denki-uketsuke" ? denkiName : …`）は、上の直しで要らなくなるので消し、行の bizName をそのまま出す。並びは `["hikari-pro","denki-uketsuke","flets"]` のまま。
- `src/app/system/_lib/lp-funnel-view.ts` の `LP_FUNNEL_START_NOTE` の「電気開始受付センター＝2026-08-21〜」を「電気お申込み受付窓口＝2026-08-21〜」に。

### 4. 顧客一覧の受注が窓口に結びつかない
- `loadLpCustomerOrderCounts()`（lp-kintone.ts）は `B_リスト名 === "WEB_" + bizName` で結びつけている。
- 実データのリスト名：電気＝`WEB_電気開始受付センター`、フレッツ＝`WEB_フレッツ西日本LP`（bizName は「フレッツ光 お申し込み窓口」）→ **フレッツの受注は一度も数えられていない**。
- **直し方**：結びつけは `orderListNames` のどれかに一致すれば OK にする。
  - `orderListNames` は「bizName」＋（まとめた場合）親の元の名前＋次の定数の別名：
    `const LP_ORDER_LIST_ALIASES: Record<string, string[]> = { flets: ["フレッツ西日本LP"] };`（コメントに「顧客一覧のリスト名が窓口名と違うもの・2026-12-04 確認」）
- 結びつかないリスト名は今まで通り `unmatchedLpOrders` に入れる。

### 2. 平均コール数/ｈ を稼働時間で割る（配信文）
- 今は `call-report.ts` の `平均コール数/ｈ` が「総コール ÷ KING OF TIME の予定時間（1 行目の ○ｈ）」。
- **直し方**：「総コール ÷ 稼働時間の合計」にする。稼働時間の合計＝`metrics.employeeMetrics` の `workSeconds` の合計（名前が「（内線未登録）」で始まる行は除く）÷3600。0 なら「-」。四捨五入して整数＋「回」（今と同じ見た目）。
- **1 行目の「従業員n名／○ｈ／総コール」の ○ｈ はそのまま変えない**（別に話し合い中）。

### 6. 席（内線）の自動割り当てを早めに出す
- `public.system_innovera_infer_daily_extension`（最新の定義は `supabase/migrations/20261201000561_innovera_inferred_daily_extension.sql`）は、
  FileMaker の架電番号と INNOVERA の発信が **10 件以上一致**しないと席を割り当てない。そのため架電を始めたばかりの人（17:53 開始→18:05 の配信）は「（内線未登録）」と出る。
- **直し方**：新しい migration（`supabase/migrations/20261204000562_innovera_infer_extension_min3.sql`）で関数を作り直し、`s.match_count >= 10` を **`>= 3`** にする。それ以外の条件（過半数・ライバル・固定内線の除外）は変えない。`begin; … commit;` と権限（revoke／grant service_role）も元と同じに。

## テスト
- 既存のテストを直し、次を足す：
  - loadLpScope：子（回線なし・parent_biz あり）が親にまとまり、名前＝子・コード＝親・orderListNames に両方の名前
  - loadLpCustomerOrderCounts：`WEB_電気開始受付センター`・`WEB_電気お申込み受付窓口`・`WEB_フレッツ西日本LP` がそれぞれ正しい窓口に数えられる
  - 配信文：平均コール数/ｈ＝総コール÷稼働時間合計（内線未登録の行を除く）・稼働時間 0 なら「-」
  - `call-report-v3.server.test.ts` のスナップショットが変わる場合は、変わった理由を報告に書く
- `npx vitest run src/app/system` と `npx tsc --noEmit -p .` が通ること。

## 報告
`docs/dispatches/report-codex-562-call-report-ronten-20261204.md` に、変えたファイル・テスト結果（件数）・迷ったところを短く。
