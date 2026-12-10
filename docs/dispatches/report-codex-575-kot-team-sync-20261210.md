# Codex-575 実装報告（2026-12-10）

- `src/lib/root/kot-team-sync.server.ts` に、KOT の雇用区分と Garden の所属履歴の照合、差分の記録、後続の反映、Garden通知を実装。
- `src/app/api/root/kot-team-sync/cron/route.ts` に、認証付きの GET と `?dry=1` を追加。
- `src/app/api/root/kot-team-sync/cron/route.test.ts` にモックテストを8件追加。
- `npx vitest run src/lib/root src/app/api/root` は16ファイル・90件すべて成功。`npx tsc --noEmit -p .` は成功。
- Vercel の定期呼び出しは現時点で追加0回/日。日次設定後は1回/日の見込み（手動実行を除く）。1実行につき KOT 中継への依頼は1回、待機は最大60秒。
- `checked` は KOT の取得件数。同時実行では、同じ所属変更の履歴が重複する可能性がある。
