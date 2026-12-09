# Codex-569 実装報告

締めの確認時に、月初から対象日までのシフト変更を確認します。同じ人・同じ日の最終変更に欠勤入力が必要で、「欠勤」または「有休」の全日休暇が確認できた行を入力済みにします。未入力がある間は管理表の取り込みを止めます。シフトの月別履歴には入力済みの行も表示します。

## 変更ファイル

- `src/app/api/system/kanri/kot-closing/route.ts`、`route.test.ts`
- `src/app/system/kanri/KotPunchPanel.tsx`、`KotPunchPanel.test.tsx`、`KanriPortalClient.test.tsx`
- `src/app/system/shift/ShiftChangeHistory.tsx`、`ConfirmedShiftDays.test.tsx`
- `src/lib/shift/change.ts`、`change.server.test.ts`
- `src/lib/attendance/kot-punch-push.server.ts`

## 検証

- `npx vitest run src/app/system/kanri src/app/api/system/kanri src/lib/shift src/app/system/shift` は 214 件成功、8 件スキップ、失敗 0 件（47 ファイル成功、6 ファイルスキップ）。
- `npx tsc --noEmit -p .` は成功。

Vercel の追加呼び出しは 0 回/日です。締め確認 API は従来どおりボタン操作 1 回につき 1 回です。KING OF TIME の追加取得は、確認 1 回につき未確認の対象がある過去日ごとに 1 回（対象 0 件なら 0 回）です。

git 操作、ブラウザ・computer-use の利用、本番 DB への migration 適用、KING OF TIME・Chatwork への実送信はありません。
