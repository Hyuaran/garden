# Codex-566 関電 営業フォーム・事務入力の実装報告

- 営業フォームを獲得種類・PD番号・申込プラン・動力・SW希望月・至急・備考・写メの順に変更しました。奪還を初期選択とし、プランと動力に応じた写メだけを表示・送信します。諸元の選択を確認前に移し、Chatwork・送信確認・マイページの案件表示に短いプラン名と諸元の状態を反映しました。
- 事務入力の第1セクションに獲得種類と用途区分コードを配置しました。コードは半角2桁で保存・検索できます。供給地点番号の末尾は注意表示のみで、同意事項はガスの有無に応じて2件または4件を表示します。選択肢にない受注プランと動力申込の値も表示できることを確認しました。

## 変更ファイル

- `src/app/system/forms/kanden/` の `KandenForm.tsx`、`KandenSummary.tsx`、`actions.ts`、`KandenForm.test.tsx`
- `src/app/system/forms/_components/form-kit/index.tsx`
- `src/app/leaf/kanden/entry/` の `EntryFields.tsx`、`entry.ts`、`actions.ts`、`EntryScreen.test.tsx`
- `src/lib/leaf-kanden/` の `submissions.ts`、`submissions.server.ts`、`submissions.test.ts`、`supply-point.ts`、`supply-point.test.ts`
- `supabase/migrations/20261207000566_leaf_kanden_form_plan.sql`

## Migration

受付にプラン列を追加し、諸元なしと通常SWの希望月を保存できるようにしました。受注作成トリガーはプランと動力申込をFileMaker表記に変換し、既存受注では空欄を補います。諸元なしの場合は、諸元回収日が空なら受注日を入れます。Migrationはファイル作成のみで、DBには適用していません。

## 検証

- `npx vitest run src/app/system/forms/kanden src/app/leaf/kanden src/lib/leaf-kanden` は14ファイル・66件すべて成功。
- `npx tsc --noEmit -p .` はエラー0件。
- 定期処理や追加の取得はなく、Vercel呼び出しの増分は0回/日です。

