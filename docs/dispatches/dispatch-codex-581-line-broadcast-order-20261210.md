# Codex-581 公式 LINE の一斉送信：文章と画像の送る順を自由に並べ替えられるようにする（2026-12-10）

作業ツリー：C:\garden\a-bloom-008
**git は触らないでください（ブランチ・add・commit をしない）。コミットは人間側が行います。**
**computer-use・ブラウザは使わないでください。** 本番 DB・LINE・Storage に触れない・実送信しない。migration は **ファイルを作るだけ**（適用は人間側）。長い説明は不要です。

## 今
一斉送信・予約送信（`src/app/system/line/LineManager.tsx`・`BroadcastImageFields.tsx`・`ScheduledBroadcasts.tsx`、`src/app/api/system/line/manage/route.ts`、`src/lib/line/scheduled.server.ts`・`staff-client.ts`・`broadcast-recipients.server.ts`）は、送る順が「文章 → 画像1 → 画像2 …」で固定。画像は `system_line_broadcast.images`（配列の順＝送る順）。

## したいこと
文章1つと画像（最大4枚）を、どの順にでも並べて送れるようにする（例：画像1 → 文章 → 画像2）。

### 画面（「画像」の欄の下に「送る順」を足す。画像が1枚以上あるときだけ出す）
```
画像       [画像を選ぶ]  JPEG・PNG／1枚10MBまで／4枚まで
送る順     1  [文章] 【お知らせ】欠勤・シフト変更の…     [↑][↓]
           2  [画像] ┌──┐ 周知画像1                        [↑][↓]［×］
           3  [画像] ┌──┐ 周知画像2                        [↑][↓]［×］
```
- 各行に［↑］［↓］（一番上の［↑］・一番下の［↓］は押せない）。画像の行の［×］で外す（今の見本の［×］と同じ動き）。文章の行は外せない。文章の行は送信内容の頭 30 文字ほど。
- 新しく足した画像は一番下に入る。並び順は送信の確認の小窓・送信履歴の詳細・予約の詳細にも同じ順で出す（文章と画像を順に並べる）。
- 部品は form-kit の既存部品・ボタンの文言はきちんとした日本語（ボタンの読み上げ名は「上へ移動」「下へ移動」「外す」）。css は増やさない。

### 保存と送信
- `system_line_broadcast` に `text_position integer not null default 0`（文章が何番目か・0 始まり・0〜画像の枚数）を足す migration。画像の順は今の images 配列の順のまま。
- preview→send の署名に text_position も入れる（すり替えたら断る）。予約（schedule・scheduleUpdate）も保存し、cron で送るときに使う。
- LINE へ送る messages を `text_position` の位置に文章を差し込んで作る共通の関数を `staff-client.ts` か `broadcast-images.ts` に1つ作り、即時・予約・（Codex-580 があればその自動送信も）同じ関数を使う。text_position が範囲外なら断る。

## テスト
- 並び（文章が先頭・途中・最後）で messages の順が合う／範囲外は断る／署名のすり替えを断る／予約で保存され cron で同じ順に送る／画面：↑↓で入れ替わる・端のボタンは押せない・画像を外すと順が詰まる・文章の行は外せない・確認の小窓が同じ順。
- 回すのは **`npx vitest run src/lib/line src/app/system/line src/app/api/system/line`** と **`npx tsc --noEmit -p .`** だけ。

## 報告
`docs/dispatches/report-codex-581-line-broadcast-order-20261210.md` に、変えたファイル・migration のファイル名・テスト結果（件数）を短く。
