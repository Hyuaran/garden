# Codex-556 Bud 口座残高：「残高の推移」タブ（毎月 15 日締めの残高をグラフと表で）（2026-12-01）

## 依頼（後道代表 → 東海林さん・2026-12-01）
- 全グループの残高合計の推移を、グラフと表で見たい
- 毎月 15 日には全部の入出金が終わるので「16 日〜翌月 15 日の終わり」を 1 か月の締めとし、毎月の残高を記録していく
- その締め日に、どの法人のどの銀行にいくらあったかも見られるように
- 過去分もさかのぼれるだけさかのぼる（Claude が本番で 2020-12-15 締めから記録する。Codex は仕組みだけ）
- 東海林さんの決定：タブの並びは **［残高の推移］［口座残高］［カード利用］**、最初に開くタブは **口座残高のまま**。確定は **15 日締め＝16 日の朝に記録したらそのまま確定**（後から直さない）。グラフは一度見てから決める

## 画面の絵
```
Bud ＞ 口座残高・カード利用
［残高の推移］［口座残高］［カード利用］          ← 最初は［口座残高］が選ばれている
表示：(●)法人別 ( )銀行別

（グラフ）締め日ごと（古い→新しい・左→右）の積み上げ棒＝法人別（または銀行別）の残高、折れ線＝グループ合計
          横軸＝「2026/11」のような締め月。縦軸＝円（万円単位の目盛り）。点に乗せると「2026年11月15日締め　グループ合計 n 円／ヒュアラン n 円…」

┌──────────────┬────────────┬────────────┬──────────┬──────────┬───┐
│ 締め日          │ グループ合計 │ 前月との差   │ ヒュアラン │ センターライズ│ … │
├──────────────┼────────────┼────────────┼──────────┼──────────┼───┤
│ 2026年11月15日 │ 123,456,789円│ ↑ +1,234,567 │ …        │ …        │   │
│ 2026年10月15日 │ …            │ ↓ ▲…        │          │          │   │
└──────────────┴────────────┴────────────┴──────────┴──────────┴───┘
（新しい締め日が上。行を押すと、その下にその締め日の「法人×銀行」の表が開く＝今の口座残高の表と同じ形・増減の行は無し・金額だけ）
注記（表の下・小さく）：記録の無い口座は「—」。京都銀行（ヒュアラン）は 2026 年 8 月からの記録です。※注記は「データが null の口座」から自動で作る（口座名と最初の記録の月）
```

## やること
### A. 表（migration は書くだけ・Claude が当てる）
`supabase/migrations/20261201000556_bud_mf_monthly_balances.sql`
- `bud_mf_monthly_balances`：`closing_date date`（毎月 15 日）・`mf_account_id text references bud_mf_accounts`・`balance numeric`（null＝記録なし）・`income numeric`・`expense numeric`（その締めの 1 か月＝前月 16 日〜当月 15 日の取引日の入金・出金の合計）・`source text check (source in ('backfill','cron'))`・`recorded_at timestamptz default now()`・primary key (closing_date, mf_account_id)
- RLS：今の `bud_mf_balance_snapshots` と同じ（見られる口座の行だけ select・書き込みは service_role）
- 関数 `bud_mf_record_monthly_balances(p_closing_date date, p_source text)`（security definer・service_role だけ execute）：
  - 銀行口座（kind='bank'）すべてについて、`balance` ＝ 今の残高（`bud_mf_accounts.balance`）−（取引日が p_closing_date より後の `bud_mf_bank_transactions` の 入金−出金）
  - 口座の最初の取引日より前の締め日：最初の取引の前の残高（＝今の残高 − 全取引の 入金−出金）が 0 なら 0、0 でなければ null（いくらあったか分からない）
  - `income`・`expense` ＝ 取引日が (p_closing_date の前月 16 日)〜p_closing_date の合計
  - **すでに同じ closing_date の行がある口座は上書きしない**（on conflict do nothing＝確定したら変えない）
  - p_closing_date の日が 15 でなければ例外

