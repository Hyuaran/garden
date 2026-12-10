# Codex-577 公式LINEの一斉送信 実装報告

即時・予約送信とも、500件ごとのLINE送信結果を社員ごとに保存します。同じLINEに紐づく社員は全員記録し、送信件数は従来どおりLINEの宛先単位で集計します。送信履歴と完了した予約の詳細では、失敗した人を先頭に表示します。予約一覧に表示する完了分は直近100件です。

## 変更ファイル

- Migration（未適用） `supabase/migrations/20261210000577_line_broadcast_recipients.sql`
- 即時送信 `src/app/api/system/line/manage/route.ts`、`route.test.ts`
- 共通送信処理・型・予約送信（`src/lib/line/`） `broadcast-recipients.server.ts`、`tags.ts`、`scheduled.ts`、`scheduled.server.ts`、`scheduled.server.test.ts`
- 画面（`src/app/system/line/`） `BroadcastRecipients.tsx`、`LineManager.tsx`、`ScheduledBroadcasts.tsx`、`settings.test.tsx`、`ScheduledBroadcasts.test.tsx`

## 検証

- `npx vitest run src/lib/line src/app/system/line src/app/api/system/line` は24ファイル・204件すべて成功。
- `npx tsc --noEmit -p .` はエラー0件。
- 定期処理・再取得の追加によるVercel呼び出しの増分は0回／日。完了予約の取得は既存の一覧API内で実行。
- git、computer-use、ブラウザ、本番DBの操作および外部サービスへの実送信は未実施。
