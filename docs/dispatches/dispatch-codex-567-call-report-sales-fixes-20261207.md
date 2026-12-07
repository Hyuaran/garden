# Codex-567 コール集計：WEB窓口の受注は当日の記録だけ・WEBだけの人も人別に載せる・通話時間は稼働の間だけ（2026-12-07）

作業ツリー：C:\garden\a-bloom-008
**git は触らないでください（ブランチ・add・commit をしない）。コミットは人間側が行います。**
**computer-use・ブラウザは使わないでください。** 本番 DB に migration を流さないでください（ファイルを作るだけ。適用は人間側）。
長い説明は不要です。ファイルは必要な範囲だけ読んでください。

営業から来た指摘 3 つを直します。どれも画面（/system/call-metrics）・配信の本文・PDF が共用する部品で直すので、直す場所は 1 か所ずつです。

## A. 表B「結果」の受注：前からのお客様の記録を今日の受注に数えない（`src/app/system/_lib/lp-funnel.ts`）

今：話せた電話（入電に応答・折り返して繋がった）を、番号で顧客アプリの**全期間**の記録に当て、その記録の対応状況で結果を決めている（`buildRecordIndex`）。そのため 11/4 にできて「前確OK」の記録に今日の電話が当たると、今日の受注 1 になる。

直す：
- 入電・折り返しの電話が当たった記録の作成日時（JST の日）が **集計期間の始め（`input.from`）より前** なら、その記録の対応状況は見ずに結果を **「対象外」**（`excluded`）に数える。受注・対応中・見送りには入れない。
- フォームの行（`kind === "form"`）は今どおり（フォームそのものが期間内の記録）。
- 記録が見つからない（`noRecord`）は今どおり。
- これで受注率（受注÷話せた）・有効受注率（受注÷（話せた−対象外））も自然に直る。
- 計算メモ（`calcNotes`）に「前からのお客様の電話 n 件は対象外に数えました」を 1 行足す（n>0 のときだけ）。
- PDF の表B の下の説明・定義（`call-metrics-pdf.tsx` や `lp-funnel-view.ts` の「対象外」の説明があればそこ）に「その日より前にできた記録のお客様の電話（申込み済みのお客様からの問い合わせ等）も対象外に入れます」を足す。

テスト（`lp-funnel.test.ts`）：前日以前にできた「前確OK」の記録に当たる入電応答 → 受注 0・対象外 1。折り返し → 同じ。当日にできた「前確OK」→ 受注 1（今どおり）。

## B. 人別の表：WEB の数字だけの人も載せる（`src/app/system/_lib/call-metrics-merge.ts`）

今：FileMaker のコールが無い人は、WEB申込み（kintone）がある人しか行が作られない。12/7 は上田さん（前確・FileMaker のコールなし）が WEB 応答 1 件・2 分 27 秒あったのに人別の表に出ず、人別の合計と事業別の小計が 1 件ずれた。

直す（仕様 §5.5.5「FileMaker にコールが無い行は、LP の数字のどれかが 1 以上のときだけ出す」のとおりに）：
- INNOVERA の `employee_metrics` のうち、まだ行が無い人（FileMaker の行にも申込みの行にも出ていない employee_id）で、`lp_answered`・`lp_outbound`・`lp_talk_seconds` のどれかが 1 以上の人は、行を足す（名前は Root の `name`、FileMaker 由来の数字は 0、`lpApplications` は 0）。在籍していない Root の人は足さない（`isActiveRoot`）。
- 同じ人が 2 行にならないこと（FileMaker の名前・Root の名前・申込みの名前のどれで既に行があっても足さない）。
- 「（内線未登録）n席」の行は今どおり。

テスト（`call-metrics-merge.test.ts`）：FileMaker なし・申込みなし・WEB応答 1 の人 → 行が 1 つ増え、WEB応答の人別合計が事業別と一致。WEB の数字が全部 0 の人 → 足さない。

## C. 通話時間：稼働時間と同じ「最初のコールから最後のコールまで」の間だけ数える

今：人別の「通話時間」（`talkSecondsOther`＝INNOVERA の LP 以外の通話秒数）は、その人の内線のその日の**全部の通話**。稼働時間は FileMaker のコール履歴の最初のコールの開始〜最後のコールの終わり（から休憩を引く）。12/7 の石原さんは 14 時より前（10:00〜13:33）に内線 2003 で 47 件の通話があり、通話時間 0:50:22＞稼働時間 0:49:24 になった。

直す（migration `supabase/migrations/20261207000567_innovera_talk_within_work_span.sql` で `public.system_innovera_metrics` を作り直す。引数・返す形は変えない。**最新の定義は本番と同じ `20261016000001_system_innovera_metrics_fast.sql` 以降の migrations から探す**。下は本番の今の定義の要点）：
- `employee_metrics.talk_seconds_other` を、その人のその日の **FileMaker のコール履歴の範囲**（`system_call_history` の `call_date` ごとの `min(call_time)`〜`max(coalesce(call_ended_time, call_time))`、JST）に **始まった** LP 以外の通話だけの合計にする。日をまたぐ期間（画面で複数日を選んだとき）は日ごとの範囲の合計。
- 人と FileMaker の名前のつなぎ方は、今の TS（`call-metrics-merge.ts` の `normalizeName`＝空白・全角空白を取る）と同じく、Root の `name` か `filemaker_employee_name` が `system_call_history.employee_name` と（空白を取って）一致するもの。
- その日に FileMaker のコールが無い人の `talk_seconds_other` は 0。
- `lp_answered`・`lp_outbound`・`lp_talk_seconds`・`unassigned`・`circuit_metrics` は今どおり（範囲で絞らない）。
- 速さ：今は `grouped_calls` で先にまとめてから割り当てている（`_fast` の工夫）。範囲の判定に通話の時刻が要るので、まとめ方を変えてよいが、12/7 の 1 日分で今と比べて大きく遅くしないこと（`explain analyze` 相当を報告に。DB には流せないので、考え方と索引の使い方を書くだけでよい）。
- TS：FileMaker のコールが 0 件の行（B で足す WEB だけの人）の「通話時間」は「-」にする（`call-metrics-pdf.tsx` の列と画面 `CallMetricsClient.tsx` の同じ列。稼働時間と同じ扱い）。
- PDF の定義表（`DEFINITIONS`）に「通話時間：INNOVERA の通話秒数のうち、その日の最初のコールから最後のコールまでの間（稼働時間と同じ範囲）に始まった、WEB の回線以外の通話の合計です。」を足し、今の「通話時間と WEBインバウンド…」の文と矛盾しないように直す。

テスト：migration の文字列テストが今あればそれに合わせる（例：`call-metrics-reattribution-migration.test.ts` の形）。TS の「-」表示のテスト。

## テスト
- 回すのは **`npx vitest run src/app/system/_lib src/app/system/call-metrics src/app/api/system/call-report`** と **`npx tsc --noEmit -p .`** だけ（全体は回さない）。スナップショットが変わる場合は中身を確かめて更新し、報告に書く。

## 報告
`docs/dispatches/report-codex-567-call-report-sales-fixes-20261207.md` に、変えたファイル・migration の要点（範囲の作り方・名前のつなぎ方・速さの考え方）・テスト結果（件数）を短く。
