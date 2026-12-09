# Codex-572 実装報告（2026-12-09）

- `src/app/liff/forms/FormsPage.tsx`、`src/app/api/liff/submissions/route.ts`：姓名の空白を半角1つに統一し、現在の登録内容3行と申告の種類3つを表示。マイナンバーの状態は初回の申告APIで取得し、既存の提出フォームを同じLINEトークンで利用する。
- `src/app/system/mypage/_components/SubmissionModal.tsx`、`tabs/ProfileTab.tsx`、`_lib/submission-fields.ts`、`_lib/submission-types.ts`、`_lib/create-submission.server.ts`：LINEと自分の情報で通勤申告の項目を共通化。片道運賃は1円以上の整数、備考は任意、口座種別は「普通」で保存。
- `src/app/root/inbox/page.tsx`、`src/app/api/root/inbox/route.ts`、`src/app/api/system/mypage/submissions/[id]/route.ts`、`src/app/system/mypage/_lib/submission-kintone.server.ts`：受付に新項目を表示し、申告運賃を提案欄の初期値に使用。本人承諾時は承認額と申告内容を履歴に保存し、Kintoneでは既存の文字列欄に経路・申告運賃・適用希望日・備考をまとめる。旧 `station` の申告は旧項目名で表示し、転記も従来どおり。
- テスト変更：`FormsPage.test.tsx`、`api/liff/submissions/route.test.ts`、`root/inbox/page.test.tsx`、`submission-types.test.ts`、`submission-kintone.server.test.ts`。

指定範囲の Vitest は36ファイル・220件成功。`npx tsc --noEmit -p .` も成功。スマホの実機とライト・ダークの見た目は未確認。Kintone転記はモックで検証した。

初回表示の Vercel API 呼び出しは1回のまま。定期実行の追加は0回/日。git、ブラウザ、computer-use、本番DB、外部サービスへの実送信は未使用。
