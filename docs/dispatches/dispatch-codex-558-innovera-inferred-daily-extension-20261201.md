# Codex-558 テレマ：席が固定でない人の内線を、通話先の番号から日ごとに自動で割り当てる（2026-12-01）

## 背景
- テレマ コール集計ポータルの「通話時間」は、INNOVERA の通話を内線で人に結び付けて出している（`supabase/migrations/20261016000001_system_innovera_metrics_fast.sql` の `assigned`：① Root の固定内線 `innovera_extension`／`innovera_mobile_extension` → ② `system_innovera_daily_extension`（その日・その時間帯の席））
- ② は打刻で自席を入れてもらう前提の表で、まだ空。席が固定でない人（2026-11-30 は 林 佳音・神田 七星・長田 蒼空・竹上 栄秀・樋本 葵）は通話時間が「-」になる
- 東海林さん（2026-12-01）：Root には登録しない（固定席ではない）。打刻が Garden で動くまでの間、通話先の番号から自動で割り当てる（Claude の案を了承）

## 調べた結果（Claude・本番）
- コール履歴 `system_call_history`（employee_name・call_date・call_time・phone_number）と INNOVERA `system_innovera_call`（caller_num＝内線・callee_num_norm・start_time・call_type 2＝発信）を、同じ日・同じ番号で突き合わせると、その人の内線がはっきり出る（11/30：林 2029＝252 件／神田 2037＝260／長田 2016＝206／竹上 2017＝169／樋本 2024＝122。固定内線の 4 人も登録どおり）
- 日によって席が替わる人がいる（11/16〜30：神田 2037/2043/2026・長田 2016/2017・樋本 2024/2025/2030）

## やること
### A. migration（書くだけ・Claude が当てる）`supabase/migrations/20261201000561_innovera_inferred_daily_extension.sql`
- `system_innovera_daily_extension.source` の check に `'inferred'` を足す（推定で入れた行）。推定の行は必ず `ended_at` を入れる（作業中の一意の索引 `ended_at is null` とぶつからないように）
- 関数 `system_innovera_infer_daily_extension(p_from date, p_to date) returns jsonb`（security definer・service_role だけ）：
  1. 対象日ごとに、`system_call_history` の行（社員名→Root の在籍者に名前で結び付ける。今の集計と同じ結び付け方を使う）と、INNOVERA の発信（`call_type = 2`・内線は 4 桁の数字）を、**同じ日・同じ相手の番号**（数字だけにしたもの）で突き合わせ、人×内線ごとに一致件数・最初と最後の一致時刻を出す
  2. 割り当てる条件：その日の一致が **10 件以上** で、その人の一致件数の **半分以上**（1 日に 2 つの席を使った人は、それぞれが 10 件以上なら両方）。**Root に固定の内線がある人は割り当てない**（固定が先に効くため）。**誰かの固定の内線は割り当てない**
  3. 時間帯：その人のその日の席が 1 つなら、その日の 0:00〜24:00（日本時間）。2 つ以上なら、一致した時刻の順に並べ、席が替わった前後の一致の真ん中で区切る（最初の席は 0:00 から、最後の席は 24:00 まで）。同じ内線を同じ時間帯に 2 人が使った形になったら、一致件数の多い方だけ（少ない方は割り当てない）
  4. 書き方：対象日の `source = 'inferred'` の行を消してから入れ直す（`source = 'clock_in'`／`'admin_change'` の行がある人・日は触らない＝打刻が優先）。`work_date`・`extension`・`started_at`・`ended_at`（＝時間帯の終わり）・`ended_reason` は null のまま・`approved_by_employee_id` null
  5. 戻り値：日ごとの割り当て件数
- `system_innovera_metrics` は変えない（今の ② がそのまま使う）。ただし ② の結び付けは `d.started_at <= c.start_time and c.start_time < coalesce(d.ended_at, …)` なので、推定の行の時間帯がその日全体を覆うことを確かめる

### B. いつ動かすか（Vercel の呼び出しを増やさない）
- `src/app/api/system/call-ingest/route.ts`：コール履歴の取り込みの最後（`system_call_rollup_refresh` の後）で、取り込んだ日（`refreshDates`）について `system_innovera_infer_daily_extension` を呼ぶ。失敗しても取り込み自体は成功のまま（警告だけ記録）
- `src/app/api/system/call-report/cron/route.ts`（21:00 の自動配信）：集計の前に、その日の分を 1 回呼ぶ

### C. 表示
- 定義の文（PDF `src/app/system/_lib/call-metrics-pdf.tsx` の「通話時間と WEBインバウンド」の行と、ポータルの定義の欄）に 1 文足す：「席が固定でない人は、その日のコール履歴と通話先の番号が同じ INNOVERA の発信から席（内線）を推定して数えます（打刻で席を入れた日はそちらを使います）」
- 「（内線未登録）」は今のまま（割り当てられなかった内線だけが出る）

### D. テスト
- 関数の考え方を TypeScript で持つなら、その単体テスト（10 件・半分の条件・固定内線の人は対象外・席替えの区切り・打刻の行を消さない）。SQL のテストファイル `supabase/tests/` にも同じ確かめ
- call-ingest・call-report cron で関数を呼ぶこと（失敗しても止まらないこと）

## 守ること
- **git 操作禁止**・**ブラウザ・computer-use 禁止**・**本番 DB への書き込み禁止**（migration は書くだけ。過去分の割り当ては Claude が本番で流す）
- 画面の文字はきちんとした日本語・改行は LF
- 長い説明は不要・ファイルは必要な範囲だけ読む

## 確かめ
- `npx vitest run src/app/system src/app/api/system` が緑、`npx tsc --noEmit` でエラーなし

## 報告
`docs/dispatches/report-codex-558-innovera-inferred-daily-extension-20261201.md`
