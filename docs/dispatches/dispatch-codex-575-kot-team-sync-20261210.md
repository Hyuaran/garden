# Codex-575 KOT のチーム（雇用区分）を毎日 Garden のチームへ合わせる（2026-12-10）

作業ツリー：C:\garden\a-bloom-008
**git は触らないでください（ブランチ・add・commit をしない）。コミットは人間側が行います。**
**computer-use・ブラウザは使わないでください。** 本番 DB・KOT・LINE・Chatwork には触れない・実送信しない。migration は作らない（今の表で足ります）。
**vercel.json に cron 行は足さないでください**（初回は人間が手で通してから足します）。長い説明は不要です。

## 背景
- KOT ではチームを「雇用区分」（従業員の typeName）で持っている。例：`パート・アルバイト_宮永チーム`／`パート・アルバイト_石原チーム`。正社員など、雇用区分にチーム名が無い人もいる。
- Garden のチームの正は `root_employee_team_history`（今のチーム＝DB 関数 `root_current_team(employee_id)`）。team の値は `宮永チーム・小泉チーム・石原チーム・新人チーム・バックヤード・所属なし` だけ（CHECK 制約）。source は `garden`／`kintone` だけ。
- チームを書いたあとの後始末は `src/app/api/root/employees/[employeeId]/team-history/route.ts` と同じ：`queueRosterPush(employeeId,'team')`（Kintone 名簿へ）と `syncRichMenus(employeeId)`（LINE メニュー）。
- KOT はホスト PC の中継で読む：`enqueueRelayJob('kot', {method:'GET', path:'/employees'}, 'kot-team-sync')` → `waitRelayJob(id,{timeoutMs:60000})`（`src/lib/relay/queue.server.ts`）。結果は従業員の配列（`code`・`key`・`typeName`・`resignationDate` など）。Garden 側の対応は `root_employees.kot_employee_id`（KOT の key）を第一に、無ければ `employee_number` と KOT の `code` で突き合わせる。

## したいこと
1. `src/lib/root/kot-team-sync.server.ts`（置き場所は合わせてよい）に `syncTeamsFromKot({ dryRun, today })`：
   - KOT の従業員を中継で1回読む。退職日（resignationDate）が今日以前の人は除く。
   - typeName の「_」より後ろが上の team の値（`所属なし` 以外）と一致する人だけを対象（一致しなければその人は何もしない＝正社員などは対象外）。
   - Garden の在籍中の社員と突き合わせ、`root_current_team` と違う人だけ、`root_employee_team_history` に1行足す：effective_date＝今日（日本時間）、team＝KOT のチーム、memo＝`KOT の雇用区分から自動反映`、entered_by＝`KOT自動反映`、source＝`garden`。
   - 足した人ごとに queueRosterPush と syncRichMenus（失敗しても他の人は続ける・警告として集める）。
   - dryRun なら書かずに「変える予定の人」だけ返す。
   - 戻り値：`{ checked, changed: [{employeeId, name, from, to}], warnings }`。
2. 知らせ：changed が1人以上で dryRun でないときだけ、Garden通知（`process.env.GARDEN_NOTICE_CHATWORK_ROOM_ID || '450125458'`）へ1通（TO なし）。文面：
   ```
   [info][title]KOT のチームを Garden に反映しました[/title]萩原 結那さん：石原チーム→宮永チーム
   …（1人1行）
   Kintone の従業員名簿と公式 LINE のメニューも合わせて直しました。[/info]
   ```
   名前は姓と名の間を半角スペース1つ（`src/lib/line/person-name.ts` の personName）。警告があれば最後に1行足す。0人なら送らない。中継が動いていない・KOT が読めないときは送らず 500 を返すだけ（中継の停止は別の見張りが知らせる）。
3. `src/app/api/root/kot-team-sync/cron/route.ts`：GET、`verifyBearerRequest(request,'CRON_SECRET')`、`?dry=1` で dryRun。maxDuration 120。結果を JSON で返す。
4. テスト：雇用区分の読み分け（チームあり／なし／退職）、違う人だけ書く・同じなら書かない、dryRun は書かない・送らない、知らせの文面、0人は送らない、中継失敗で 500。

回すのは **`npx vitest run src/lib/root src/app/api/root`**（無ければ作ったテストのパス）と **`npx tsc --noEmit -p .`** だけ。

## 報告
`docs/dispatches/report-codex-575-kot-team-sync-20261210.md` に、変えたファイル・テスト結果（件数）を短く。
