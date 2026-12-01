
# Codex-556 実装報告

## 変更したファイル

- `supabase/migrations/20261201000556_bud_mf_monthly_balances.sql` — 15 日締めの残高を口座ごとに逆算し、前月 16 日〜当月 15 日の入出金とともに記録。口座の閲覧権限を引き継ぎ、確定済みの行は上書きしない。
- `src/app/api/bud/mf-accounts/monthly/route.ts` — 閲覧できる非表示設定のない銀行口座の履歴を返す。
- `src/app/api/bud/mf-accounts/monthly/cron/route.ts`、`vercel.json` — 毎月 16 日 10:00（日本時間）の確定、Garden通知、書き込みと通知を伴わない `dry=1` を追加。
- `src/lib/bud/mf/monthly.ts` — 履歴の型と締め日の表示・前月計算を共通化。
- `src/app/bud/bank/BankAccounts.tsx`、`BalanceTrend.tsx`、`bank.module.css` — 既定の口座残高を維持し、左端に残高の推移を追加。積み上げ棒と合計線、法人別・銀行別、締め日ごとの明細、欠損の注記を表示する。
- `src/app/api/bud/mf-accounts/monthly/route.test.ts`、`src/app/bud/bank/BalanceTrend.test.tsx` — API の閲覧範囲、cron の日付・試算・通知文、タブ・初回読み込みと手動更新・切り替え・明細・欠損を検証。

## 確認結果

- `npx vitest run src/app/bud/bank src/lib/bud/mf src/app/api/bud/mf-accounts` — 20 ファイル、120 件成功。
- `npx tsc --noEmit` — 成功。
- CSS の指定色から求めたコントラスト比（ライト／ダーク）は、ページ見出し 14.43:1／12.23:1、表見出し 15.74:1／11.39:1、グラフ軸 5.46:1／8.91:1、注記 5.00:1／10.25:1。
- Vercel の追加呼び出しは cron が月 1 回（日平均約 0.033 回、実行日は 1 回）。画面は推移タブを初めて開くたびに 1 回（同じ画面を開いたままタブを往復しても 1 回）。更新マークは押すたびに 1 回。1 日の追加見積もりは実行日の cron 1 回に、当日の推移タブ初回表示・手動更新の回数を加えた値。定期の取り直しは追加なし。

## 残ったこと

- migration は作成済み。SQL の実行検証、本番適用、2020-12-15 締めからの過去分の記録は未実施。
- ブラウザ・computer-use を使っていないため、1527／1280／1024／390 px とライト／ダークでの実際の描画、グラフの見え方は確認待ち。Git 操作と本番 DB への書き込みは実施なし。
- Garden通知が失敗した場合は cron がエラーを返す。確定済みの残高は保持され、同じ締め日の cron 再実行で新規記録がなければ通知の再送は行わない。
