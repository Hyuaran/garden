# Codex-577 公式 LINE の一斉送信：だれに送ったかを残して、履歴で見られるようにする（2026-12-10）

作業ツリー：C:\garden\a-bloom-008
**git は触らないでください（ブランチ・add・commit をしない）。コミットは人間側が行います。**
**computer-use・ブラウザは使わないでください。** 本番 DB・LINE に触れない・実送信しない。migration は **ファイルを作るだけ**（適用は人間側）。長い説明は不要です。

## 今
- 送る前の「送信の確認」の小窓には、送る人の名前が全員並ぶ（このままでよい）。
- 送ったあとの送信履歴（`src/app/system/line/LineManager.tsx` の `sentView` の小窓）には、人数（送信済・失敗）しか出ない。`system_line_broadcast` に送った人を残していない。

## したいこと
- `system_line_broadcast` に `recipients jsonb`（null 可・既定 null）を足す migration。中身は `[{employee_id, name, ok}]`（name は送った時点の名前、ok は送れたか）。
- 即時送信（`src/app/api/system/line/manage/route.ts` の send）と予約送信（`src/lib/line/scheduled.server.ts`）で、送ったあとに recipients を保存する。今は LINE へ 500 人ずつまとめて送っているので、まとまりごとの成否をその中の人の ok にする。送る人の名前と employee_id は、送る人を決めたときの一覧（`recipients(...)` の結果）から取る。同じ LINE に紐づく人が2人いても、両方の名前を残す。
- 送信履歴の詳細の小窓に「送った人」の行を足す。名前を丸い枠で並べる（「送信の確認」の小窓と同じ見た目）。送れなかった人は名前の後ろに「（失敗）」と付け、先頭に並べる。recipients が null（これまでに送った分）なら「記録なし（2026年12月10日より前の送信）」と出す。
- 予約の一覧の詳細（`ScheduledBroadcasts.tsx`）でも、送り終わった予約なら同じく「送った人」を出す。
- 画面の文言はきちんとした日本語。css は増やさない（今のインラインの書き方に合わせる）。

## テスト
- 即時・予約とも recipients が保存される（成否の付け方・同じ LINE の2人）／履歴の小窓に名前・失敗の印・記録なしが出る。
- 回すのは **`npx vitest run src/lib/line src/app/system/line src/app/api/system/line`** と **`npx tsc --noEmit -p .`** だけ。

## 報告
`docs/dispatches/report-codex-577-line-broadcast-recipients-20261210.md` に、変えたファイル・migration のファイル名・テスト結果（件数）を短く。
