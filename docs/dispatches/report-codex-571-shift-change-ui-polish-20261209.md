# Codex-571 シフト変更画面の修正報告

- `src/app/system/shift/ConfirmedShiftDays.tsx`、`shift-change.module.css`。確定月の日付とシフトを左ぞろえにし、変更できない日を淡色で表示。変更不可の理由と送信結果は小窓に表示し、送信後はカレンダーを即時更新。
- `src/lib/shift/change.ts`。小窓用に反映成功・失敗理由・停止後の反映予定時刻の文言を追加。
- `src/app/system/shift/` の `ConfirmedShiftDays.test.tsx`、`MyShift-tabs.test.tsx`、`Shift.test.tsx`。左ぞろえのクラス、小窓の文言、送信後の表示とカレンダー更新を検証。

## 検証

- `npx vitest run src/app/system/shift src/lib/shift src/app/liff/shift` は 22 ファイル、127 件すべて成功。送信はモックで確認。
- `npx tsc --noEmit -p .` は成功。ブラウザでの見た目の確認は未実施。
- Vercel 呼び出しの増加見込みは 0 回／日。既存の手動送信を使用。
