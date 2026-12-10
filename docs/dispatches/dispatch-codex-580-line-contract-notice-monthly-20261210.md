# Codex-580 公式 LINE：雇用契約書のお知らせを毎月1営業日の14:00に自動で送る（2026-12-10）

作業ツリー：C:\garden\a-bloom-008
**git は触らないでください（ブランチ・add・commit をしない）。コミットは人間側が行います。**
**computer-use・ブラウザは使わないでください。** 本番 DB・LINE に触れない・実送信しない。migration は作らない。
**vercel.json に cron 行は足さないでください**（初回は人間が手で通してから足します）。長い説明は不要です。

## 今
- 公式 LINE の一斉送信に定型文「雇用契約書のお知らせ」がある（`system_line_broadcast_template`・label＝`雇用契約書のお知らせ`・title/body に `{年}{月}`・tags＝送り先のタグ）。差し込みは `src/app/system/line/broadcast-templates.ts` の `fillTemplate`、タグを id に直すのは `templateTagIds`。
- 手で送ると `system_line_broadcast` に1行（title・body・tag_ids・recipient_count・sent_count・failed_count・sent_at・images・recipients）。送る相手は `recipients(...)`（`src/lib/line/tags.ts`）、送信と recipients の記録は `src/lib/line/broadcast-recipients.server.ts` の `sendBroadcastRecipients`。

## 足すこと
1. `src/lib/line/contract-notice.server.ts` に `runContractNotice({ now, dryRun })`：
   - 日本時間の今日が **その月の1営業日** のときだけ送る。1営業日＝土日・祝日（`src/lib/shift/rules.ts` の `weekend` が祝日も見ている）・年末年始（12/29〜1/3）を除いた、その月の最初の日。それ以外の日は何もしない（`skipped`）。
   - 定型文「雇用契約書のお知らせ」を **送る時点の中身で** 読み、`fillTemplate(…, now)` で年・月を入れる。タグは `templateTagIds`。見つからないタグがあれば送らずエラー（Garden通知へ1通：`[info][title]雇用契約書のお知らせを自動で送れませんでした[/title]定型文のタグ「◯◯」が見つかりません。公式 LINE の一斉送信で定型文を直してください。[/info]`・`GARDEN_NOTICE_CHATWORK_ROOM_ID || '450125458'`）。定型文そのものが無いときも同じく知らせる。
   - 同じ月に同じ題名の送信済み（sent_at あり）の行がもうあれば送らない（手で先に送った月・2回呼ばれた日）。
   - 送るときは手の送信と同じく `system_line_broadcast` に1行（created_by は null・images は空）→ `sendBroadcastRecipients` → sent_count・failed_count・recipients を保存。送信履歴にそのまま出る。
   - dryRun は送らず、`{ businessDay, title, body, targetCount, names }` を返す。
2. `src/app/api/cron/line-contract-notice/route.ts`：GET、`verifyBearerRequest(request,'CRON_SECRET')`、`?dry=1`、dry のときだけ `?date=YYYY-MM-DD` で日付を差し替え可。maxDuration 120。定時は毎日 14:00（日本時間）に呼ばれる前提（UTC 05:00）。
3. テスト：1営業日の判定（例 2027-01 → 1/4（月）、2026-11 → 11/2（月）、2027-05 → 5/6 以降の最初の平日（祝日を見る）、土日始まりの月）・2日目以降は送らない・同じ月に送信済みなら送らない・定型文を送る時点で読む・タグが見つからないと送らず知らせる・dry は送らない。

回すのは **`npx vitest run src/lib/line src/app/api/cron`** と **`npx tsc --noEmit -p .`** だけ。

## 報告
`docs/dispatches/report-codex-580-line-contract-notice-monthly-20261210.md` に、変えたファイル・テスト結果（件数）を短く。
