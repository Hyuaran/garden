# Codex-588 実装報告（2026-12-11）

1. 電気の受注は、顧客一覧の受注日集計に、対象期間にJSTで登録された前確OKのうち `CV_受注連携` が連携済みでない分を加算。連携前・後とも1件になることをモックで確認した。ヒカリのプロ（226）・フレッツ（251）はコード・型・既存テストデータに同欄の定義を確認できなかったため、補完は電気（235）のみ。実アプリの項目定義は未照会。
2. 有効顧客数は、表Bと共通の電話番号照合・除外判定を使い、照合した最新記録の登録日が集計開始日より前なら対象外とした。12/10 21時の電気窓口で対応7人・有効5人・71.4％を再現し、画面の定義文も更新した。
3. au光プラスのマスタが空なら、申込プラン名からタイプ1・3を補完する。締めExcelと同じ判定を共用し、補完できなければ本文に「⚠au光プラス（タイプ未入力）1件」と表示する。管理表の通常取得項目に申込プラン名の追加はなく、既存の取得データで件数・点数の変動はない。プラン名を含む入力では、補完できた案件だけ増えることを管理表テストで確認した（1件・1.6P増）。
4. 実績日・立ち上げ日・リトライ日が同じ案件を配信の全欄から除外した。12/11のSoftbank光0.7Pが外れ、リトライ日が12/06のエネワンガス0.2Pと当日分0.4Pで合計0.6P。管理表では同日リトライ案件も集計する。

## 変更ファイル

- `src/app/system/_lib/` の `lp-kintone.ts`、`lp-context.server.ts`、`lp-funnel.ts`、`lp-funnel-view.ts`、`call-report-counts.server.ts`、`call-report.ts`、`call-report-v3.ts`、`call-report-v3.server.ts`
- `src/lib/product-points/index.ts`、`src/lib/bud/payroll-monthly/workbook.ts`
- `src/app/system/_lib/` の `lp-kintone.test.ts`、`lp-context.server.test.ts`、`call-report-counts.server.test.ts`、`call-report-v3.test.ts`、`call-report-v3.server.test.ts`、および `src/app/system/kanri/_lib/soil-points.test.ts`

前確OKの日付には、配信内訳と同じJST登録日を採用した。連携済みの判定はKintoneのフラグに依存し、2アプリの読み取りをまたぐ連携の瞬間は同一時点の集計を保証できない。

Vercelの配信cronは現行の11回/日、今回の追加は0回/日。既存のKintone取得に項目を追加した。

## 検証

- `npx tsc --noEmit -p .` は通過。
- `npx vitest run src/app/system src/lib/product-points src/lib/bud` は1,722件成功、8件スキップ、1件失敗。今回の4点と管理表の回帰テストは通過した。失敗は変更対象外の `mypage/__tests__/page.test.tsx:157` で、読み込み表示の期待値「読み込み中です…」に対して実際は「読み込んでいます」だった。
- スナップショットファイルの更新なし。既存の本文テストの警告期待値は、変更3のタイプ未入力表示に合わせた。
- DBの更新・外部サービスへの実送信なし。
