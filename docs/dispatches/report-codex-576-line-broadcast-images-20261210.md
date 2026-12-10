# Codex-576 実装報告（2026-12-10）

- `src/app/system/line/{LineManager,ScheduledBroadcasts,BroadcastImageFields}.tsx` で、最大4枚の画像選択・取り外しと、送信確認・送信履歴・予約詳細の見本表示を追加。アップロード中は送信・予約を確定できない。
- `src/app/api/system/line/manage/route.ts` と `src/lib/line/{broadcast-images.ts,broadcast-images.server.ts,scheduled.ts,scheduled.server.ts,staff-client.ts}` で、画像の検証、保存、署名、即時・予約送信に対応。LINE へは本文、画像の順で同じリクエストに入れ、従来どおり1人につき1通と数える。
- Migration は `supabase/migrations/20261210000576_line_broadcast_images.sql`。画像列、公開バケット `line-images`、検証前の非公開バケット `line-images-staging` を作成する。公開後に画像を外す操作は添付解除。アップロードの中断などで未使用ファイルが Storage に残る場合がある。
- テスト変更は `src/lib/line/{broadcast-images.test.ts,scheduled.server.test.ts}`、`src/app/api/system/line/manage/route.test.ts`、`src/app/system/line/settings.test.tsx`。
- `npx vitest run src/lib/line src/app/system/line src/app/api/system/line` は24ファイル・202件すべて成功。`npx tsc --noEmit -p .` も成功。画面操作はモックを使った DOM テストで確認した。
- Vercel の増分は、アップロードの開始と確定で画像1枚につき2回。4枚なら8回、1日に合計10枚を上げる運用なら20回/日。画像なしなら増分0回。既存予約 cron は5分ごと（288回/日）。端末の画像アップロードと LINE・画面の画像取得は Storage に直接アクセスする。
- git・computer-use・ブラウザは未使用。本番 DB・Storage は未操作で、migration はファイル作成のみ。LINE・KING OF TIME・Chatwork への実送信は未実施。
