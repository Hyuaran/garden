# Codex-582 公式 LINE 一斉送信のメッセージカード

テキストと画像を合わせて1〜5件、カード単位で追加・移動・削除できます。確認・履歴・予約詳細はカードの順で表示し、即時送信と予約送信もその順を使います。定型文は最初のテキストカードに入り、{名前} は各テキストで宛先ごとに差し込みます。既存の予約・履歴と雇用契約書の自動送信は旧形式に対応しています。

## 変更ファイル

- `src/app/system/line/` の `BroadcastImageFields.tsx`、`LineManager.tsx`、`ScheduledBroadcasts.tsx`、`ScheduledBroadcasts.test.tsx`、`settings.test.tsx`
- `src/app/api/system/line/manage/` の `route.ts`、`route.test.ts`
- `src/lib/line/` の `broadcast-images.ts`、`broadcast-messages.ts`、`broadcast-messages.server.ts`、`broadcast-messages.test.ts`、`broadcast-recipients.server.ts`、`staff-client.ts`、`scheduled.ts`、`scheduled.server.ts`、`scheduled.server.test.ts`
- Migration は `supabase/migrations/20261210000582_line_broadcast_messages.sql`。ファイル作成のみで適用は未実施です。

## 検証

- `npx vitest run src/lib/line src/app/system/line src/app/api/system/line src/app/api/cron` は29ファイル・242件すべて成功。
- `npx tsc --noEmit -p .` はエラー0件。
- Vercel の定期呼び出しの増分は0回／日。既存の予約送信 cron は288回／日、雇用契約書の通知 cron は1回／日。
- 画面操作はローカルのテストで検証しました。git、computer-use、ブラウザ、本番 DB・Storage への操作、LINE・KING OF TIME・Chatwork への実送信は未実施です。
