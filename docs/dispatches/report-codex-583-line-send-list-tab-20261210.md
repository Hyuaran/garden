# Codex-583 公式 LINE 送信一覧

「一斉送信」の右に「送信一覧」を追加。直近90日の記録を日時の降順で表示し、種類・送り方で絞り込めます。題名・本文で検索でき、行を押すと送信先・宛先別の結果・送信内容を確認できます。一斉送信タブの履歴は作成者のある行に限定しました。

## 変更ファイル

- `src/app/system/line/` の `LineManager.tsx`、`SendList.tsx`、`BroadcastRecipients.tsx`、`settings.test.tsx`
- `src/app/api/system/line/send-list/` の `route.ts`、`route.test.ts`
- `src/lib/line/` の `send-list.ts`、`send-list.test.ts`、`tags.server.ts`
- `src/lib/auth/system-view-scopes.ts`、`src/app/system/_components/DataTable/DataTable.tsx`

## 一覧に入れた送信

- 一斉送信（手動・送信処理が完了した予約）、雇用契約書のお知らせ（自動）
- シフト提出のお知らせ・提出リマインド（自動）、シフト提出のお願い・確定のお知らせ（手動）
- 出勤表のシフト連絡・試し送り（手動）

個人別の送信記録は種類・対象日または対象月・本文・送信時刻の分でまとめ、行の日時にはその中の最新時刻を表示します。未紐づけ・ブロックで送信を試みていない記録は集計対象外です。

## 送信記録がないもの

- あいさつ文の試し送信
- マイナンバー差し戻し通知
- 入社手続きの LINE 確認コード
- 従業員向け LINE の自動返信（友だち追加・連携案内・連携完了時のあいさつ文・シフト等の案内）

## 検証

- `npx vitest run src/lib/line src/app/system/line src/app/api/system/line src/lib/shift` は43ファイル、336件成功。
- `npx tsc --noEmit -p .` は成功。
- Vercel 呼び出しは送信一覧を開くたびに1回、更新を押すたびに1回。1日10回開いて5回更新する場合は送信一覧 API が15回。定期呼び出しは0回。
- 既存テーブルを使用。git・ブラウザ・computer-use の操作、本番 DB の操作、実送信は行っていません。
