# Codex-565 実装報告

- `src/app/system/_lib/call-report-v3.ts` で獲得方法の小計の下に、組の点数とポイント表の商品ごとの件数を表示。同件数の商品は日本語ロケールの文字順で表示。
- `src/app/system/_lib/call-report-v3.test.ts` で商品名の集約と並び順を追加検証し、立ち上げ・管理会社回収を含む期待値を更新。
- `src/app/system/_lib/__snapshots__/call-report-v3.server.test.ts.snap` を新しい配信文に更新。

## 検証

- `npx vitest run src/app/system/_lib` は21ファイル・165件すべて成功。
- `npx tsc --noEmit -p .` は終了コード0。
- Vercel 呼び出しの増加見込みは0回／日。
