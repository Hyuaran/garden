# Codex-576 公式 LINE の一斉送信に画像を付けられるようにする（2026-12-10）

作業ツリー：C:\garden\a-bloom-008
**git は触らないでください（ブランチ・add・commit をしない）。コミットは人間側が行います。**
**computer-use・ブラウザは使わないでください。** 本番 DB・LINE・Storage に触れない・実送信しない。migration は **ファイルを作るだけ**（適用は人間側）。長い説明は不要です。

## したいこと
公式 LINE の画面（`/system/line`・`src/app/system/line/LineManager.tsx`）の一斉送信で、文章と一緒に **画像を最大4枚** 送れるようにする。予約送信（`src/lib/line/scheduled.server.ts`・`ScheduledBroadcasts.tsx`）も同じく画像付きで送る。

## 画面（送信の欄。今の「題名」「送信内容」の下に1行足す）
```
題名       [ シフト変更の連絡方法について            ]
送信内容   [ 【お知らせ】欠勤・シフト変更の…          ]
画像       [画像を選ぶ]  JPEG・PNG／1枚10MBまで／4枚まで
           ┌────┐ ┌────┐
           │ 1  │ │ 2  │   ← 小さな見本。各見本の右上に［×］（外す）
           └────┘ └────┘
送信先     （今のまま）
                                  ［送信する］
```
- 送る順は **文章 → 画像1 → 画像2 …**（LINE の1回の送信で最大5つ＝文章1＋画像4）。
- 送る前の確認（preview）の小窓にも画像の見本を並べる。送信履歴の詳細・予約の一覧の詳細にも見本を出す。
- 画像を選んだ時点で Garden に上げる（上げている間はくるくる・［送信する］は押せない）。部品は form-kit の既存部品を使い、画面ごとに css を増やさない。文言はきちんとした日本語（「画像を選ぶ」「外す」など）。
- LINE の送信数は、1人に1回送れば文章と画像を合わせて1通の扱い（今の「送信数に◯通数えます」の数え方は変えない）。

## 置き場所と記録
- Supabase Storage に **公開のバケット `line-images`**（LINE が URL を直接読みに来るため。Vercel を通さない＝料金を増やさない）。置き場所は `broadcast/<uuid>.<拡張子>`（名前は推測できない uuid）。migration ファイルでバケットを作る（public=true・10MB 上限・image/jpeg と image/png だけ）。
- LINE の決まり：`originalContentUrl`（JPEG/PNG・10MB まで）と `previewImageUrl`（1MB まで）。**見本用は sharp で長い辺 1024px の JPEG を作って別に上げる**（`broadcast/<uuid>_preview.jpg`）。
- 上げる受け口：`/api/system/line/manage` に action を足すか、新しい受け口（どちらでもよい）。権限は一斉送信と同じ。中身が本当に JPEG/PNG かを先頭のバイトで確かめる。
- `system_line_broadcast` に `images jsonb not null default '[]'`（`[{url, previewUrl}]`）を足す migration。preview→send の署名（content）に images も含める。予約（schedule・scheduleUpdate）も images を保存し、cron で送るときに使う。テンプレートは今回対象外。
- 送信：`src/lib/line/staff-client.ts` に画像も送れる関数（例 `pushLineStaffMessages(userIds, messages)`）を足し、`messages=[{type:'text',text}, ...images.map(i=>({type:'image',originalContentUrl:i.url,previewImageUrl:i.previewUrl}))]`。URL は https で、`line-images` バケットの公開 URL だけを受け付ける（他の URL を差し込ませない）。

## テスト
- 画像あり・なしで送る messages の形／4枚まで・5枚目は断る／JPEG・PNG 以外と 10MB 超は断る／署名に images が入る（すり替えたら断る）／予約に images が保存され cron で送られる／バケット外の URL は断る／画面：選ぶ→見本→外す、上げている間は［送信する］が押せない。
- 回すのは **`npx vitest run src/lib/line src/app/system/line src/app/api/system/line`** と **`npx tsc --noEmit -p .`** だけ。

## 報告
`docs/dispatches/report-codex-576-line-broadcast-images-20261210.md` に、変えたファイル・migration のファイル名・テスト結果（件数）・Vercel 呼び出しの増え方を短く。
