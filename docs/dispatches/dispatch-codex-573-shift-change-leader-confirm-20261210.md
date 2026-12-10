# Codex-573 シフト変更の送信前に「リーダーへ事前に連絡しましたか？」（2026-12-10）

作業ツリー：C:\garden\a-bloom-008
**git は触らないでください（ブランチ・add・commit をしない）。コミットは人間側が行います。**
**computer-use・ブラウザは使わないでください。** 本番 DB・LINE・KING OF TIME・Chatwork には触れないでください。migration は不要のはずです。
長い説明は不要です。ファイルは必要な範囲だけ読んでください。

## したいこと
確定した月のシフト変更の小窓（`src/app/system/shift/ConfirmedShiftDays.tsx` の ChangeDialog。PC・スマホ /m/shift・公式 LINE /liff/shift・自分の情報で共通）で、［変更を送信する］を押したら、すぐ送らずに確認を挟む。

```
12/10（木）のシフト変更
リーダーへ事前に連絡しましたか？
[ はい、連絡しました ]        ← 押すと今までどおり送信（くるくる→「送信しました。」の結果表示）
[ いいえ、連絡していません ]  ← 送信しない。リーダーの LINE を開く
```
- 「いいえ」を押したら送信せず、小窓の中を次にする：
```
12/10（木）のシフト変更
先に小泉 ◯◯さんへ連絡してください。連絡したら、もう一度送信してください。
[ 小泉 ◯◯さんに LINE で連絡する ]   ← リーダーの line_contact_url を開く（LINE の中なら同じ画面で開いてよい。PC は新しいタブ）
[ 戻る ]                              ← 入力した内容を残したまま変更の入力に戻る
```
- リーダーの連絡先が登録されていないときは「リーダーの連絡先が登録されていません。直接リーダーへ連絡してから、もう一度送信してください。［戻る］」。
- 入力の確認（勤務時間未選択・理由なし等のエラー）は確認を出す前に今までどおり行う。エラーがあれば確認は出さない。

## リーダーの決め方
公式 LINE のリッチメニューの「◯◯さんに連絡」と同じ人にする（`src/lib/line/richmenu.ts` の `menuGroup`・`resolveContacts`・`roleLabels`、`src/lib/line/richmenu.server.ts` の `loadLineData` などを参照）。
- 小泉チーム→`team:小泉チーム`、石原チーム→`team:石原チーム`、NHK・関西電力・事務→それぞれの担当、それ以外（telema 等）→`miyanaga`（マネージャー）。担当が空なら `miyanaga` に寄せる（メニューの絵の名前と同じ寄せ方）。
- 名前は `contactName`（姓と名の間は半角1つ）。URL は在籍中の人の `line_contact_url`。
- **呼び出しを増やさない**：シフトの画面を開いたときに既に呼んでいる本人のシフトの読み込み（LINE は `/api/liff/shift`、PC・スマホは同じ役の API。`src/lib/shift/route.server.ts` まわり）の返り値に `leader: { name, url } | null` を足す。確定した月を表示するときだけ要るので、重いなら確定の月がある時だけでよい。

## テスト
- ［変更を送信する］→確認が出て、まだ送信していない／「はい」で送信（fetch が1回）／「いいえ」で送信せずリーダー名と連絡ボタン（href がリーダーの URL）／「戻る」で入力が残る／連絡先なしの文／入力エラーのときは確認が出ない。
- リーダーの決め方（組ごと・空なら miyanaga）。
- 回すのは **`npx vitest run src/app/system/shift src/lib/shift src/app/liff/shift src/app/api/liff/shift src/lib/line`** と **`npx tsc --noEmit -p .`** だけ。

## 守ること
- 部品は form-kit（FormDialog・ActionButton・SubmitButton）。小窓はスクロールバーを出さない。ライト・ダークとも読める。画面の文字はきちんとした日本語。
- ボタンは縦に並べてもよい（スマホで押しやすく）。「はい」を主ボタン（SubmitButton）に。

## 報告
`docs/dispatches/report-codex-573-shift-change-leader-confirm-20261210.md` に、変えたファイル・リーダーの決め方・テスト結果（件数）を短く。
