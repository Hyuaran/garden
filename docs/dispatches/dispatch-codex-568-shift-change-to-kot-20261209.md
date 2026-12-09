# Codex-568 シフト：確定後の変更を本人が Garden から出し、承認なしで KING OF TIME の予定へ反映する（2026-12-09）

作業ツリー：C:\garden\a-bloom-008
**git は触らないでください（ブランチ・add・commit をしない）。コミットは人間側が行います。**
**computer-use・ブラウザは使わないでください。** 本番 DB に migration を流さないでください（ファイルを作るだけ。適用は人間側）。KING OF TIME・Chatwork・LINE に実際に送るテストはしないでください（モックだけ）。
長い説明は不要です。ファイルは必要な範囲だけ読んでください。仕様の正本＝`C:\Claude\000_Garden\150_System_システム\00_マニュアル\09_シフト\Garden_System_シフト_4_仕様書_Claude読み込み用.md`（今の作り）。

## 背景（決まったこと）
今は確定後の変更を、本人がスマホで KING OF TIME にログインして申請している。これを Garden（公式 LINE・スマホ・パソコン）からできるようにする。**承認はなし**。出したらすぐ KING OF TIME の勤務予定を書き換え、Chatwork に知らせる（リーダーには別に本人から連絡が来ているので、知らせは共有の意味だけ）。

## 1. どこから
- 「確定した自分のシフト」（`src/app/system/shift/MyShift.tsx` の確定タブ・`/m/shift`・`/liff/shift`（`ShiftPage.tsx`））の日の行を押す → 小窓「12/18（金）のシフトを変更する」。
- 4 つの入口とも同じ小窓・同じ API。部品は form-kit（`src/app/system/forms/_components/form-kit`）と既存のシフトの選ぶ欄に合わせる。小窓はスクロールバーを出さない。エラーは小窓の上に出す。

### 小窓（スマホ）
```
12/18（金）のシフトを変更する
今のシフト：14:00〜21:00
変更後   ○出勤 [14:00▼]〜[21:00▼]   ○休み
理由（必須）[                         ]   ← 1〜200 文字・改行なし
（テレマの定休日を出勤にするときだけ黄色の注意）
  この日はテレマの定休日です。チームで稼働が決まっている場合だけ変更してください。
（休みにするとき）
  休みにすると、管理表のときに KING OF TIME で欠勤の入力が必要になります。
[ 変更する ]
```
- 出勤の時刻の選べる範囲は、提出のときの本人の決まりと同じ（`src/lib/shift/rules.ts` の本人用の検証をそのまま使う。テレマ＝平日 14:00〜18:00・土日祝 10:00〜18:00 開始・終了 21:00・30 分単位、既定の勤務の人＝その人の提出の決まり）。新しい決まりを作らない。
- 今と同じ内容（同じ時刻・休み→休み）は「変更がありません。」で止める。

## 2. 変更できる日
- 確定している月（`system_shift_month` に行がある月）の日。先の月（例：12/16 以降の 1 月）も可。
- **当日は、今のシフトの開始時刻（休みの日を出勤にするなら、変更後の開始時刻）より前まで**。それ以降・過去の日は行を押しても小窓を出さず「この日は変更できません。」。
- 判定は日本時間。サーバー側でも同じ判定をする（画面だけにしない）。

## 3. 保存と KING OF TIME への反映
### 新しい表 `system_shift_change`（migration `supabase/migrations/20261209000568_shift_change.sql`）
| 列 | 中身 |
|---|---|
| id uuid pk | |
| employee_id text（root_employees） | 本人 |
| work_date date | |
| before_kind / before_start / before_end | 変更前（`system_shift_confirmed` の値） |
| after_kind / after_start / after_end | 変更後（work か rest） |
| reason text | 1〜200 文字・制御文字なし（check） |
| is_team_holiday boolean | テレマの定休日を出勤にした |
| status text | `pending`（KING OF TIME 停止中で待ち）／`sent`／`failed`／`garden_only`（月をまだ KING OF TIME へ送っていない） |
| kot_error text | 失敗の理由（画面と知らせに出す日本語） |
| delayed boolean | 停止中に出て、あとで送った |
| needs_absence boolean | 休みへの変更＝管理表のときに欠勤の入力が必要 |
| absence_checked_at timestamptz | 欠勤が入ったのを確かめた時刻（Codex-569 で使う。今回は列だけ） |
| chatwork_sent_at timestamptz・chatwork_error text | |
| created_at / sent_at | |
- RLS 有効・service_role だけ（既存のシフトの表と同じ）。

