# Codex-592 実装報告（2026-12-11）

- `src/lib/shift/change-report.ts`、`change-report.server.ts`、`auto-notice.server.ts` で、手続き日の日本時間による集計と Chatwork の文面を実装。月次の当月・前月は月末21:00で締め、画面の月表示は月末まで集計する。
- `src/app/api/cron/shift-change-report/route.ts` に認証・定時判定・文面確認・試し送信を追加。期間・種類で実行枠を確保し、試し送信には別枠と開発ルームを使用する。送信エラー時も実行枠を保持する。
- `src/app/system/shift/ShiftManager.tsx`、`ShiftChangeReport.tsx`、`src/app/api/system/shift/change-report/route.ts`、`src/lib/auth/system-view-scopes.ts` に「変更の集計」タブ・取得 API・閲覧設定を追加。既定は manager・admin・super_admin。
- migration `20261211000593_shift_change_report.sql` で閲覧設定と集計用の索引を追加。既存の通知枠の `shift` 列には値の制約がないため、週次・月次の値をそのまま使用する。
- `sent`、`garden_only`、送信待ちで最終結果が未確定の `pending` を算入。失敗や送信前の取り消しに相当する `failed` と一斉定休日を除外。既存の状態に独立した取り消し値はない。有給からの変更は合計のみ算入する。
- Vercel の呼び出しは定時登録後の平年で年約93回、1日平均約0.25回・最大2回。画面はタブ表示、期間変更、手動更新ごとに1回。今回の定時登録・DB 適用・外部送信は0回。
- テストは `change-report.test.ts`、`ShiftChangeReport.test.tsx` を追加し、`permission-registry.test.ts`、`system-view-integration.test.tsx` を更新。対象4ファイルの計95件が成功。
- `npx vitest run src` の再実行は7,417件成功、1件失敗、32件スキップ。失敗は並行作業中の `src/app/bud/payroll-estimate/CrewPolicy.test.tsx` の月表示テスト。現在の作業ツリーで同ファイルを単独再実行すると3件とも成功。
- `npx tsc --noEmit -p .` は最終確認で成功（型エラー0件）。
