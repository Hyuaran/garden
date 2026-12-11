# Codex-589 実装報告

- `src/app/api/bud/mf-accounts/cron/route.ts` で、残高同期が成功した回のレスポンス返却後に通知を実行。
- `src/lib/bud/mf/jisha-carrier-notice.ts` に摘要判定、10:00（日本時間）以降のまとめ送信（1通50件まで）、送信済み記録、Garden の障害・復旧通知を実装。
- `src/lib/bud/mf/jisha-carrier-notice.test.ts` と `src/app/api/bud/mf-accounts/routes.test.ts` にモックテストを追加。
- `supabase/migrations/20261211000589_bud_jisha_carrier_notices.sql` に設定・送信済み記録・対象抽出・並行実行防止を追加。初期値は無効。migration は作成のみ。

確認後、次の SQL を1回実行すると、その時点より後に初めて観測された取引が通知対象になる。

```sql
update public.bud_jisha_carrier_notice_settings
set enabled = true, started_at = now()
where id = 1 and enabled = false;
```

- 送り先は `BUD_JISHA_CARRIER_CHATWORK_ROOM_ID`。未設定時は開発ルーム `433894375`。本番は HRグループ【経理】の `234574616` を設定。障害・復旧には既存の `GARDEN_NOTICE_CHATWORK_ROOM_ID` を使用。
- Vercel は既存の30分 cron に相乗りし、対象ルートは48回/日のまま。追加呼び出しは0回/日。
- `npx vitest run src/lib/bud src/app/api/bud` は248件成功。`npx tsc --noEmit -p .` は成功。外部サービスへの実通信と DB への migration 適用は未実施。
- Chatwork が受理した後、送信済み記録の保存前に障害が起きると、次回重複する可能性がある。再試行対象は同期後の取引表に残っている取引。