### 流れ（サーバー・1 件ずつ）
1. 検証（本人・確定月・変更できる日・時刻の決まり・理由）。
2. `system_shift_confirmed` と `system_shift_wish` のその日を変更後に更新する（休み＝rest・時刻 null）。
3. その日の確定行が KING OF TIME へ送る前（`kot_status='unsent'` の月）なら、**KING OF TIME へは送らず** `status='garden_only'`（あとで「KING OF TIME への送信」でまとめて入る）。
4. 送り済みの日なら KING OF TIME へ送る（`src/lib/shift/kot-push.server.ts` の送り方・休憩の付け方をそのまま使う。1 人 1 日だけ）：
   - 出勤 → `PUT /daily-schedules`（出勤・退勤・休憩は今の決まり＋**`note`＝理由**）。中継の係 1.5.0 から `note` を送れる（`scripts/relay-agent/agent.mjs` の `validScheduleDay`）。
   - 休み → `DELETE /daily-schedules/{employeeKey}/{date}`（備考は付けない＝備考だけの予定は KING OF TIME で「平日」の予定ができてしまうため）。`needs_absence=true`。
   - 成功 → 確定行を `kot_status='sent'`・`kot_sent_start/end` を更新、`status='sent'`。
   - KING OF TIME が止まっている時間（日本時間 8:30〜10:00・17:30〜18:30。`assertKotTime` と同じ判定）なら送らず `status='pending'`。
   - 失敗（打刻済みの日など）→ `status='failed'`・`kot_error`。確定行は `kot_status='failed'`。
   - 中継の係が 1.5.0 未満なら備考を付けられないので、`currentAgent` の判定とは別に 1.5.0 以上を確かめ、未満なら失敗にして「会社のパソコンの中継の係が古いため送れません。」。
5. Chatwork に知らせる（下）。
6. 本人の画面には結果をそのまま出す（反映済み／停止中のため◯時以降に反映します／反映できませんでした（理由）／KING OF TIME へはまとめて送ります）。

### 停止中の分をあとで送る
- `src/app/api/cron/shift-change-pending/route.ts`（既存の cron の認証の形に合わせる）。`pending` を古い順に送り、送れたら `delayed=true` で知らせる。
- `vercel.json` に 1 日 2 回だけ：日本時間 10:01 と 18:31（UTC `1 1 * * *` と `31 9 * * *`）。`pending` が 0 件ならすぐ終わる（DB を 1 回読むだけ）。

## 4. Chatwork の知らせ
- 送り先：環境変数 `SHIFT_CHANGE_CHATWORK_ROOM_ID`。無ければ開発ルーム（`CHATWORK_DEV_ROOM_ID`／433894375）。本番の共有チャット 57989442 への切り替えは人間側が環境変数で行う。
- トークンは Garden の通知と同じ仕組みの送り方（既存の Garden｜通知への送信を探して同じ関数を使う）。本人のトークンは使わない。
- 文（1 件 1 メッセージ・TO なし）：
```
[info][title]シフトの変更[/title]南薗 優樹さん　12/18（金）14:00〜21:00 → 18:00〜21:00（KING OF TIME に反映済み）
理由：通院のため[/info]
```
  - 休み：`14:00〜21:00 → 休み（KING OF TIME の予定を消しました）` の次の行に `※管理表のときに KING OF TIME で欠勤の入力が必要です`
  - 定休日の出勤：先頭の行の最後に `（テレマの定休日の出勤）`
  - あとで送った分：最後の行に `※KING OF TIME停止中期間のため、遅れてお知らせを送信しています`
  - 停止中で待ちの分は、出したときには知らせない（送れたときに 1 回だけ）。
  - 失敗：`（KING OF TIME に反映できませんでした：理由）`。
  - まだ KING OF TIME へ送っていない月：`（Garden の確定シフトを変更しました。KING OF TIME へはまとめて送ります）`
- 日付は `12/18（金）`、名前は Root の氏名（姓と名の間は半角スペース 1 つ）。
- Chatwork に送れなくても変更は取り消さない（`chatwork_error` に残す）。

## 5. 責任者の画面（みんなのシフト `ShiftManager.tsx`）
- 「KING OF TIME で欠勤の入力が必要な日」の一覧を、今ある「KING OF TIME の画面で有給を入力する日」の近くに足す（`needs_absence=true` の変更・氏名・日付・理由・変更した日時）。今回は表示だけ（確かめる仕組みと管理表の関所は Codex-569）。
- 「変更の記録」：その月の `system_shift_change` を新しい順に（氏名・日付・変更前→変更後・理由・状態）。表は既存の DataTable の型。
- 表のマスで、本人が変更した日は小さな印（例：右上の点）を付け、押した小窓に最後の変更の理由を出す。

## 6. テスト（モック）
- 変更できる日の判定（当日の開始前・後、過去、未確定の月、先の確定月）。
- 時刻の決まり（テレマ・既定の勤務）・理由の検証・同じ内容の拒否。
- 流れ：出勤→`PUT` に note が付く／休み→`DELETE`・needs_absence／停止中→pending（送らない）／未送信の月→garden_only／失敗→failed・kot_error／係 1.4.0→失敗。
- 知らせの文（5 種類）。cron が pending を送って delayed の文になる。
- 回すのは **`npx vitest run src/lib/shift src/app/system/shift src/app/api/system/shift src/app/api/cron/shift-change-pending src/app/liff/shift`** と **`npx tsc --noEmit -p .`** だけ（全体は回さない）。

## 守ること
- 画面の文字はきちんとした日本語（「変更する」「入力してください」）。開発者用語を出さない。
- 新しい定期処理は上の cron 1 本・1 日 2 回だけ。画面の自動の読み直しは足さない。
- 既存の確定・送信・責任者の小窓の動きは変えない。

## 報告
`docs/dispatches/report-codex-568-shift-change-to-kot-20261209.md` に、変えたファイル・migration の要点・テスト結果（件数）を短く。
