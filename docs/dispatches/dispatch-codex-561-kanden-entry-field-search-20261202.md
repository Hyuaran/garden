# Codex-561 関電 事務入力：Ctrl+G で入力欄にそのまま条件を入れて検索（経費精算と同じ検索モード）（2026-12-02）

## 東海林さんの指示（2026-12-02）
「事務入力画面では、経費精算のようにフィールドでの直接検索ができるようにしたい。Ctrl+G ね」

## お手本（経費精算）
- `src/app/bud/expenses/_components/ExpenseReviewPanel.tsx` の検索モード（`searchMode`）：
  - Ctrl+G で検索モードに入る。**いつもの入力画面の欄がそのまま検索の欄になる**（同じ位置・同じ並び・値は空。日付・時刻の欄は文字の欄にしてプレースホルダーで書き方を出す）。上に「検索モード」の帯（1077 行目付近）
  - Enter＝検索する／Esc＝検索モードを抜ける／Ctrl+Enter＝条件を追加（OR）／Ctrl+/＝今の条件を空にする。検索結果を出しているときに Ctrl+G＝検索結果を解除
  - 条件の書き方は FileMaker と同じ（前方一致・==・*・比較・...・!・//）
- 正本のショートカット `src/app/_components/shortcuts/garden-shortcuts.ts`（検索モード 入／解除＝Ctrl+G／Esc）

## 今の事務入力
- `src/app/leaf/kanden/entry/EntryScreen.tsx`：［検索（Ctrl+F）］／［条件検索（Ctrl+F）］で、**別の検索フォーム** `EntrySearch.tsx`（項目を 2 列に並べた別画面）を開く。条件は `requests`（最大 20）→ `onSearch("all" | "tab" | "constrain" | "extend")` → サーバー側の検索（今の仕組み）。検索結果は「検索結果」タブ
- 入力の欄は `EntryFields.tsx`（`searchSections` と同じ項目）と、矢印の枠の日付 `EntryFlow.tsx`

## やること
1. **Ctrl+G で検索モード**（今の Ctrl+F は Ctrl+G に替える。ボタンの文字も「検索（Ctrl+G）」）。検索モードでは、`EntryFields` の入力欄と `EntryFlow` の日付の欄が、そのまま検索の欄になる（同じ位置・同じ並び・値は空・日付は文字の欄で「//・2026/11/1...2026/11/30」のようなプレースホルダー）。写メの欄・コピーのボタン・差分の印など検索に関係ないものは押せないか隠す
2. 画面の上に「検索モード」の帯：書き方の短い説明（前方一致・==・*・>・...・!・//）と、［全案件を検索］［このタブを検索］（検索結果があるときは［検索結果を絞り込む］［検索結果に追加］も）・［条件を追加］［条件を削除］［検索をやめる］。条件が 2 つ以上なら「検索条件 1・2…」のタブ。今の `EntrySearch.tsx` のボタンと説明をここへ移す
3. キー：Enter＝全案件を検索（今の submit と同じ）／Esc＝検索モードを抜ける（入力画面に戻る・元の案件のまま）／Ctrl+Enter＝条件を追加／Ctrl+/＝今の条件を空にする／検索結果を出しているときの Ctrl+G＝検索結果の解除（経費精算と同じ）
4. 検索の中身（サーバー側・`requests` の形・`onSearch` の 4 通り・「検索結果」タブ）は**今のまま使う**。案件一覧の表（`showList`）から開いたときも同じ検索モード
5. 別画面の `EntrySearch.tsx` は使わなくなるので消す（テストも置き換える）
6. 検索モード中は保存しない（欄の変更が案件に書き込まれないこと。Ctrl+S・Ctrl+Enter の保存・エントリーは効かない）
7. 画面の文字はきちんとした日本語。ライト／ダーク。帯は今の画面の色の変数だけで

## テスト
- Ctrl+G で欄が空の検索の欄になる・入力して Enter で今の検索が呼ばれる（`requests` の中身）・Esc で戻る・Ctrl+Enter で条件 2・Ctrl+/ で空・検索結果中の Ctrl+G で解除・検索モード中は保存されない・Ctrl+F では検索モードにならない
- `src/app/leaf/kanden` の既存テストが緑

## 守ること
- **git 操作禁止**・**ブラウザ・computer-use 禁止**・**本番 DB への書き込み禁止**
- 改行は LF・長い説明は不要・ファイルは必要な範囲だけ読む

## 確かめ
- `npx vitest run src/app/leaf src/lib/leaf-kanden` が緑、`npx tsc --noEmit` でエラーなし

## 報告
`docs/dispatches/report-codex-561-kanden-entry-field-search-20261202.md`
