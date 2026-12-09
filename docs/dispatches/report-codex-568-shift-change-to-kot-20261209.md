# Codex-568 実装報告（2026-12-09）

- 本人の確定シフトの4入口で同じ小窓を使い、承認なしで変更を保存する。本人・確定月・日本時間の締切・既存の提出ルール・理由をサーバーで検証する。
- 送信済みの日は KING OF TIME に1人1日分を送る。出勤は理由付きの PUT、休みは DELETE。停止中は待機し、未送信月は Garden に保存して既存の月次送信の対象にする。Chatwork は Garden の通知用トークンを使い、宛先が未指定なら開発ルームに送る。
- 責任者画面に欠勤入力が必要な日、月ごとの変更記録、日別セルの印と最終変更理由を追加した。

## 変更ファイル

- 画面は `src/app/system/shift/{MyShift,ConfirmedShiftDays,ShiftManager,ShiftChangeHistory}.tsx`、`shift-change.module.css`、`shift.css`。
- API と定期処理は `src/app/api/{system/shift/my,liff/shift,cron/shift-change-pending}/route.ts`、`vercel.json`。
- 保存・判定・外部連携は `src/lib/shift/{change,change.server,route.server,service.server,kot-push.server}.ts`、`src/lib/relay/types.ts`、`src/app/root/_lib/kot-api.ts`。
- テストは `src/lib/shift/{change,change.server,route}.test.ts`、`src/app/system/shift/{MyShift-tabs,Shift}.test.tsx`、`src/app/api/cron/shift-change-pending/route.test.ts`。

## Migration と呼び出し回数

- `supabase/migrations/20261209000568_shift_change.sql` に履歴・送信結果・欠勤確認用の列、理由の制約、RLS と service_role 限定の権限を定義した。確定行・希望行・履歴を同一トランザクションで保存する。送信待ちの日は既存の一括送信から外し、同じ人・同じ日の待機分を古い順に処理する。
- Vercel の定期呼び出しは日本時間 10:01 と 18:31 の **1日2回**。待機0件なら各回の DB 読み取りは1回。画面の定期取得は0回で、手動呼び出しが本人の変更送信1件につき1回増える。KING OF TIME の送信には中継の係 1.5.0 以上が必要。

## 検証

- 指定範囲の Vitest は **22ファイル・116件成功**。KING OF TIME と Chatwork はモックで検証した。
- `npx tsc --noEmit -p .` は成功。
- Migration の実DBでの実行と画面の実機確認は未実施。git、computer-use、ブラウザは使用せず、KING OF TIME・Chatwork・LINE への実送信は行っていない。
