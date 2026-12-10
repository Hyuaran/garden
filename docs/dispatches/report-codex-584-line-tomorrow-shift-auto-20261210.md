# Codex-584 実装報告

日本時間の明日のシフトを、勤務時間帯ごとに LINE 連携済み・ブロックなしの人へ送る cron 用 GET を追加した。送信前に対象日の実行枠を確保する。予定が空なら処理を終了し、取得に失敗した日は Garden 通知を一度送り、手動送信を案内する。dry run は対象者と文面を返す。送信一覧では「明日のシフト連絡」「自動」と表示する。

## 変更ファイル

- 自動送信 — `src/lib/shift/tomorrow-notice.server.ts`、`src/app/api/cron/line-tomorrow-shift/route.ts` と各テスト。
- 出勤表 — `ShukkinClient.tsx` とテスト、`_lib/shukkin.ts`、`_lib/members.server.ts`、`_lib/kot-schedule.server.ts`、`src/app/api/system/shukkin/{members,kot-schedule}/route.ts`、`src/app/root/_lib/kot-api.ts`。既存の CSV 読み込みに加え、LINE 連絡用の「明日の予定を取得」を追加した。
- LINE — `src/lib/line/{shukkin-send.server,tomorrow-shift,send-list,send-list.test}.ts`、`src/app/api/system/shukkin/line-send/route.ts`、`src/app/api/system/line/send-list/route.ts`。

## 予定の取得と検証

- 出勤表と cron は `readShukkinMembers` で並びの設定を読み、`readShukkinKotSchedule` で KING OF TIME の対象日を取得する。既存の `kotFetchViaRelay`／`fetchKotDailySchedules` が Supabase の中継キューを経由し、ホスト PC から従業員一覧と対象所属の日別予定を取得する。中継の待機は各回最大15秒、取得全体の待機予算は60秒。文面と対象グループは既存の `buildLineShiftBlocks` を使う。
- 既存の中継では予定の空応答と JSON 解析不能な応答が同じ扱いになる。この判定は既存の `fetchKotDailySchedules` に従う。実際の中継と配信は未検証。
- 指定の Vitest は42ファイル・283件すべて成功。`npx tsc --noEmit -p .` は成功。
- Vercel は cron 登録後、毎日10:00 JST（01:00 UTC）に1回／日。画面の予定取得はボタン1操作につき1回。中継待機による Vercel の追加呼び出しは0回。今回は cron 未登録のため定時呼び出しは0回。
- migration は不要。git、computer-use、ブラウザ、本番 DB、KING OF TIME、LINE、Chatwork は使用していない。
