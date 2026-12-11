# Codex-590 テスト修正報告

1. **経費のポーリング（本体）**。300ms の独自タイマーは、サーバー取得を含むファイル内で、描き直されたタブの要素を探していた。 `src/app/bud/expenses/_components/ExpenseReviewPanel.tsx` で `usePolling` に移し、非表示時は停止する。開き続けた場合は1タブあたり定期実行約288,000回/日。DOM 内だけを参照するため、Vercel の追加呼び出しは0回/日。
2. **表の罫線（本体）**。サーバー側処理を使う表に独自の左罫線と選択セルの内側の影があった。 `src/app/system/_components/DataTable/DataTable.module.css` から両方を外し、固定列にも共通の右罫線を使う。選択行は背景色で示す。
3. **検索索引（本体）**。カタログにある `system_haken_party` と `system_haken_worker` の検索ビューと索引が欠けていた。 `supabase/migrations/20261211000590_haken_search_text.sql` で追加し、論理削除済みの受け入れ者は検索から外す。 `src/lib/search/migration.test.ts` は新しい SQL を既存の一致検証に追加した。
4. **閲覧権限（本体）**。シフトの `mine` は旧ラベル、 `confirmed` は未登録だった。同じ照合で見つかった未登録の4件（公式LINEの送信一覧、関電 申込の送信、派遣管理、付与ポイント表）とあわせ、 `supabase/migrations/20261211000591_shift_view_scopes.sql` で登録をレジストリに合わせた。 `src/lib/auth/system-view-integration.test.tsx` は新しい SQL を読み、既存の一致条件で照合する。
5. **従業員API（テスト）**。モックが、許可後の派遣会社IDの補完に使う `in` と2回目の読み込みに未対応だった。 `src/lib/auth/root-view-integration.test.tsx` で仮データを更新し、許可時の読み込み2回と結合結果、拒否時の読み込み0回を検証した。

定期のサーバー取得・cron の追加は0回/日。migration はファイルを作成した。

## 検証

- 対象5ファイルは111件成功。
- `npx tsc --noEmit -p .` は成功。
- 対象外の2件は修正前後とも失敗した。 `employment-contract-pdf-integrity.test.tsx` は `PDFDocument.load(buffer)` の型エラー、 `required-mark.test.tsx` は `src/app/leaf/_templates/input.html` を開く際の `ENOENT`。
- `npx vitest run src` は全808ファイル中798成功、2失敗、8スキップ。全7,417件中7,383成功、2失敗、32スキップ。
