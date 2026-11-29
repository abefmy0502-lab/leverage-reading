# note の説明書を Instagram のストーリーに（2026-11-29）

> オーナー「インスタのストーリーに note の投稿を載せて、それを保存するやつ（ハイライト）で貯める」。
> Instagram のプロフィールのリンクは App Store 1 つのまま（`ig_profile`・2026-11-22 オーナー）。note へはストーリーのリンクのスタンプで送る。

## 画像（1080×1920）

| 番号 | ファイル | note の URL（公開したら確かめる） |
|---|---|---|
| 0 はじめに | `00-story.png` | https://note.com/orime_app/n/n19fe041621a2 |
| 1 相談 | `01-story.png` | https://note.com/orime_app/n/ne40e9f633637 |
| 2 メモの書き方 | `02-story.png` | https://note.com/orime_app/n/nd2402be6b7a7 |
| 3 本を入れる | `03-story.png` | https://note.com/orime_app/n/n0d0698d49402 |
| 4 行動 | `04-story.png` | https://note.com/orime_app/n/n03502b0fa3be |
| 5 振り返り | `05-story.png` | https://note.com/orime_app/n/n7b180198a948 |
| 6 AI 選書 | `06-story.png` | https://note.com/orime_app/n/n6937185a635a |
| 7 積読と読書計画シート | `07-story.png` | https://note.com/orime_app/n/n0748d955eeed |
| 8 読書中と集中モード | `08-story.png` | https://note.com/orime_app/n/n938cfc61b5dc |
| 9 読了 | `09-story.png` | https://note.com/orime_app/n/n3187d5409771 |
| 10 無料プランとプラン | `10-story.png` | https://note.com/orime_app/n/nc43fddc0d415 |
| ハイライトの表紙 | `cover.png` | — |

- 書き出し: `FONT_DIR=<@fontsource の置き場> node scripts/note-stories.mjs`（中身は見出し画像と同じ `scripts/noteHeaders.js`）。Mac の localhost からは `http://localhost:8000/note-kit/stories/<名前>.png`。
- 実在の本の表紙は載せない（0 は写真の下のほう＝ペンと眼鏡）。

## 出し方（スマホの Instagram・1 本 約 1 分）
1. その日の note を公開したあと、`NN-story.png` をストーリーに上げる。
2. スタンプ →「リンク」で note の記事の URL を入れ、「ステッカーのテキストをカスタマイズ」で下の文字にして、写真とロゴの間に置く（白・横幅の半分くらい）。**英字を入れない**（スタンプは英字を大文字にする＝「ORIME」になる）。
   - 0 説明書を読む・1 相談の使い方を読む・2 メモの書き方を読む・3 本の入れ方を読む・4 行動の使い方を読む・5 振り返りの使い方を読む・6 AI 選書の使い方を読む・7 積読の使い方を読む・8 集中モードの使い方を読む・9 読了の使い方を読む・10 プランの違いを読む
3. 出したら、ストーリーの右下「ハイライト」→ 新しいハイライト「説明書」（2 本目からは「説明書」を選ぶ）。
4. はじめの 1 回だけ、ハイライトを長押し →「ハイライトを編集」→「カバーを編集」で `cover.png`。
- 今日の 0・1 もさかのぼって上げてよい（順に 0 → 10 で並ぶ）。
