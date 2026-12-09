# Codex-572 公式 LINE の「申告」画面の直し（2026-12-09・東海林さんの実機確認から）

作業ツリー：C:\garden\a-bloom-008
**git は触らないでください（ブランチ・add・commit をしない）。コミットは人間側が行います。**
**computer-use・ブラウザは使わないでください。** 本番 DB・LINE・Kintone には触れないでください（migration が要るならファイルだけ。たぶん要りません）。
**同時に Codex-571 が `src/app/system/shift`・`src/lib/shift` を直しています。それらのファイルには触らないでください。**
長い説明は不要です。ファイルは必要な範囲だけ読んでください。

対象：`src/app/liff/forms/FormsPage.tsx`（公式 LINE の「申告」）。項目の定義 `src/app/system/mypage/_lib/submission-fields.ts` と検証 `submission-types.ts` は自分の情報（`src/app/system/mypage/tabs/ProfileTab.tsx`）と共通なので、そちらも同じ形になるようにする。

## 画面（スマホ）
```
東海林 美琴さんの申告                ← 姓名（姓と名の間は半角スペース1つ）
現在の登録内容                        ← 「今の登録内容」から変更。3つとも常に表示
  交通費　　　　日額 0円（片道 0円・上限なし）
  給与受取口座　楽天銀行 ボレロ支店 普通 ****8613
  マイナンバー　提出済み              ← 未提出／確認中／提出済み／差し戻し（今の my-number の状態）
1 申告の種類
  ○通勤経路の変更 ○給与受取口座の変更 ○マイナンバーの提出
（通勤経路の変更）
  2 乗車駅（自宅の最寄り駅）
  3 降車駅（勤務先の最寄り駅）
  4 片道の運賃（円）               ← 数字だけ・1円以上
  5 適用希望日
  6 備考                           ← 「補足（任意）」から変更。任意のまま、「任意」とは書かない
（給与受取口座の変更）
  銀行名・金融機関コード・支店名・支店コード
  種別  ●普通                     ← 口座番号の前に足す。ラジオは「普通」1つだけ（選択済み）
  口座番号・口座名義カナ
  （「種別は「普通」で受け付けます。」の文は消す）
（マイナンバーの提出）
  今の `src/lib/my-number/MyNumberForm`（`/liff/forms/my-number` で使っている部品）をこの画面の中に出す。endpoint は `/api/liff/my-number`、認証は同じ LINE のトークン。
  下の［マイナンバーを提出する］ボタンは消す（`/liff/forms/my-number` のページ自体は残す）。
[ 送信する ]
これまでの申告
```
- マイナンバーの状態は、画面を開いたときに `/api/liff/submissions` の返り値に足して1回で取る（呼び出しを増やさない）か、既存の `/api/liff/my-number` を並べて呼ぶ（初回の表示までにちらつかせない・仮の値で描かない）。

## 交通費の項目を変える影響
- 新しい項目：`fromStation`（乗車駅）・`toStation`（降車駅）・`fare`（片道の運賃・数字）・`effectiveDate`・`note`（備考・任意）。
- 申告を見る側・承認する側（`src/app/root/inbox`・`src/app/api/root/inbox/route.ts`・`src/app/api/system/mypage/submissions/[id]/route.ts`・`submission-kintone.server.ts`・自分の情報の一覧など `commute_route` を表示・転記している所）が新しい項目を表示・転記できるようにする。**前の形（`station`）で出された申告も今までどおり表示できる**ようにする。
- 入社手続き（`src/app/system/onboarding`）の交通費の入力は今回変えない（申告の項目だけ）。

## 口座の種別
- payload に `accountType: "普通"` を入れる。表示・転記で種別を出している所は今のまま「普通」になること。

## テスト
- 見出しが姓名／現在の登録内容に3行／種類が3つ／交通費の新しい項目と「備考」・運賃の検証／口座の種別ラジオが口座番号の前で「普通」だけ・旧文言なし／マイナンバーを選ぶと提出の部品が出る・下のボタンなし／前の形の交通費の申告が受付側で表示できる。
- 回すのは **`npx vitest run src/app/liff src/app/system/mypage src/app/api/liff src/app/api/root/inbox src/app/root/inbox src/app/api/system/mypage src/lib/my-number`** と **`npx tsc --noEmit -p .`** だけ。

## 守ること
- 部品は form-kit。画面の文字はきちんとした日本語。開発者用語を出さない。ライト・ダークとも読める。

## 報告
`docs/dispatches/report-codex-572-liff-forms-polish-20261209.md` に、変えたファイル・受付側の対応・テスト結果（件数）を短く。
