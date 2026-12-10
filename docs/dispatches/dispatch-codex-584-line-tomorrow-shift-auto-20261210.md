# Codex-584 公式 LINE：明日のシフト連絡を毎朝10:00に自動で送る（2026-12-10）

作業ツリー：C:\garden\a-bloom-008
**git は触らないでください（ブランチ・add・commit をしない）。コミットは人間側が行います。**
**computer-use・ブラウザは使わないでください。** 本番 DB・LINE・KING OF TIME・Chatwork に触れない・実送信しない。migration は要るときだけファイルを作る（適用は人間側）。
**vercel.json に cron 行は足さないでください**（初回は人間が手で通してから足します）。長い説明は不要です。

## 今（手で送っている流れ）
System の出勤表（`src/app/system/forms/shukkin/`）で、KING OF TIME の日ごとの予定（KotDailyRow）とメンバー（ShukkinMember）から `buildLineShiftBlocks`（`_lib/shukkin.ts`）が時間帯ごとのブロック（shift・people・message）を作り、［LINE に送る］で `/api/system/shukkin/line-send`（POST）がブロックごとにその人たちへ送り、`system_line_staff_message` に1人1行残している。

## 足すこと
1. `src/lib/shift/tomorrow-notice.server.ts` に `runTomorrowShiftNotice({ now, dryRun })`：
   - 日本時間の **明日** の分を作る。予定とメンバーの読み方は **出勤表の画面が使っているのと同じ関数・同じ経路**（KING OF TIME の予定の取得・メンバーの決め方）を使い、`buildLineShiftBlocks` でブロックを作る。手で送るのと同じ文・同じ相手になること（新しく書き直さない・共通にできる所は共通の関数に切り出す）。
   - ブロックごとに、その人たち（LINE 連携済み・ブロックしていない人）へ送る。送り方と記録は line-send の POST と同じ共通処理を使い、`system_line_staff_message` に残す（送信一覧で「自動」と出るよう、sent_by_employee_id は手動と区別できる値にし、`src/lib/line/send-list.ts` の種類・送り方の判定も合わせる。種類名は「明日のシフト連絡」）。
   - 同じ日の分を2回送らない（明日の日付で1回だけ。claim の行を先に入れる・`auto-notice.server.ts` の claimNotice と同じ考え方）。
   - 予定が1件もない日（休みの日）は何もしない（知らせもしない）。KING OF TIME から読めなかったなどで作れないときは送らず、Garden通知に1通：`[info][title]明日のシフト連絡を自動で送れませんでした[/title]{日付}の分。System の出勤表から手で送ってください。[/info]`（`sendGardenNotice`）。
   - dryRun は送らず `{ date, blocks: [{ shift, names, message }], targetCount }` を返す。
2. `src/app/api/cron/line-tomorrow-shift/route.ts`：GET、`verifyBearerRequest(request,'CRON_SECRET')`、`?dry=1`（dry のときだけ `?date=YYYY-MM-DD` で「明日」を差し替え可）。maxDuration は出勤表の取得にかかる時間に合わせる（KING OF TIME の中継を待つなら 120 以上）。定時は毎日 10:00（日本時間・UTC 01:00）に呼ばれる前提。
3. 文面は今のまま（「お疲れ様です！！／明日【12/11(金)】は／【14-21】の勤務シフトです。／本日までに出勤確認の返信を必ず下さい。」）。

## テスト
- 明日の日付の計算（月末・年末）／ブロックごとに正しい相手へ・文が手動と同じ／同じ日は2回送らない／予定なしは何もしない／読めないときは送らず知らせる／dry は送らない／送信一覧に「明日のシフト連絡」「自動」で出る。
- 回すのは **`npx vitest run src/lib/shift src/lib/line src/app/system/forms/shukkin src/app/api/system/shukkin src/app/api/cron`** と **`npx tsc --noEmit -p .`** だけ。

## 報告
`docs/dispatches/report-codex-584-line-tomorrow-shift-auto-20261210.md` に、変えたファイル・予定の読み方（どの関数・中継を通すか）・テスト結果（件数）・Vercel の呼び出し回数の見込みを短く。
