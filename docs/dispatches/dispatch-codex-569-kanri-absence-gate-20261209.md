# Codex-569 管理表ポータル：締めの確認に「欠勤の入力」の関所を足す（2026-12-09）

作業ツリー：C:\garden\a-bloom-008
**git は触らないでください（ブランチ・add・commit をしない）。コミットは人間側が行います。**
**computer-use・ブラウザは使わないでください。** 本番 DB に migration を流さないでください（要るならファイルだけ。たぶん要りません）。KING OF TIME・Chatwork に実際に送るテストはしないでください（モックだけ）。
長い説明は不要です。ファイルは必要な範囲だけ読んでください。

## 背景
Codex-568 で、本人が確定シフトを「休み」に変えると KING OF TIME の予定を消すようにした。欠勤は KING OF TIME の WEB API では入れられない（パターン方式のためエラー 549）ので、**管理表のときに人が KING OF TIME の画面で欠勤を入れる**。欠勤は有休の付与に関わるため抜けると困る。そこで管理表ポータルの「打刻と締め」（`src/app/system/kanri/KotPunchPanel.tsx`・`src/app/api/system/kanri/kot-closing/route.ts`）の［締めを確かめる］で、欠勤が入っているかも確かめ、入っていなければ［データを取り込む］を押せないようにする（締めが未の人がいるときと同じ止め方）。

## 1. 対象
- `system_shift_change` のうち、**同じ人・同じ日の最後の変更**が `needs_absence = true` で、`absence_checked_at is null`、`work_date` が対象日の月の 1 日〜対象日のもの（対象日より前の日の取りこぼしも拾う）。
  - 「最後の変更」の考え方は `src/app/system/shift/ShiftChangeHistory.tsx` の `absenceRows` と同じ（共通の純粋関数にして両方で使う。置き場所は `src/lib/shift/change.ts` など）。

## 2. KING OF TIME で確かめる
- 対象の日ごとに `GET /daily-workings/{date}`（今の締めの確認と同じ `punchRelay`・対象日の分は今読んでいる結果を使い回す。他の日の分だけ追加で読む）。
- その人（`root_employees.kot_employee_id` ↔ `/employees` の `code` → `key`。今の照合と同じ）の行の `holidaysObtained.fulltimeHoliday.name` が **「欠勤」または「有休」を含む**なら入力済み。
  - 実データの形（2026-11-01・営業）：`"holidaysObtained": { "fulltimeHoliday": { "code": "3", "name": "欠勤" }, "halfdayHolidays": [], "hourHolidays": [] }`
- 入力済みの分は `absence_checked_at = now()` にする（service_role・その行だけ）。以後は対象から外れる。
- 入っていない分は返して画面に出す。

## 3. API（`kot-closing/route.ts`）
- 返り値に `absences: { name, work_date, reason, entered: boolean }[]` を足す（入っていない分＋今回入っていると確かめた分）。
- `confirmed` は「全員締めずみ **かつ** 欠勤の入っていない人が 0」。
- 対象が 0 件なら KING OF TIME を追加で読まない（今と同じ回数）。

## 4. 画面（`KotPunchPanel.tsx`）
「KING OF TIME の締め」の枠の下に：
```
KING OF TIME の欠勤
  欠勤の入力が必要な人がいます。KING OF TIME の画面で欠勤を入力してから、もう一度確かめてください。
  ・南薗 優樹　12/18（金）　理由：通院のため
（0 件のとき）欠勤の入力が必要な人はいません。
（確かめた分）・南薗 優樹　12/18（金）　入力済み
```
- 未入力があるとき［データを取り込む］は押せない（締め未と同じ）。今ある［確かめずに進む］はそのまま使える（小窓の文に「欠勤の入力」も含める）。
- 締めの確認前は今の表示のまま（欠勤の欄は確かめた後に出す）。

## 5. シフトの画面
- みんなのシフトの「KING OF TIME で欠勤の入力が必要な日」は `absence_checked_at` が入った分に「入力済み」と出す（一覧から消さない・その月の分）。

## 6. テスト（モック）
- 最後の変更だけを対象にする／月初〜対象日だけ／入力済み（欠勤・有休）と未入力の判定／入力済みで `absence_checked_at` を書く／対象 0 件なら追加の読み取りなし／未入力があると confirmed=false／画面の文と［データを取り込む］が押せない。
- 回すのは **`npx vitest run src/app/system/kanri src/app/api/system/kanri src/lib/shift src/app/system/shift`** と **`npx tsc --noEmit -p .`** だけ。

## 守ること
- 画面の文字はきちんとした日本語。開発者用語を出さない。
- 定期処理・自動の読み直しは足さない（ボタンを押したときだけ読む）。
- 今の締めの確認・打刻の送信の動きは変えない。

## 報告
`docs/dispatches/report-codex-569-kanri-absence-gate-20261209.md` に、変えたファイル・テスト結果（件数）を短く。
