# Codex-590 前から落ちているテスト 5 件を直す（2026-12-11）

作業ツリー：C:\garden\a-bloom-008
**git は触らないでください（ブランチ・add・commit をしない）。コミットは人間側が行います。**
**computer-use・ブラウザは使わないでください。** 本番 DB に触れない（migration はファイルを作るだけ）。外部に送らない。長い説明は不要です。

## 方針
1 件ずつ **原因を確かめてから** 直す。
- 本体（画面・API・DB の決まり）が今のきまりに反している → **本体を直す**（テストは変えない）。
- 本体は正しく、テストの仮データ・期待値が古いだけ → **テストを直す**。
- どちらにしたかと理由を報告に書く。下の 5 件以外は触らない。

## 落ちているテスト
1. `src/lib/hooks/polling-guard.test.ts`「一定間隔のサーバー取得を共通フックに限定する」：`src/app/bud/expenses/_components/ExpenseReviewPanel.tsx` が共通の `usePolling` を使わずに一定間隔で取りに行っている（2026-10-27 の Vercel 料金の件のきまり）。→ 本体を `usePolling` に直す見込み（間隔・画面が隠れているときに止まるなどは usePolling の決まりどおり）。
2. `src/lib/ui/table-style-source.test.ts`「固定列も通常のセルも同じ一本の罫線を使う」：`src/app/system/_components/DataTable/DataTable.module.css`。表は縦線あり・1 列目固定は `border-collapse: separate` で、影で線を描かない（東海林さんの指摘 11/12）。→ どちらがきまりに合っているか確かめて直す。
3. `src/lib/search/migration.test.ts`「indexes exactly the catalog field/title union…」：検索の対象（catalog）54 項目と、DB 側の索引 52 項目がずれている。→ 足りない 2 つを特定し、catalog が正しければ索引を足す migration を作る（ファイルだけ。番号は 20261211000590_）。catalog 側が間違いなら catalog を直す。
4. `src/lib/auth/system-view-integration.test.tsx`「SQL の全 scope・既定役職が registry と一致し…」：`('system-shift','mine','シフト：自分のシ…` が SQL 側に無い。→ 画面の閲覧権限（歯車）が DB で扱えるよう、scope を足す migration を作る（ファイルだけ。既存の scope 追加の migration の書き方に合わせる）。
5. `src/lib/auth/root-view-integration.test.tsx`「employees: API は許可後に管理者接続で読み、制限時はDBを読まない」：`src/app/api/root/view-data/route.ts:59` で落ちる。→ 原因を確かめて直す。

## テスト
- 回すのは **`npx vitest run src`** と **`npx tsc --noEmit -p .`**。**全部緑**にすること（今日の時点で落ちているのはこの 5 件だけ）。

## 報告
`docs/dispatches/report-codex-590-fix-broken-tests-20261211.md` に、5 件それぞれ：原因・本体かテストか・変えたファイル・作った migration（あれば）を短く。最後に全体のテストの件数。
