# Codex-586 クルー人事制度 実装報告

- DB — `supabase/migrations/20261211000586_bud_crew_policy.sql` に版台帳、基本時給履歴、RLS、service role 向け権限を定義。R8.12月度（2026-12-01適用・2026-12-11改訂・金）と基本時給1,231円を登録する初期データを同梱。
- 画面 — `src/app/bud/payroll-estimate/` の `PayrollEstimate.tsx` にタブ切り替えを追加。共通の見出しと更新ボタンは `PayrollChrome.tsx`、制度タブは `CrewPolicy.tsx`、掲示と計算表は `PolicyPoster.tsx` と `PolicyTables.tsx`、表示は `crew-policy.module.css`。
- API — `src/app/api/bud/crew-policy/route.ts`。給与試算の閲覧スコープを使用し、基本時給の追加は manager 以上。同日追加は DB の一意制約で検出し、画面上部に表示。
- 計算 — `src/lib/bud/crew-policy/index.ts`。正本の `calc` は `ranks`（時給帯・査定下限）、`closer`（段階別査定幅・稼働基準・降格条件）、`toss`（効率係数・固定時給・昇降格条件）、`incentives`（件数・取消率・社長賞・紹介・研修）、`attendanceMinutes`。掲示用の原文と見出し順は `poster` に保存。
- 検証 — `CrewPolicy.test.tsx`、`route.test.ts`、`crew-policy.test.ts` を追加。テスト用の `seed.test-fixture.ts` は migration の JSON を読み込む。`npx vitest run src/app/bud src/lib/bud src/app/api/bud` は113ファイル・1,283件成功。`npx tsc --noEmit -p .` 成功。画面操作は jsdom で確認し、実ブラウザでの見た目は未確認。
- 判断 — 改訂日は指示書の12月11日を採用し、掲示の注記は Excel 原文を使用。60時間未満は実稼働で降給を判定し、昇給の候補は60時間換算で再判定。換算後に昇給に届かなければ据え置き。スタートアップの差額表示は今日に有効な基本時給を履歴から取得。
- Vercel 呼び出し — 定期は0回/日。人事制度タブを開く・更新を押す・基本時給を保存する操作ごとに1回。例えば10人が1日1回ずつタブを開けば約10回/日。
- migration はファイル作成まで。本番 DB への適用、外部送信、Git 操作は未実施。
