# Codex-573 シフト変更の事前連絡確認

入力チェック後に確認を表示し、［はい、連絡しました］で送信します。［いいえ、連絡していません］では連絡案内を表示し、［戻る］で入力を復元します。

## 変更ファイル

- `src/app/system/shift/ConfirmedShiftDays.tsx`、`MyShift.tsx`、`shift-change.module.css`
- `src/lib/shift/route.server.ts`、`src/lib/line/leader-contact.server.ts`、`richmenu.ts`
- テストは `ConfirmedShiftDays.test.tsx`、`src/lib/shift/route.test.ts`、`src/lib/line/richmenu.test.ts`

## 連絡先

リッチメニューと同じ事業・チームのタグで、小泉・石原チーム、NHK、関西電力、事務の担当を選びます。その他の組や担当者の連絡先が空の場合は宮永さんに寄せます。名前は `contactName` で姓と名の間を半角スペースに揃え、在籍中の担当者の `line_contact_url` を使います。

本人の確定月を取得する既存のGETに `leader` を同梱します。追加の定期実行・ポーリングはなく、Vercel の追加呼び出し見積もりは **0回／日** です。

## 検証

- 指定の Vitest は34ファイル・218件すべて成功。
- `npx tsc --noEmit -p .` は成功。
- 送信はモックで検証。ライト・ダークの見た目はブラウザでの確認なし。
