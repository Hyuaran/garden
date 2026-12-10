# Codex-574 公式 LINE のメニュー：宮永チームにも石原さんへの連絡ボタン（2026-12-10）

作業ツリー：C:\garden\a-bloom-008
**git は触らないでください（ブランチ・add・commit をしない）。コミットは人間側が行います。**
**computer-use・ブラウザは使わないでください。** 本番 DB・LINE には触れないでください（メニューの作り直しは人間側が本番の画面から行います）。migration は要るならファイルだけ（たぶん不要）。
長い説明は不要です。

## 背景
2026年12月からブロードバンド事業は宮永チーム・石原チームの2チーム制（小泉チームは0人）。
- 石原チームのメニュー（今の `ishihara`・4つのボタン）：［申告］［シフト］／［石原さんに連絡］［宮永さんに連絡］ … 今のまま。
- 宮永チームの人は今 `telema`（3つのボタン：［申告］［シフト］［宮永さんに連絡］）。**これを4つのボタンにして［宮永さんに連絡］［石原さんに連絡］を並べる。**

## したいこと（`src/lib/line/richmenu.ts` ほか）
- 新しい組 `miyanaga`（表示名「ブロードバンド事業・宮永チーム」）を足す。`employeeMenuGroup` で、ブロードバンド事業かつチームタグ「宮永チーム」→ `miyanaga`。
- `miyanaga` は `four`（`employee_4_base` の絵・2段）で、下の段は 左＝`miyanaga`（マネージャー＝宮永）、右＝`team:石原チーム`。
- `ishihara` は 左＝`team:石原チーム`、右＝`miyanaga`（今のまま）。
- `telema` の説明は「ブロードバンド事業・新人チーム・チームなしのアルバイト」にする（宮永チームを外す）。
- 絵の文字（`menuImageLabels`）も同じ並びで「宮永さんに連絡」「石原さんに連絡」。
- シフト変更の「リーダーへ事前に連絡しましたか？」で案内するリーダー（`menuLeader`／`menuContactKey`）は、`miyanaga` 組なら宮永（`miyanaga`）、`ishihara` 組なら石原（今のまま）。左のボタンの人＝本人のリーダー。
- `menuGroups` を使っている所（公式 LINE の設定画面 `src/app/system/line/RichMenuSettings.tsx`、`richmenu.server.ts` の作り直し・付け替え、DB の `system_line_richmenu.group_key` に制約があればその確認）を全部合わせる。制約で `miyanaga` が入らないなら migration ファイルを用意して報告に書く。
- 小泉チームの組 `koizumi` は今回消さない（0人のまま残してよい）。

## テスト
- 宮永チーム→`miyanaga`・4つのボタン・右下が石原チームのリーダーの URL／石原チーム→今のまま／新人チーム・チームなしアルバイト→`telema`（3つ）／絵の文字の並び／`menuLeader('miyanaga')` が宮永。
- 回すのは **`npx vitest run src/lib/line src/app/system/line src/app/api/system/line src/app/system/shift src/lib/shift`** と **`npx tsc --noEmit -p .`** だけ。

## 報告
`docs/dispatches/report-codex-574-richmenu-miyanaga-team-20261210.md` に、変えたファイル・migration の要否・テスト結果（件数）を短く。
