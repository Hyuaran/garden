# Codex-574 実装報告（2026-12-10）

- `src/lib/line/richmenu.ts` に宮永チームを追加。4ボタンの左下は宮永さん、右下は石原チームのリーダー。シフト変更時の案内は宮永さん。石原・小泉チームは既存の並びを維持し、`telema` の表示名から宮永チームを外した。
- `src/lib/line/richmenu-image.server.tsx` と `src/app/system/line/RichMenuSettings.tsx` を更新。画像、設定画面、作り直し・付け替えに共通のグループ定義が反映される。
- テスト更新は `src/lib/line/richmenu.test.ts`、`src/lib/line/richmenu-sync.test.ts`、`src/lib/line/contact-roster.test.ts`、`src/app/system/line/settings.test.tsx`。
- Migration 不要。リポジトリの SQL では `system_line_richmenu.group_key` は `text not null` で、値の制限なし。
- 指定の Vitest は 45 ファイル、323 件すべて成功。`npx tsc --noEmit -p .` も成功。
- Vercel 呼び出しの増分は 0 回/日。既存の手動操作とイベント処理を利用する。本番では設定画面からリッチメニューの再反映が必要。
- git・computer-use・ブラウザは未使用。本番 DB 操作、LINE・KING OF TIME・Chatwork への実送信は未実施。
