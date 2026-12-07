# Codex-567 コール集計修正報告（2026-12-07）

- 表Bは、入電応答・折り返しが集計開始日より前の顧客記録に一致した場合、JSTの日付で判定し、対象外に計上します。該当件数を計算メモに出し、画面とPDFの定義に追記しました。変更は `lp-funnel.ts`、`lp-funnel-view.ts`。
- 人別表は、WEB応答・発信・通話秒数のいずれかが1以上の在籍者を、FileMakerや申込みの行に出ていない場合に追加します。従業員IDと正規化名で重複を防ぎます。変更は `call-metrics-merge.ts`。
- コール0件の行は通話時間を「-」で表示し、画面とPDFの定義も更新しました。変更は `CallMetricsClient.tsx`、`call-metrics-pdf.tsx`。
- 回帰テストは `lp-funnel.test.ts`、`call-metrics-merge.test.ts`、`call-metrics-pdf.test.tsx`、`page.test.tsx`、`call-metrics-work-span-migration.test.ts`。

## Migration

`20261207000567_innovera_talk_within_work_span.sql` は `system_innovera_metrics` の既存の引数・返却形式・実行権限を維持します。Rootの氏名またはFileMaker名を履歴の氏名と空白除去後に照合し、従業員・日別に最初の開始から最後の終了（終了が空なら開始）までのJSTの範囲を作ります。範囲内に始まったWEB以外の通話秒数を合計し、該当する履歴がない日の寄与は0です。WEB各指標・未割当・回線別集計は従来の範囲です。

12/7の1日分では、`idx_system_call_history_call_date` で履歴日、`idx_system_innovera_call_metrics_cover` で通話開始時刻の範囲を絞れる形です。履歴側は日別範囲を先に集約し、固定内線の担当者は内線ごとに1回解決します。固定内線と回線別の集計は事前集約を維持し、時刻依存の内線割当だけ既存の内線索引で通話単位に照合します。本番DBへの適用・実行計画の計測は行っていません。

API・定期実行の追加はなく、Vercel呼び出しの増分は0回/日です。

## 検証

- `npx vitest run src/app/system/_lib src/app/system/call-metrics src/app/api/system/call-report` は26ファイル・200件すべて成功。スナップショットの更新なし。
- `npx tsc --noEmit -p .` は成功。
