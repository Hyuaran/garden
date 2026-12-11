# Codex-591 給与計算：勤怠の取り込みで「シフトと打刻の照らし合わせ」をし、間違いがあれば先へ進めない（2026-12-11）

作業ツリー：C:\garden\a-bloom-008
**git は触らないでください（ブランチ・add・commit をしない）。コミットは人間側が行います。**
**computer-use・ブラウザは使わないでください。** 本番 DB に触れない（migration はファイルを作るだけ）。外部に送らない。長い説明は不要です。

## 背景
Bud「給与試算」の［給与計算］タブ（`src/app/bud/payroll-estimate/MonthlyPayroll.tsx`・API `src/app/api/bud/payroll-monthly/route.ts`・`src/lib/bud/payroll-monthly/`）。
勤怠は［勤怠を取り込む］で KING OF TIME の **スケジュールの勤務時間** を読む（`attendance.ts`・今日直したばかり。読み方は変えない）。
総務は毎月、営業が勤怠を締めたあとに「シフト（スケジュール）と打刻の照らし合わせ」を手でしている。これを取り込みのときに自動で行い、**間違いがあれば出発点の下書き・計算に進めない**ようにする。

## 取り寄せ（中継の係 `relay(path, timeout)` 経由・どちらも 1 回で月全体）
- スケジュール：`/daily-schedules?start=YYYY-MM-01&end=YYYY-MM-末日`（今も読んでいる。同じ結果を使い回し、2 回取らない）
  - 1 日 1 人の形：`{ employeeKey, clockInSchedule, clockOutSchedule, startEndBreakSchedule[], scheduleTypeName, holidaysObtained: { fulltimeHoliday: {code,name}, halfdayHolidays: [...], hourHolidays: [...] } }`
  - 休みの日は clockIn/Out が無く、`holidaysObtained.fulltimeHoliday.name` が「欠勤」「有休」など。
- 打刻：`/daily-workings/timerecord?start=YYYY-MM-01&end=YYYY-MM-末日`（中継の係は employeeKeys を省いた形も通す。本番で確認済み）
  - 形：`[{ date, dailyWorkings: [{ date, employeeKey, timeRecord: [{ code: "1"=出勤 / "2"=退勤, name, time: "2026-11-01T10:00:37+09:00" }] }] }]`
- 対象の人＝今月の給与計算の名簿（今 `readMonthlyAttendance` に渡している people）だけ。名簿と突き合わせできない人は今と同じく警告。

## 間違い（1 件でもあれば「先へ進めない」）
時刻は **分単位で比べる（秒は切り捨て）**。許容幅・丸めはなし。
1. 遅刻：出勤打刻（その日の最初の出勤）＞シフト開始
2. 早退：退勤打刻（その日の最後の退勤）＜シフト終了
3. 打刻が 2 回以上：同じ日に出勤 または 退勤の打刻が 2 つ以上
4. シフトありで打刻なし／シフトなしで打刻あり／出勤だけ・退勤だけ
5. シフトの開始だけ・終わりだけ（片方が空欄）
- 間違いにしないもの：シフト開始より早い出勤、シフト終了より遅い退勤、全日休暇（欠勤・有休など）で打刻なし。

## 知らせるだけ（止めない）
- 有休：全日・半日・時間の有休がある人と日付（と時間数が分かれば時間数）。「有休手当は給与に手で足してください」と添える。

## 止め方
- 照らし合わせの結果を月ごとに保存する（`bud_payroll_months` に列を足すのが素直。例：`attendance_issues jsonb not null default '[]'`・`attendance_notices jsonb not null default '[]'`）。migration は `supabase/migrations/20261211000592_bud_payroll_attendance_check.sql`（ファイルだけ）。書き込みは今の `bud_payroll_write`（action "attendance"）に乗せる。
- 間違いが 1 件でもある月は、API の `draft`・`confirm`・`calculate` を **InputError** で断る：「勤怠に確認が必要なところが N 件あります。KING OF TIME を直してから［勤怠を取り込む］をやり直してください。」
- 勤怠の取り込み自体は保存してよい（取り込み直せば結果が置き換わる）。

## 画面（給与計算タブ・今の②勤怠の段の下）
```
② 勤怠  KING OF TIME 2026年11月（2026/12/11 17:30）  [勤怠を取り込む]
   ┌ 勤怠に確認が必要なところ：2 件（直すまで出発点・計算に進めません） ──────────┐
   │ 氏名          日付    シフト        出勤   退勤   内容                         │
   │ 竹上　栄秀    11/19   13:30-        13:30  21:00  シフトの終わりが空欄           │
   │ 籔　僚太      11/02   17:00-21:00   -      -      シフトありで打刻なし           │
   └────────────────────────────────────────────────────────────────┘
   有休：田中　実花　11/05・11/12・11/20（有休手当は給与に手で足してください）
③ 出発点  …  [出発点を見る]（間違いがある間は押せない）
④ 計算    …  [計算する]（間違いがある間は押せない）
```
- 表は既存の DataTable（社長スタイル・縦線あり・日付は中央・時刻は中央・文章は左）。0 件なら「勤怠の照らし合わせ：確認が必要なところはありません」を 1 行。
- 画面の文字はきちんとした日本語（「変える」でなく「変更する」等）。開発者用語を出さない。
- 間違いのエラーは画面の上（今の警告と同じ位置）にも出す。

## テスト
- `src/lib/bud/payroll-monthly/` に照らし合わせの単体テスト（上の 1〜5・止めないもの・有休・秒の切り捨て・全日休暇）。API は draft/calculate が断られるテスト。画面は表が出ること・ボタンが押せないこと。
- 回すのは **`npx vitest run src`** と **`npx tsc --noEmit -p .`**。全部緑に。

## 報告
`docs/dispatches/report-codex-591-bud-payroll-attendance-check-20261211.md` に、変えたファイル・migration・テストの件数を短く。
