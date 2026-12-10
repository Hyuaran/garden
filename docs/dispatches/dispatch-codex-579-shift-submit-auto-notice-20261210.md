# Codex-579 シフト提出：毎月1日の「提出できます」と、13・14・15日の未提出の人へのリマインドを自動で送る（2026-12-10）

作業ツリー：C:\garden\a-bloom-008
**git は触らないでください（ブランチ・add・commit をしない）。コミットは人間側が行います。**
**computer-use・ブラウザは使わないでください。** 本番 DB・LINE に触れない・実送信しない。migration は作らない。
**vercel.json に cron 行は足さないでください**（初回は人間が手で通してから足します）。長い説明は不要です。

## 今の決まり（変えない）
- 提出できるのは翌月と翌々月の2か月分（`canSubmitMonth`）。締切は前の月の15日 23:59（`deadline`・`deadlineText`）。
- リーダーが手で送る「提出のお願い」（`src/lib/shift/service.server.ts` の `notifyShift(month, people, actor, true)`・action "remind"）は残す。対象の人の決め方（`teamShift` の `people`・未提出＝`data.submissions` に無い人）も同じものを使う。

## 足すこと
1. `src/lib/shift/auto-notice.server.ts`（置き場所は合わせてよい）に `runShiftAutoNotice({ now, dryRun })`：日本時間の日付で決める。
   - **1日**：翌月（例 12/1 なら 1月）の対象者全員に「提出できます」を送る。
   - **13日・14日・15日**：翌月分を **まだ提出していない人だけ** にリマインド。
   - それ以外の日・翌月が確定済み（confirmation の confirmed_at あり）なら何もしない。
   - 同じ日に同じ種類をもう送っていたら送らない（2回呼ばれても1回だけ）。記録は今と同じ `system_line_staff_message`（work_date＝月の1日、shift＝`shift_open`／`shift_auto_remind`、sent_by_employee_id＝`自動`）。送る処理は notifyShift を広げて使い回す（文だけ変える）。
   - 戻り値：`{ kind, month, sent, failed, unlinked, skipped }`。dryRun は送らず対象の人数と名前だけ返す。
2. 文（`{月}`＝翌月の数字、`{締切}`＝deadlineText）：
   - 1日：`{月}月のシフトの提出ができるようになりました。締切は{締切} です。\nシフトの希望を紙に書いてリーダーへ提出し、承認を受けたら、公式LINEのメニューの［シフト］から入力してください。`
   - 13・14日：`{月}月のシフトがまだ提出されていません。締切は{締切} です。\nリーダーの承認を受けたら、公式LINEのメニューの［シフト］から提出してください。`
   - 15日：`{月}月のシフトがまだ提出されていません。本日23:59が締切です。\nリーダーの承認を受けたら、公式LINEのメニューの［シフト］から提出してください。`
3. `src/app/api/cron/shift-auto-notice/route.ts`：GET、`verifyBearerRequest(request,'CRON_SECRET')`、`?dry=1` で dryRun、`?date=YYYY-MM-DD` で日付を差し替えて試せる（dry のときだけ）。maxDuration 120。
4. テスト：1日＝全員・13〜15日＝未提出だけ・ほかの日は何もしない・確定済みは送らない・同じ日の2回目は送らない・15日の文・dry は送らない・LINE 未連携は unlinked。

回すのは **`npx vitest run src/lib/shift src/app/api/cron`** と **`npx tsc --noEmit -p .`** だけ。

## 報告
`docs/dispatches/report-codex-579-shift-submit-auto-notice-20261210.md` に、変えたファイル・テスト結果（件数）・LINE の通数の見込み（月あたり）を短く。
