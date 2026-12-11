# Codex-593 給与計算タブ 実装報告

- `src/app/bud/payroll-estimate/` の `MonthlyPayroll.tsx`、`PayrollChrome.tsx`、`PayrollEstimate.tsx`、`CrewPolicy.tsx`、`payroll-estimate.module.css` を変更。未計算月は手順だけを表示し、計算後は手順をたたみます。再計算が必要な月は手順を表示します。履歴の一覧から月を選ぶと同じ列構成で結果を表示します。
- `src/app/system/_components/UploadDropZone/` に契約書画面の枠を見本とした Excel 用の共通部品、CSS、テストを追加。
- `src/app/api/bud/payroll-monthly/route.ts` と `src/lib/bud/payroll-monthly/` の `workbook.ts`、`roster.ts`、`upload.ts` を変更・追加。20 MB までの Excel を扱い、対象月の在籍者から氏名を照合します。勤怠は KING OF TIME 社員コードによる既存の照合を使用します。
- `MonthlyPayroll.test.tsx`、`CrewPolicy.test.tsx`、`workbook.test.ts` を更新。テストデータで開閉、履歴、同姓同名の判定を確認します。
- `npx vitest run src` は 805 ファイル成功・8 ファイルスキップ、7,418 件成功・32 件スキップ・失敗 0 件。変更箇所は 8 ファイル・41 件成功。`npx tsc --noEmit -p .` は成功。
- migration は `20261211000594_bud_payroll_tab_layout.sql` を作成。履歴集計のビューと保管容量の上限を追加・更新します。履歴の閲覧権限は給与計算と同じページ設定を使います。
- 追加の定期実行・Vercel 呼び出しは 0 回/日。1 日に履歴を 5 回開き、各 1 月分の結果を表示し、大容量の管理表を 1 回取り込む場合は、追加分を 11 回/日と見積もります（履歴 10 回、署名 URL の発行 1 回）。
- ブラウザを使わず、ライト／ダークと幅 1333・1024・768・375 px の実画面確認は未実施。migration の適用と署名付き URL を使った実送信も未実施です。
