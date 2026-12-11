# Codex-591 勤怠の照らし合わせ 実装報告

- `src/lib/bud/payroll-monthly/attendance.ts`・`attendance-check.ts` で、月全体のシフトと打刻を各1回取得し、名簿に照らして分単位で比較。有休は案内のみ。開始または終了が空欄のシフトは、確認事項を保存し、その日の勤務時間は登録しない。
- `src/app/api/bud/payroll-monthly/route.ts` と `MonthlyPayroll.tsx` で、確認事項がある月の下書き・確定・計算を停止。勤怠欄の表、画面上部の警告、有休の案内を追加。
- `supabase/migrations/20261211000592_bud_payroll_attendance_check.sql` を作成。勤怠、確認事項、有休の案内を同じ処理で保存。従来の取込済み月は再取込時に初めて照合する。migration は未適用。外部への通信は行っていない。
- テスト追加は `attendance-check.test.ts`・`route.test.ts`・`MonthlyPayroll.test.tsx` の20件。既存の `monthly.test.ts` も更新。対象5ファイル31件成功。`npx vitest run src` は7,400件成功、32件スキップ、失敗0件。型検査 `npx tsc --noEmit -p .` は成功。
- Vercel の追加呼び出しは0回／日。既存の手動取込で打刻を1回追加取得する。勤怠取込を1日N回行う場合、既存と同じ給与計算APIへのPOSTと表示用GETが各N回。