### B. 毎月の記録（cron）
- `src/app/api/bud/mf-accounts/monthly/cron/route.ts`：毎月 16 日 10:00（日本時間）＝ `vercel.json` に `"0 1 16 * *"`。`verifyCronRequest`。先に今の残高を読み直す必要は無い（30 分ごとの読み込みが動いている）。前日（15 日）を closing_date にして関数を呼ぶ
- 記録できたら Garden通知（`sendGardenNotice`）へ 1 通・TO なし：
  `[info][title]Bud 口座残高：2026年11月15日締めの残高を記録しました[/title]グループ合計 123,456,789 円（前月から ↑ +1,234,567 円）\n画面：https://garden-os.net/bud/bank?tab=trend[/info]`（hidden の口座は数えない）
- `?dry=1` で計算だけ（記録・知らせなし）

### C. 画面（`src/app/bud/bank/*`）
- タブ：`[["trend","残高の推移"],["bank","口座残高"],["card","カード利用"]]`。`useUrlTab` の既定は "bank" のまま（URL `?tab=trend` で推移）
- 推移タブでは［並び替え］［設定］のボタンを出さない
- 新しい部品 `BalanceTrend.tsx`（＋テスト）。データは新しい API `GET /api/bud/mf-accounts/monthly`（`route.ts` と同じ認可・見られる口座だけ・hidden の口座は入れない）で 1 回だけ読む。タブを開いたときに初めて読む（口座残高だけ見る人に余計な読み込みをしない）
- 法人・銀行の名前・並び順は今の口座残高の表と同じもの（`corporations`・`bud_mf_axis_order`・`matrix.ts`）を使う
- グラフ：`react-chartjs-2`（入っている）。積み上げ棒（法人別／銀行別）＋グループ合計の折れ線。色は社長スタイルの変数からライト／ダークで読めるように。幅 4 段階（1527／1280／1024／390）でつぶれない（390 は横スクロール可）
- 表：見出し中央・数字右・日付中央・縦線あり・行ごとに白/グレー・1 列目固定（`border-collapse:separate`）。行全体を押すと下に法人×銀行の表が開く（もう一度押すと閉じる）。前月との差は今の `deltaArrow`／色（`.increase`・`.decrease`）を使う。記録なし（null）は「—」、合計は記録のある口座だけで足し、記録なしを含む欄は数字の後ろに小さく「※」
- 読み込み中は今の `BudTableLoading` の形（ちらつかせない・仮の数字を出さない）。記録が 1 件も無いときは「まだ記録がありません。毎月 16 日に前月 16 日〜15 日の分を記録します」

### D. テスト
- 関数の計算（今の残高からの逆算・最初の取引より前＝0/null・上書きしない）を TypeScript の同じ計算で持つならその単体テスト
- cron（15 日でない日・dry・知らせの文）、API（見られる口座だけ・hidden 除外）、画面（タブの並び・既定が口座残高・行を押すと開く・null の「—」と注記・法人別/銀行別の切り替え）

## 守ること
- **git 操作禁止**・**ブラウザ・computer-use 禁止**・**本番 DB への書き込み禁止**（migration は書くだけ）
- 画面の文字はきちんとした日本語（開発者用語を出さない）・ちらつかせない・ライト／ダーク・改行は LF
- Vercel の呼び出しを増やさない（cron は月 1 回・画面はタブを開いたとき 1 回）
- 長い説明は不要・ファイルは必要な範囲だけ読む
- 画面の型の決まり：`C:\Users\shoji\.claude\skills\garden-style\SKILL.md` を読んで従う

## 確かめ
- `npx vitest run src/app/bud/bank src/lib/bud/mf src/app/api/bud/mf-accounts` が緑、`npx tsc --noEmit` でエラーなし

## 報告
`docs/dispatches/report-codex-556-bud-balance-trend-20261201.md`（変更したファイル・確かめた結果・残ったこと）
