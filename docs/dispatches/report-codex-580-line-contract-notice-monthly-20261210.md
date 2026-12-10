# Codex-580 実装報告

- `src/lib/line/contract-notice.server.ts` に初営業日の判定、実行時の定型文・宛先取得、同月同題名の重複防止、送信履歴、設定エラー時の Garden 通知、dry プレビューを追加しました。
- `src/app/api/cron/line-contract-notice/route.ts` に認証付き GET と dry 専用の日付指定を追加しました。
- `src/lib/line/contract-notice.server.test.ts` と `src/app/api/cron/line-contract-notice/route.test.ts` にテストを追加しました。
- `npx vitest run src/lib/line src/app/api/cron` は16ファイル・120件すべて成功。うち今回追加は16件です。`npx tsc --noEmit -p .` も成功しました。
- Vercel の追加呼び出しは現時点で自動実行0回/日です。cron 登録後は毎日14:00 JST（05:00 UTC）に1回/日の見込みです。
- dry は保存済みのタグ所属を参照します。通常実行は手動送信と同様に自動タグを同期します。祝日の判定は既存のカレンダーに従い、収録範囲は2027年までです。
- Git 操作、cron 登録、migration、本番 DB アクセス、外部サービスへの実送信は行っていません。
