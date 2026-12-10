# Codex-578 公式 LINE の画像：sharp をやめて、見本はブラウザで作る（2026-12-10・急ぎ）

作業ツリー：C:\garden\a-bloom-008
**git は触らないでください（ブランチ・add・commit をしない）。コミットは人間側が行います。**
**computer-use・ブラウザは使わないでください。** 本番 DB・LINE・Storage に触れない・実送信しない。migration は作らない。長い説明は不要です。

## 何が起きたか
Codex-576 の `src/lib/line/broadcast-images.server.ts` が `import sharp from 'sharp'` をしていて、本番（Vercel・linux）で sharp が読み込めず（libvips-cpp.so が無い）、`/api/system/line/manage` が GET も含めてすべて 500 になった。本番はロールバック済み。

## したいこと
- **サーバ側から sharp を完全になくす**（import もしない。`src` に sharp の import が1つも残らないこと）。
- 見本（LINE の previewImageUrl・1MB まで）は **ブラウザで作る**：画像を選んだら `<canvas>` で長い辺 1024px の JPEG（品質 0.8、1MB を超えたら品質を下げて作り直す）を作り、元の画像と見本の2つを上げる。EXIF の向きは `createImageBitmap(file, { imageOrientation: 'from-image' })` で合わせる。
- 上げ方は今の「署名付き URL で staging に置く → finish で検証して公開の置き場へ移す」の形のまま、元と見本の2つ分にする（開始で2つの署名付き URL を返す、など）。
- finish でサーバが確かめること：元＝JPEG/PNG の先頭バイト・10MB まで、見本＝JPEG の先頭バイト・1MB まで。中身の作り直しはしない。
- Vercel の呼び出し回数は今と同じか少なく（1枚につき 開始1回＋確定1回）。
- 画面の動き（選ぶ→見本→外す、上げている間は送れない）と文言は変えない。

## テスト
- サーバ：sharp を使わない／見本が JPEG でない・1MB 超・元が JPEG/PNG でない を断る／正しい2つで公開 URL が返る。
- 画面：選ぶと元と見本の2つが上がる（canvas はモックでよい）。
- 回すのは **`npx vitest run src/lib/line src/app/system/line src/app/api/system/line`** と **`npx tsc --noEmit -p .`** だけ。

## 報告
`docs/dispatches/report-codex-578-line-images-no-sharp-20261210.md` に、変えたファイル・テスト結果（件数）を短く。
