# 毎日の SNS の流れ（いちばん速い形・2026-11-29）

> オーナー「毎日各種 SNS に投稿するので、すぐにパッとできるように事前に準備して。いちばん効率がいい流れを」。
> 用意は週に 1 回、出すのは毎日スマホだけ。考える・探す・書く を毎日の作業から無くす。

## 週に 1 回（土曜・合わせて 約 20 分）

| いつ | 誰が | 何を |
|---|---|---|
| 土曜 5:47 | 自動（スケジュールされたタスク「土曜の投稿キット」） | 次の月〜日の 7 日分の文・画像・動画の台本を作り、`company/weekly/<月曜>.md` と毎日の投稿のページ（`public/note-kit/post/`）を push |
| 土曜のどこか | オーナー（Mac・10〜20 分放っておく） | `cd ~/Documents/leverage-reading && git pull && npm install && npm run mkt:week` ＝ 動画を作る（声＝onyx・1.25 倍速）→ iCloud Drive の「orime SNS/<月曜>」に 7 本を日付つきで入れる |
| そのあと | オーナー（iPhone・2 分） | 「ファイル」→ iCloud Drive →「orime SNS」→ 今週のフォルダ → 右上「…」→「選択」→ 7 本を選ぶ →「共有」→「ビデオを保存」＝写真に入る |
| そのあと | オーナー（5 分） | 毎日の投稿のページで 7 日分を流し読み。【 】や直したい所があれば Claude に言う |

## 毎日（スマホだけ・合わせて 約 10 分）

開くのは 1 か所だけ: **毎日の投稿のページ** https://orime.vercel.app/note-kit/post/index.html （ホーム画面に追加しておく）。今日の日が開いている。上から順に、出したら「済」。

| 順 | 場 | 押すもの |
|---|---|---|
| 1（朝） | note | 「note の下書きを開く」→ 公開（画像・ハッシュタグは下書きに入っている） |
| 2 | X | 「画像を保存」→「X で開く（本文入り）」→ 画像を足して投稿 →「返信をコピー」→ 自分の投稿に返信で貼る |
| 3 | Threads | 同じ（「Threads で開く（本文入り）」・トピック「読書」）。出してから 30 分は返信に答える |
| 4 | Instagram のストーリー | 「画像を保存」→ ストーリー →「リンクをコピー」→ スタンプ「リンク」に貼る →「スタンプの文字をコピー」→ 文字に貼る → 写真とロゴの間に置く → ハイライト「説明書」 |
| 5（21:00） | Instagram のリール | 写真から今日の動画（名前の頭が今日の日付）→「説明欄をコピー」→ 貼る |
| 6（21:00） | TikTok | 同じ動画 →「説明文をコピー」→ 貼る → サウンド（声 100%・曲 10〜15%） |

- 動画の名前は `MM-DD（曜）<名前>.mp4`。写真の中では、いちばん新しい 7 本が今週の分。
- 朝に全部出してもよい（Instagram・TikTok は 21:00 が届きやすい）。
- 投稿のページが開けないとき（サイトの公開が止まっている日）は、claude.ai のアーティファクト「orime 毎日の投稿」（https://claude.ai/artifact/ES2oxooc5BjCD91wYM4wvW・11/30〜12/6 の分）か、`company/weekly/<月曜>.md`。

## 作り方（Claude が直すとき）

- 毎日の投稿のページ: `npm run mkt:post -- company/weekly/<月曜>.md`（`scripts/marketing/post-kit.mjs`・読み方は `postKit.js`・形は `company/weekly/2026-11-30.md`）。画像は note の見出し・ストーリー・`company/weekly/img/<月曜>/` から探して `public/note-kit/post/img/` に写す。`--artifact <ファイル>` でアーティファクト用。
- 動画を iCloud へ: `node scripts/marketing/week-media.mjs`（`npm run mkt:week` の後半）。
- ページは検索に出さない（`/note-kit/` は robots で外し、ページにも noindex）。
