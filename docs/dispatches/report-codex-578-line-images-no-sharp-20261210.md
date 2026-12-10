# Codex-578 公式 LINE 画像対応の報告（2026-12-10）

ブラウザの Canvas で EXIF の向きを反映し、長辺 1024px の JPEG 見本を作成。品質 0.8 から始め、1MB を超えたら品質を下げる。元画像と見本は別々の署名付き URL で staging に置き、確定時にサーバーが形式とサイズを検証して、バイト列をそのまま公開先へ保存する。

## 変更ファイル

- `src/app/system/line/BroadcastImageFields.tsx`、`src/lib/line/broadcast-images.ts`、`src/lib/line/broadcast-images.server.ts` — 見本生成、署名付き URL の発行、検証と保存。
- `src/lib/line/broadcast-images.test.ts`、`src/app/system/line/settings.test.tsx` — 不正な画像の拒否、有効な画像の公開、品質の再調整、2 ファイルのアップロード、送信ボタンの無効化と画像の取り外しを検証。
- `src/app/api/bud/expense-ocr/route.ts`、`src/app/api/bud/transfer-invoice-ocr/route.ts`、`src/app/api/rill/mail/intake/notice-draft/route.ts`、`src/lib/my-number/submission.server.ts` — sharp の読み込みを削除。OCR は元画像を使い、個人番号写真は元形式で保存する。画像によっては OCR へ渡すデータ量や写真の保存容量が増える。
- `src/lib/line/contact-roster.test.ts`、`src/app/api/liff/my-number/route.test.ts`、`src/app/api/system/mypage/my-number/route.test.ts`、`src/app/root/contracts/_lib/employment-contract-pdf-integrity.test.tsx` — 画像の寸法確認やテスト用画像を sharp 非依存に変更。

## 検証結果

- `npx vitest run src/lib/line src/app/system/line src/app/api/system/line` — 24 ファイル・207 件すべて成功。
- `npx tsc --noEmit -p .` — エラー 0 件。
- `src` の sharp 参照は 0 件。実ブラウザの確認は行わず、画面テストは Canvas をモックした。LINE 以外の変更は指定の型チェックで確認した。
- 画像アップロードでの Vercel 呼び出しは 1 枚あたり開始 1 回と確定 1 回。1 日に N 枚なら 2N 回で従来どおり。定期呼び出しの追加は 0 回／日。
