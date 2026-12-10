# Codex-581 公式 LINE 一斉送信の送る順

文章と画像を上下に移動できるようにしました。即時送信・予約送信・確認・送信履歴・予約詳細に並び順を反映し、確認後に文章の位置を差し替えた送信は署名検証で拒否します。雇用契約のお知らせは既存の共通関数を引き続き使います。

## 変更ファイル

- `src/app/system/line/` の `BroadcastImageFields.tsx`、`LineManager.tsx`、`ScheduledBroadcasts.tsx`、`ScheduledBroadcasts.test.tsx`、`settings.test.tsx`
- `src/app/api/system/line/manage/` の `route.ts`、`route.test.ts`
- `src/lib/line/` の `broadcast-images.ts`、`staff-client.ts`、`staff-client.test.ts`、`scheduled.ts`、`scheduled.server.ts`、`scheduled.server.test.ts`
- Migration は `supabase/migrations/20261210000581_line_broadcast_order.sql`。既存レコードは文章が先頭になります。適用は未実施です。

## 検証

- `npx vitest run src/lib/line src/app/system/line src/app/api/system/line` は25ファイル・226件すべて成功。
- `npx tsc --noEmit -p .` はエラー0件。
- Vercel 呼び出しの増分は0回／日。既存の対象 cron は予約送信が288回／日、雇用契約のお知らせが1回／日です。
- 検証はローカルのモックで実施しました。本番 DB、LINE、Storage への接続や外部サービスへの実送信はありません。
