# Codex-585 実装報告（2026-12-10）

Bud に `/bud/payroll-estimate` を追加し、管理表ポータルの「給与試算」タブを外しました。給与試算は月ごとに、結果がある run のうち作成日時が最新のものから既存の27列を表示します。［計算する］は管理表と同じ6シートの計算 API を呼びます。Excel の「給与計算用」は既存の出力を維持しました。

## 変更ファイル

- `src/app/bud/payroll-estimate/` の画面、27列の定義、入力項目、スタイル、表示・編集テスト
- `src/app/bud/_components/` の `bud-garden-menu.ts`、`BudModuleGateWrapper.tsx`、`BudShachoShell/` のメニュー・アイコン・テスト
- `src/app/system/kanri/` の `page.tsx`、`KanriPortalClient.tsx` と対応テスト、`_lib/kanri-inputs.server.ts`
- `src/app/api/system/kanri/` の `payroll-estimate` と `inputs/[yearMonth]` のルート・テスト、`runs/[id]/{result,calculate,excel,chatwork}` のルートと結果 API のテスト
- `src/lib/auth/` の Bud・System の閲覧スコープ、権限一覧、対応する権限テスト。マニュアルのパス登録は `src/app/system/manuals/_lib/manuals-registry.ts`

## 権限と保存

- `bud-payroll-estimate` の閲覧判定だけが `bud_has_access` を省略します。社員・業務委託・責任者・管理者・全権管理者を既定とし、全権管理者の歯車から調整できます。給与試算だけ閲覧できる人には、Bud の画面メニューに給与試算だけを表示します。
- 一般の管理表ポータルは責任者以上です。給与試算の保存・計算は責任者以上かつ従来の該当操作の権限が必要です。
- 個人と月設定の変更は、最新 run の既存 `inputs` JSON に更新項目だけを反映します。管理表側の一括保存も同月の保存と直列化し、給与試算の最新入力を保持します。表の金額は保存済みの計算結果を表示し、再計算で反映します。
- ［？］は既存の `system/kanri` の使い方を開きます。更新マークは Garden の保存済み結果を読み直します。

## Migration と検証

- `supabase/migrations/20261210000585_bud_payroll_estimate.sql` を作成しました。旧タブの閲覧設定を引き継ぎ、管理表の既定役職を更新し、inputs の保存用関数を追加します。
- `npx tsc --noEmit -p .` は成功。
- 指定の Vitest は **2,253件成功・2件失敗・8件スキップ**。給与試算の27列と保存、閲覧権限、Excel 出力のテストは成功しました。失敗は変更対象外の2件で、Root 従業員 API のモックに `.in()` が無い点と、シフト `mine` の SQL スコープ定義の不一致です。
- Vercel の定期呼び出しの追加は **0回／日**。給与試算の初回表示・月選択・更新は各1リクエスト、保存・計算は再読込込みで各2リクエストです。初回表示20回、月選択・更新10回、保存・計算5回の日なら計40回です。
- 本番 DB への適用と外部送信は未実施です。スマホ幅とライト／ダークは CSS で対応し、実ブラウザでの確認は行っていません。
