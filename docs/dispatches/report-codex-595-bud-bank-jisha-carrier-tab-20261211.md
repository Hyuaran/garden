# Codex-595 実装報告

- `src/app/bud/bank/` の `page.tsx`、`BankAccounts.tsx`、`JishaCarrierTransactions.tsx`、`PeriodSelect.tsx`、`bank.module.css` に一覧タブ、期間・銀行の絞り込み、件数、口座明細へのリンクを追加。タブはセンターライズの閲覧可能な銀行口座がある人に表示し、閲覧権限は既存の口座設定を使用。
- `src/app/api/bud/mf-accounts/jisha/route.ts` と `src/lib/bud/mf/` の `balances.ts`、`jisha-carrier-access.ts`、`jisha-carrier-accounts.ts` で、口座の権限確認と一覧取得を実装。通知の判定は既存の `matchJishaCarrier` を使用。`jisha-carrier-notice.ts` の通知本文のリンクを一覧の直リンクに変更。
- migration は `supabase/migrations/20261211000595_bud_jisha_carrier_transactions.sql` を作成。通知済みの時刻を銀行明細に結合するサービスロール用ビューを定義。本番 DB への適用や外部送信は行っていない。
- Vercel の定期呼び出しは追加 0 回／日。利用者10人が各自1日に一覧を2回開き、絞り込みを2回変え、更新を1回押す場合、一覧 GET は約50回／日、既存の更新 POST は約10回／日。
- 色と幅は既存のテーマ、タブと表の横スクロール、絞り込みの折り返しに対応。指定された4幅でのブラウザ実測は未実施。

## 検証

- API の `jisha/route.test.ts` に9件、画面の `JishaCarrierTransactions.test.tsx` に3件を追加。`jisha-carrier-notice.test.ts` の期待値を更新。既存の口座画面を含む関連4ファイルは41件すべて成功。
- `npx tsc --noEmit -p .` は成功。
- `npx vitest run src` は807ファイルで7,430件成功、8ファイル・32件スキップ、失敗0件。jsdom のスクロール・画面遷移の警告を標準エラーに出すため、ログにリダイレクトした PowerShell の終了コードは1。
