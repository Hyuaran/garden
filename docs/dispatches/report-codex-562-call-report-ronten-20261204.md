# Codex-562 コール集計 修正報告（2026-12-04）

## 変更ファイル

- `src/app/system/_lib/lp-kintone.ts`：電気を親コード・親回線・子の表示名で1行に統合。電気の新旧リスト名とフレッツの別名で受注を計上し、未一致の受注は警告に残す。
- `src/app/system/_lib/call-report.ts`、`lp-funnel-view.ts`：統合後の窓口名を表示。配信文の時間当たり平均には内線未登録を除いた稼働時間の合計を使う。冒頭の時間は KING OF TIME の予定時間。
- `supabase/migrations/20261204000562_innovera_infer_extension_min3.sql`：内線推定の最低一致件数を10件から3件に変更。既存の判定条件と権限を元の関数定義と照合済み。DBへの適用は未実施。
- 同 `_lib` のテスト：`lp-kintone.test.ts`、`lp-funnel.test.ts`、`lp-context.server.test.ts`、`call-metrics-merge.test.ts`、`call-report.test.ts`、`call-report-v3.test.ts`、`call-report-v3.server.test.ts`、`__snapshots__/call-report-v3.server.test.ts.snap`。

## 判断と検証

- 配信スナップショットは統合済みの電気1行を入力にし、予定109時間と稼働43時間を区別した。総コール172回を稼働43時間で割り、時間当たり平均が2回から4回になった。
- Vercelの追加呼び出しは0回/日。既存コール配信cronは設定上11回/日。
- `npx vitest run src/app/system` は212ファイル成功・6ファイルスキップ、1,490件成功・8件スキップ。今回の主要4ファイルを個別に再実行し、38件成功。
- `npx tsc --noEmit -p .` は成功。
