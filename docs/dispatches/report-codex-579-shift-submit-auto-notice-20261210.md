# Codex-579 シフト提出の自動通知 実装報告

- 変更ファイル
  - `src/lib/shift/service.server.ts` — 手動通知と自動通知で対象者の判定と送信処理を共用。
  - `src/lib/shift/auto-notice.server.ts` — 日本時間の1日・13〜15日の判定、通知文、重複防止、dry run。
  - `src/app/api/cron/shift-auto-notice/route.ts` — 認証付き GET、dry run の日付指定、実行上限120秒。
  - `src/lib/shift/auto-notice.test.ts`、`src/app/api/cron/shift-auto-notice/route.test.ts` — 自動通知11件、API 4件。
- 検証は `npx vitest run src/lib/shift src/app/api/cron` が17ファイル・105件すべて成功。 `npx tsc --noEmit -p .` も成功。
- LINE は月4回分で、1日のLINE連携済み対象者数に、13・14・15日それぞれのLINE連携済み未提出者数を加えた通数。連携済み対象者が100人なら月最大400通。
- Vercel は cron 未登録のため、自動呼び出しは現時点で0回／日。対象日だけに登録した場合は月4回、対象日は1回／日、ほかの日は0回／日。
- 同時実行での二重送信を防ぐため、送信前に既存の通知履歴テーブルへ日付・通知種別ごとの実行枠を1行記録する。実行枠の確保後に処理が中断した場合も、同日の再呼び出しはスキップする。
