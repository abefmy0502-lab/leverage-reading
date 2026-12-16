# AI で回す SNS の作り方（動画・画像・文）— 週 1 回 60〜90 分

> 2026-10-11 作成（マーケの自動化の担当）。オーナー向けの手順書。
> **訴求の正は `company/marketing-master-plan-2026-10.md`**（軸「読書を、受け身から会話へ」・5 つの柱・客・顔なし・0 円）。言葉は CLAUDE.md の用語の正典と `company/brand-guardrails.md`。
> 中身の文の見本は `company/launch-2026-11/`（`sns-playbook.md`・`x-posts.md`・`short-video-scripts.md`・`instagram-carousels.md`・`calendar.md`）。
> **SNS は Instagram・Threads・X・note の 4 つ**（2026-10-11 オーナー決定）。縦の動画は Instagram のリールと X に出す。TikTok と YouTube ショートは使わない（このファイルから手順を消した）。
> 道具の値段・決まりは 2026-10-11 に調べたもの。変わるので、**「確かめてから」と書いたところは使う前に公式のページを見る**。

---

## 0. 結論

- **0 円で回る。** 動画はこのリポジトリが自動で録る（お試しモードの画面＋字幕＋題＋ロゴ＋「画面は見本です。…」の注記＝縦 1080×1920 の mp4）。文は Claude Code が下書きする。予約は各 SNS の公式の予約機能でする。
- **顔も声も出さない。** 画面の録画と字幕だけで成り立つ。声を入れたいときだけ、合成の声（VOICEVOX など）を任意で足す。
- **自動で投稿はしない。** スクリプトが作るのはファイルだけ。投稿は毎回オーナーが見て、自分の手で予約する。
- 週の作業は **ネタ → 文 → 画面の録画 → 字幕 → 画像 → 確かめる → 予約投稿 → 数字を見る** の 8 段（§3 の表）。

| 作るもの | 0 円の道具 | 出てくるもの |
|---|---|---|
| 縦の動画（15〜40 秒） | `npm run mkt:record`（Playwright＋ffmpeg） | `marketing-out/videos/<日付>/<台本>/final.mp4`・`captions.srt`・`cover.jpg` |
| 録画を mp4 に仕上げ直す（`--no-finish` で録ったとき・`meta.cuts` で途中を切ったとき） | `npm run mkt:finish -- marketing-out/videos/<日付>/<台本>` | 同じフォルダの `final.mp4`・`captions.srt`・`cover.jpg` を作り直す |
| 1 週間分の動画を作って iCloud Drive の「orime SNS」へ（Mac・2026-11-29） | `npm run mkt:week`（`mkt:videos` のあと `scripts/marketing/week-media.mjs`） | `~/Library/Mobile Documents/com~apple~CloudDocs/orime SNS/<月曜>/<MM-DD>（曜）<名前>.mp4` |
| 毎日の投稿のページ（2026-11-29） | `npm run mkt:post -- company/weekly/<月曜>.md`（`scripts/marketing/post-kit.mjs`・流れは `company/sns-prep/daily-flow.md`） | `public/note-kit/post/index.html`・`img/` |
| 説明の動画に入れる本物のアプリの画面を撮る（2026-12-01） | `npm run demo` → `npm run mkt:shots`（`scripts/marketing/explainer/capture-shots.mjs`・アプリの見た目が変わったら撮り直してコミット） | `scripts/marketing/explainer/shots/*.png`（reels.mjs の `shot`・下に「画面は見本です。…」） |
| SNS の自動運転：来週の動画と X に添える 1 コマ目の画像を公開の置き場に上げる（Mac・2026-12-03・`company/sns-autopilot.md`） | `npm run mkt:media [company/weekly/<月曜>.md]`（`scripts/marketing/sns-media.mjs`・`mkt:week-auto` が自動で呼ぶ） | `company/weekly/media/<月曜>.json`（動画の名前 → 公開の URL） |
| SNS の自動運転：土曜にクラウドが置いた来週のキットから、Mac で動画を作って置き場へ（2026-12-03） | `npm run mkt:week-auto`（`scripts/marketing/week-auto.mjs`・`-- --install` で毎週 土曜 10 時 17 分に自動） | 動画・`company/weekly/media/<月曜>.json`・iCloud Drive の「orime SNS」 |
| 動画に小さな効果音を入れる（Mac・2026-12-01） | はじめの 1 回 `npm run mkt:sfx -- --setup`（Earshot を `marketing-out/earshot/` に入れる・決まった版）→ あとは `npm run mkt:videos` が自動で（`scripts/marketing/sfx.mjs`・置き場所は `sfxCues.js`） | 各動画の `sfx.wav`（声を重ねるときに一緒に混ぜる＝`final-voice.mp4`） |
| 参考にしたい動画を、Claude が読める形に分ける（Mac・2026-12-01） | `npm run mkt:ref -- <動画のファイル か URL>`（`scripts/marketing/ref-video.mjs`・最初の 3 秒と 0.5 秒ごとのコマ・場面の切り替わり・音の波形・声の書き起こし・他人の動画なのでリポジトリに入れない） | `marketing-out/reference/<名前>/`（hook.jpg・sheet-NN.jpg・wave.png・notes.txt） |
| 参考にしたいアカウントの最近の投稿を、学べる形にまとめる（Mac・2026-12-03） | `brew install gallery-dl` のあと `npm run mkt:learn -- https://www.instagram.com/<名前>/ [--count 24]`（`scripts/marketing/ref-account.mjs`・Chrome のログインを使う・ゆっくり取る・説明文の全文・カルーセルを 1 枚に並べた画像・いいねの多いリール 3 本を mkt:ref の形に・他人の投稿なのでリポジトリに入れない・学ぶのは考え方だけ） | `marketing-out/reference/<名前>/`（captions.md・sheet-NN.jpg） |
| SNS の伸ばし方を、取り先のアカウント全部から毎週自動で集めて学ぶ（Mac・2026-12-03） | はじめに `brew install gallery-dl yt-dlp` → `npm run mkt:learn-all -- --first`（1〜2 時間）→ `npm run mkt:learn-all -- --install`（毎週金曜 21:07 に自動）。取り先は `company/research/sns-learning-sources.json`（Instagram・X は gallery-dl＋Chrome のログイン／TikTok は yt-dlp／Threads はブラウザで公開のページ／note は公開の API／Web）。まとめは Mac の `claude -p`（いつもの契約の中・別の料金なし）が自分の言葉で書き、main に push。集めた投稿は Mac の中だけ（`scripts/marketing/learn-all.mjs`・`learnCore.js`） | `company/research/sns-knowhow/`（取り先ごとの .md と README.md・🆕＝新しく分かったこと） |
| 動くイラストの縦の動画（新しい読書のあり方を伝える回・画面は映さない） | `npm run mkt:explainer`（台本は `scripts/marketing/explainer/reels.mjs`・線の絵は `art.mjs`・2026-10-16 オーナーの見本「太字の箱＋1 2 3＋線の絵が描かれていく」） | `marketing-out/videos/<日付>/<台本>/final.mp4`・`cover.jpg`・`post.txt`（説明欄の下書き） |
| X・note・Threads に添える図（これまで→これから・流れ・一文・並べる・右下に必ず orime のロゴ・2026-11-15） | `npm run mkt:figures`（中身は `scripts/marketing/figures/figures.mjs`・`-- <名前>` で一部だけ・`-- --check` で言葉だけ確かめる。人や物の絵は運営の道具 `ops_image` で文字なしに作り、図の `art` に入れる） | `marketing-out/figures/<名前>.png`（X 1600×900・note 1280×670・Instagram 1080×1080） |
| 文（X・説明欄・ナレーション・note の構成） | `npm run mkt:drafts` → Claude Code | `marketing-out/drafts/<日付>/prompt.md`（＋鍵があれば `drafts.md`） |
| 縦動画を声入りまで 1 回で作る（1 週目の 7 本＝画面 4・概念 3・2026-11-22） | `npm run mkt:videos`（`-- shelf-scan` で名前で絞る・`-- --say` で鍵なしの試し・中で mkt:voice → お試しモードの録画 → 声を重ねる） | `marketing-out/videos/<日付>/<台本>/final-voice.mp4`（鍵が無ければ `final.mp4`） |
| 縦動画に声（ナレーション）を重ねる（落ち着いた男性の声・字幕と同じ文と時刻・2026-11-22） | `npm run mkt:voice -- <動画のフォルダ>`（`--engine say` で鍵なしの試し・説明欄に「ナレーションは合成音声です」） | 同じフォルダの `final-voice.mp4` |
| 公開の朝に、下書きのリンクの置き場所を場ごとのキャンペーンリンク（ct=）にする（2026-11-23） | `VITE_APP_STORE_URL=… VITE_APP_STORE_PT=… node scripts/marketing/launch-links.mjs`（承認の前は `--dry-run`） | `marketing-out/launch/`（リンクを入れた下書きの写しと `links.md`） |
| 声の鍵（OpenAI）を Mac のキーチェーンに入れる（1 回だけ・画面にもファイルにも出さない） | `npm run mkt:key` | キーチェーンの `orime-openai-tts` |
| 投稿の場ごとの点検（X・Threads・Instagram・TikTok・note・2026-11-23・`company/sns-playbooks-2026-11.md` §7） | `npm run mkt:drafts -- --check <文書.md>`（`note-*.md` は題・字数・見出し・できないこと・ct を見る） | 画面に ⚠️（言葉）と ℹ️（形） |
| 画像（共有の 1 枚・アプリの画面） | `node scripts/share-images.mjs`・`npm run ui:shots`・`npm run lp:shots` | `ui-shots/…`・`public/lp/*.webp` |
| カルーセル | Canva の無料プラン（任意） | `instagram-carousels.md` の文をのせた画像 |
| 予約 | 各 SNS の公式の予約（Instagram＝Meta Business Suite・Threads＝アプリの予約・X＝Web の投稿欄） | — |

---

## 1. 守ること（毎回・全部）

### 1-1. 言い方
- **「著者と話せる」と言わない。** 言えるのは「本の語り口で（AI が）答える」「本と会話する」まで（master-plan §0）。アプリの答えにも「（本の語り口で・AI）」「AI が本とあなたのメモから語り口をまねた答えです」と出ている。字幕・説明欄でも同じ。
- 立証できない数字・効果の言い切り（必ず・No.1・忘れない・9 割）、「先着」「通常価格」「期間限定」、「AI 要約」は使わない（brand-guardrails・master-plan §3）。
- 下書きを確かめる道具：`npm run mkt:drafts -- --check <文書.md>`（使わない言い方のある行を出す。完全ではないので、最後は目で読む）。

### 1-2. 画面は見本・本の表紙・著者・書名（景品表示法・著作権・肖像・パブリシティ）
- **画面は見本だと示す。** 動画と画像の画面はお試しモードの作った答えで、実際の AI の答えとは違う（景品表示法の優良誤認）。動画は画面の下に、最初から最後までずっと読める小さな字幕「**画面は見本です。実際の答えは、あなたのメモによって変わります。**」を焼き込む（`npm run mkt:record` が自動で入れる＝`scripts/marketing/notes.mjs` の `SAMPLE_NOTE`・LP の注記と同じ言葉）。`--plain` で録って CapCut で仕上げるときは同じ文を自分で入れる。Instagram カルーセルにも同じ注記（`instagram-carousels.md` §0）。
- **動画・画像に映す表紙は、オーナーが用意した本物の表紙か、アプリの中の表紙の絵**（2026-12-01 オーナー「Claude が作った画面の本は実際の画像が入っていないので、微妙な動画になる」で変えた・App Store のプレビュー（2026-11-29）と同じ）。表紙は `company/appstore-screenshots/covers/<書名>.jpg` に置いたものだけ（`scripts/marketing/demoCovers.mjs` が録画・画面の撮影のときにお試しモードへ渡す・無い書名は描いた絵・`MKT_DRAWN_COVERS=1` で全部を描いた絵に戻せる）。Amazon・楽天のページから画像を取ってきて使わない（Amazon アソシエイトの規約は商品画像をリンク以外で使うことを認めていない）。書影には著作権があるので、説明欄の「本の著者・出版社とは関係ありません。」は必ず書き、表紙を画面いっぱいに大写しにしない（アプリの画面の中の大きさまで）。出版社から申し出があれば、その本の表紙はすぐ外す（covers/ から消して撮り直す）。
- **書名は出してよい**（書名そのものに著作権は無い）。ただし「この本・著者がすすめている」と読める書き方をしない。**実在の書名を出す投稿には**説明欄・本文の最後に「画面はアプリの実際の動き（サンプルのデータ）です。本の著者・出版社とは関係ありません。」（`mkt:drafts` の下書きにも入る）。書名は変えない・もじらない（同一性保持権）。
- **実在の著者名は動画に映さない・宣伝の主役にしない**（パブリシティ権・誤認）。「〇〇さんが答える」と書かない。録画は**全部の台本で**、お試しモードの本の著者名を書名に置きかえる（`scripts/marketing/scenarios.mjs` の `AUTHOR_REDACT`・画面の文字・表紙の絵・写真で共有の画像の中の文字も。台本ごとの `redact` はその上に足す）。お試しモードに本を足したら `AUTHOR_REDACT` にも足す（`npx vitest run scripts/marketing` が抜けを見つける）。
- 画面のメモは自分の言葉（短い要約）にする。本の文を長く写した画面は映さない（引用の要件を満たさない転載を避ける）。

### 1-3. 実在の人の声・顔を AI で作らない
- 著者・有名人・利用者・オーナー自身の顔や声を AI で作らない・まねさせない（声のクローン機能は使わない）。ナレーションは、だれの声でもない合成の声だけ。
- 利用者の声（レビュー・感想）を作らない。載せるのは本人の明示の許しがある言葉だけ（brand-guardrails 3）。

### 1-4. 各 SNS の AI の印（ラベル）
| 場所 | 決まり（要点） | この動画で付けるか |
|---|---|---|
| Instagram・Threads（Meta） | 本物らしい動画・音声を AI で作ったり変えたりしたときは、投稿の「AI 情報」のラベルを付ける。[NPR（Meta の発表）](https://www.npr.org/2024/02/06/1229317971/meta-labeling-ai-generated-images-instagram-facebook-artificial-intelligence) | 合成の声を入れたら付ける。あわせて説明欄に「ナレーションは合成音声です」 |
| X | 誤解を招く合成・加工のメディアを禁じている（専用のラベルの欄は無い）。確かめてから | 本文に「ナレーションは合成音声です」と書く |
| note | 記事に AI の声・画像を使ったら本文に書く | 使わない前提 |

- TikTok・YouTube ショートは使わない（2026-10-11 オーナー決定）。それぞれの AI の印の手順は消した。
- 決まりは変わる（上の出典は 2024 年の発表）。**確かめてから**：Instagram・Threads のヘルプの「AI 情報」「AI で作成・編集したコンテンツ」のページ。
- 迷ったら付ける。
- アプリの中身が AI であることは、画面（「（本の語り口で・AI）」「AI の回答には誤りが含まれることがあります」）と説明欄で分かるようにする。

### 1-5. ステマ規制（景品表示法・2023-10-01 から）
- 事業者が関わった表示なのに、広告と分からないものは違反（令和 5 年内閣府告示第 19 号）。[解説（data-max）](https://data-max.co.jp/article/62920) / 原文は消費者庁のページで**確かめてから**。
- orime のアカウントの投稿は運営者の投稿だと分かるように（プロフィールに「orime の開発者（個人）」）。
- **協業・オファーコードを渡した相手**には、投稿の最初に「PR」を書いてもらう（「#提供」を足してもよい）（brand-guardrails 2・`partner-outreach.md`）。知り合いに頼んで印なしで紹介してもらうのもだめ。

### 1-6. 自動で投稿しない
- スクリプトは投稿しない（API で SNS に書き込むコードは無い）。予約も毎回オーナーが画面で確かめてからする。
- 理由：言い方・映り込みの間違いを人の目で止めるため。X の API の自動投稿は有料・制限も多い。

---

## 2. 道具と費用

### 2-1. 0 円の構成（これだけで回る）
| 段 | 道具 | 費用 | 日本語 |
|---|---|---|---|
| 動画を録る・字幕・題・ロゴ | このリポジトリ `npm run mkt:record`（Playwright・`ffmpeg-static`） | 0 円 | ○ |
| 文の下書き | Claude Code（このリポジトリで `claude`）・`.claude/agents/note-*`・`npm run mkt:drafts` | 0 円（いまの Claude の契約の中） | ○ |
| 画像 | `scripts/share-images.mjs`（写真で共有の画像）・`npm run ui:shots`・`npm run lp:shots` | 0 円 | ○ |
| 予約 | Instagram＝Meta Business Suite・Threads＝アプリの予約・X＝x.com の投稿欄の予約・note＝記事の予約投稿 | 0 円 | ○ |
| 数字 | 各 SNS の分析（インサイト・アナリティクス）・App Store Connect の `ct=`・LP の `lp_events` | 0 円 | ○ |

予約の細かい条件（確かめてから）：
- X：Web の投稿欄のカレンダーの印から予約できる（無料）。スマホのアプリの予約は対応が分かれている。[解説](https://roboin.io/article/2026/02/01/schedule-posts-from-x-mobile-app)
- Instagram：Meta Business Suite の「投稿を作成 → 日時を指定」（リールも）。
- Threads：アプリの投稿の「…」から予約できる（確かめてから。できなければその時刻に手で出す）。
- note：記事の「公開設定 → 予約投稿」。
- TikTok・YouTube は使わない（予約の手順は消した）。

### 2-2. 任意（入れなくても回る）
| 道具 | 何に | 費用（確かめてから） | 注意 |
|---|---|---|---|
| CapCut（無料版） | 字幕の見た目を変える・BGM・つなぐ | 0 円（有料版あり） | 動画は字幕を焼き込み済みなので要らない。素の画面で録って（`--plain`）CapCut で字幕を付けるときだけ。商用での素材・曲の扱いは規約を**確かめてから**。BGM は各 SNS の中の曲を使う |
| VOICEVOX | 合成の声のナレーション | 0 円 | **声ごとに規約が違う**。多くは「VOICEVOX:キャラ名」のクレジットを説明欄に書けば商用可。会社が関わる利用に事前の確認が要る声もある。[エンジンの説明](https://hub.docker.com/r/voicevox/voicevox_engine) で確かめてから。入れたら §1-4 の AI の印 |
| Canva（無料プラン） | カルーセル・note の見出しの画像 | 0 円（Pro は有料） | AI の画像生成で人の顔・本の表紙を作らない |
| Buffer（無料プラン） | 複数の SNS をまとめて予約 | 0 円で 3 つの場所・1 か所 10 件まで（[解説](https://napoleoncat.com/blog/buffer-pricing/)） | 公式の予約で足りる。入れるなら X・Instagram・Threads の 3 つ |
| Claude API の鍵（`ANTHROPIC_API_KEY`） | `npm run mkt:drafts` が直接下書きを作る | 安いモデルで 1 回およそ 1〜2 円の見込み。鍵を作るには前払いのクレジットが要る（確かめてから） | 無くても prompt.md を Claude Code に貼れば同じ。鍵はリポジトリに書かない（`.env.local` は git 管理外） |

**有料の広告は使わない**（master-plan §5・§8）。有料の声・音楽のサービスは、**オーナーが決めたときだけ**（2026-12-03 オーナー「お金かけてる動画と見られるように・音声もレベル高く」で ElevenLabs を任意で使えるようにした＝下の「リッチな見た目と音」）。入れなければ今までどおり 0 円で回る。

---

## 3. 毎週の流れ（60〜90 分・1 週間分）

| # | 段 | 何をする | 時間 | 出てくるもの |
|---|---|---|---|---|
| 1 | ネタ | `calendar.md` のその週の行を見る → `npm run mkt:drafts` | 5 分 | `prompt.md`（＋`drafts.md`） |
| 2 | 文 | Claude Code に「`marketing-out/drafts/<日付>/prompt.md` のとおりに下書きして」。note は `note-henshucho` → `note-kosei` → `note-shippitsu`。直す | 20 分 | X 5 本・説明欄・ナレーション・note の構成 |
| 3 | 画面の録画 | 別の端末で `npm run demo` → `npm run mkt:record`（全部で 5〜8 分、待つだけ） | 10 分 | `final.mp4` × 台本の数 |
| 4 | 字幕 | `cover.jpg` と mp4 を見て、字幕が画面と合っているか。合わなければ `scenarios.mjs` の `say` を直して録り直す | 5 分 | — |
| 5 | 画像 | 共有の画像（`node scripts/share-images.mjs`）・カルーセル（Canva） | 10 分 | 画像 2〜4 枚 |
| 6 | 確かめる | 下の「投稿前の確かめ」。`npm run mkt:drafts -- --check 直した文.md` | 10 分 | — |
| 7 | 予約投稿 | §2-1 の公式の予約で 1 週間分。動画は同じ 1 本を Instagram リールと X へ | 15 分 | 予約済み |
| 8 | 数字を見る | 先週の投稿の「最後まで見た率」「保存」「プロフィールのクリック」と App Store Connect の `ct=` を `marketing-strategy-2026-11.md` §7 の表に書く。伸びた型だけ増やす | 10 分 | 週の表 |

**投稿前の確かめ**（全部・`sns-playbook.md` §7 と同じ）
1. 「著者と話せる」「〇〇さんが答える」「必ず」などの言い方を使わない（§1-1・`npm run mkt:drafts -- --check`）。
2. **画面の下に「画面は見本です。実際の答えは、あなたのメモによって変わります。」が最後まで出ている**（動画・カルーセル。X・Threads の画面の画像 1 枚は本文に「画面は見本です。」）（§1-2）。
3. **実在の書名を出す投稿に「本の著者・出版社とは関係ありません」**がある（§1-2）。
4. 出版社の表紙の画像（Amazon・楽天を含む）・著者の写真・実在の著者名が映っていない。書名をもじっていない（§1-2）。
5. 本の文を長く写していない。画面・投稿のメモは自分の言葉だけ（§1-2）。
6. 「（お試しモードの応答です…）」・`localhost`・ブラウザの枠が映っていない（録画のスクリプトが自動で隠す。目でも見る）。字幕が画面の文と合っている（お試しの答えは決まった文）。
7. 料金・無料の書き方が「無料プラン（ずっと無料）」「7 日間無料」だけ。動画には料金を入れない。
8. 合成の声を入れたら AI と分かるようにした（「ナレーションは合成音声です」・Instagram・Threads の AI 情報のラベル・§1-4）。VOICEVOX はクレジットを書いた。
9. 協業の投稿は「PR」が最初にある（§1-5）。
10. リンクは `ct=`（どこから来たか）付き（`sns-playbook.md` §4）。

---

## 4. 動画の自動録画（scripts/marketing/）

### 4-1. 使い方
```bash
npm run demo                      # 1 つめの端末（http://localhost:5173・データはサンプル）
npm run mkt:record                # 2 つめの端末：台本を全部録る
npm run mkt:record -- consult-book focus-mode   # 名前で絞る
npm run mkt:record -- --theme dark              # 暗い画面で
npm run mkt:record -- --plain                   # 字幕と題を焼き込まない（CapCut で付けるとき）
npm run mkt:record -- --file my-scenarios.json  # JSON の台本を足す
```
- ポートを変えるとき：`MKT_BASE_URL=http://localhost:5471 npm run mkt:record`。ブラウザは `PW_EXE` → `/opt/pw-browsers/chromium` → インストール済みの Chrome（`ui-shots.mjs` と同じ）。
- 出力：`marketing-out/videos/<日付>/<台本>/` に `final.mp4`（H.264・30fps・1080×1920・無音の音声トラックつき＝Instagram・X で読める）・`captions.srt`（mp4 の時間に合わせた字幕）・`cover.jpg`（表紙用・題が出ている 1 秒目）・`raw.webm`・`meta.json`。
- ffmpeg は `FFMPEG` → npm の `ffmpeg-static`（入れてある）→ PATH の順に探す。無いときは `captions.srt` だけ書き、CapCut での手順を表示する（`raw.webm` を読み込む → 「テキスト → 字幕を読み込む」で srt → 頭の読み込み中を切る → 1080p・30fps で書き出し）。

### 4-2. いまの台本（`scripts/marketing/scenarios.mjs`）
| 名前 | 柱 | 題（最初の 2 秒） | 中身 |
|---|---|---|---|
| `consult-book` | 本と会話 | 読んだ本と、会話しよう。 | 本の詳細 →「この本に相談する」→ 本の語り口の答え（「本の語り口で・AI」）→ 聞き返し → 行動 →「根拠を見る」で本とページ |
| `consult-answer` | 本と会話 | その答え、前に読んだ本に書いてありました。 | すべての本に相談 → 聞き返し → 答えと行動 → 根拠 →「行動に追加」 |
| `memo-to-consult` | 本と会話 | 読みながら残した一行が、あとで相談の根拠になる | メモを書く → 相談 → そのメモが根拠に並ぶ |
| `focus-mode` | 習慣 | 時間を決めて、集中して読む | 「読む」→ 30 分 →「はじめる」→ 読みながらメモ →（時計を 30 分進める）→「おわる」→「今日 N 分 読みました」 |
| `record-fields` | 客観視 | 自分の読書を、客観的に見る | 記録の「読書の時間」→「分野」→ まだ本がない分野 → AI 選書 |
| `advisor-pick` | 客観視 | 次に読む本を、悩みから選ぶ | AI 選書（プラン）→ 会話で聞き取り（2 問）→「こう受け取りました」→「合っている」→ おすすめの本と読む順番 →「読みたいに追加」（`short-video-scripts.md` V13 の前半・後半の読書計画シートは手で録る。「最近の相談を踏まえる」は公開されるまで字幕で触れない） |
| `share-magazine` | 発信 | 心に残った一文を、雑誌の 1 ページに | 写真で共有 → 雑誌 → ストーリーの形 |

### 4-3. 台本を足す
- `scenarios.mjs` の配列に 1 本足すか、同じ形の JSON を `--file` で読む。書き方はファイルの頭（`say`・`tap`・`type`・`waitFor`・`scrollTo`・`fastForward`・`goto`・`redact` など）。
- セレクタはアプリの中のボタンの名前（`aria-label`）か文字で書く（`scripts/ui-shots.mjs` と同じ）。お試しモードの URL（`?demo=…`・`&focus=…`・`&today=…`）で場面を作れる（CLAUDE.md の「お試しモード」）。
- 字幕は 1 つ 20 字くらいまで・2 行まで。1 本 15〜40 秒。言葉は用語の正典。
- 足したら 1 回録って、`cover.jpg` と mp4 を見る。`npx vitest run scripts/marketing` が台本の形と言い方を確かめる。

### 4-4. 仕組み（直すとき）
- 1080×1920 の「舞台」のページの中に、iPhone の幅（390×693）のアプリを置いて 2.1 倍にする（文字がくっきり・見た目は本物と同じ）。上の帯に字幕、最初の 2 秒は題、下に orime のロゴ。色と書体は `src/styles/tokens.css`。
- 録画の間だけ、アプリの中の「（お試しモードの応答です…）」を隠し、著者名（`AUTHOR_REDACT`・全部の台本）と台本の `redact` の文字を置きかえる（アプリのコードは変えない）。置きかえは画面の文字・表紙の絵（SVG）・写真で共有の画像（canvas の文字）の全部に効く。
- 画面の下にはいつも小さく「画面は見本です。実際の答えは、あなたのメモによって変わります。」（`notes.mjs` の `SAMPLE_NOTE`・`--plain` のときは入らない）。
- 時間の経過は `fastForward`（アプリの時計を進める）で作る。集中モードの 30 分は一瞬で終わる。`goto`（別のお試しの場面に切り替え）は裏で読み込んでから差し替えるので白い画面は映らないが、読み込みの間は前の画面のまま待つ。
- 重い場面があると、録画の時間が台本の時計より少し（1 秒くらい）ずれる。字幕は画面に焼き込んであるので動画はずれない。`captions.srt` を CapCut で使うときは、目で合わせる。

---

## 5. 文の自動下書き（`npm run mkt:drafts`）

- 材料：その週の「新しくなったこと」（`src/lib/releaseNotes.js`）・master-plan・brand-guardrails・`sns-playbook.md`・`x-posts.md`・`short-video-scripts.md`・台本の題と字幕。
- 出すもの：X 5 本・Threads 2 本・動画ごとの説明欄（Instagram リール・X）・AI のナレーション（任意）・note 1 本の構成・投稿前に確かめること。
- **鍵が無いとき（0 円）**：`marketing-out/drafts/<日付>/prompt.md` だけ。Claude Code で「このファイルのとおりに下書きして、`company/launch-2026-11/` の言い方に合わせて」と頼む。
- **鍵があるとき**：`ANTHROPIC_API_KEY=… npm run mkt:drafts` で `drafts.md` もできる（安いモデル・`MKT_MODEL` で変えられる）。最後に言い方の確かめ（§1-1）の結果を出す。
- `--days 14`（2 週間分の「新しくなったこと」）・`--dry`（API を呼ばない）・`--check 文書.md`（言い方だけ確かめる）。
- note は `.claude/agents/note-*`（企画 → 構成 → 執筆 → 販売設計）。下書きの置き場は `company/note/`。

---

## 6. 画像
- **写真で共有の 1 枚**：`npm run demo` → `node scripts/share-images.mjs`（重ね方 × 形 × 地。雑誌は `node scripts/share-images.mjs ui-shots/share-magazine/images magazine-`）。ロゴはいつも入る。月末は「#◯月読了本」、12 月は「今年の読書」。
- **アプリの画面**：`npm run ui:shots -- <ラベル> <画面名…>`（明暗）・LP の写真は `npm run lp:shots`。
- **カルーセル**：`instagram-carousels.md` の文を Canva の無料のテンプレートに。画面の画像は上の 2 つから。
- **AI の画像生成は使わなくてよい。** 使うなら、模様・色の背景だけ。人の顔・手・本の表紙・実在の場所は作らない。本物らしい画像を作ったら §1-4 の AI の印。

---

## 7. 最初の 1 回の始め方（30 分）
1. `npm install`（`ffmpeg-static` と `@anthropic-ai/sdk` が入る）。
2. 1 つめの端末で `npm run demo`。
3. 2 つめの端末で `npm run mkt:record -- consult-book`（2 分くらい）→ `marketing-out/videos/<今日>/consult-book/final.mp4` を開いて見る。
4. 良ければ `npm run mkt:record`（全部）。
5. `npm run mkt:drafts` → できた `prompt.md` を Claude Code に渡して下書き → 直す。
6. §3 の「投稿前の確かめ」を通して、Instagram リールと X に `consult-book` を 1 本予約。説明欄に「画面はアプリの実際の動き（サンプルのデータ）です。本の著者・出版社とは関係ありません。」。画面の下の「画面は見本です。…」が最後まで出ているか見る。
7. 1 週間後に §3 の 8 段目（数字）。

---

## 8. 出典（2026-10-11 に調べた・変わるので使う前に確かめる）
- Meta：[Meta will start labeling AI-generated images on Instagram and Facebook（NPR）](https://www.npr.org/2024/02/06/1229317971/meta-labeling-ai-generated-images-instagram-facebook-artificial-intelligence)
- ステマ規制：[ステマ規制を告示 10月1日から取り締まりの対象に（data-max）](https://data-max.co.jp/article/62920)・消費者庁「令和 5 年内閣府告示第 19 号」
- VOICEVOX：[voicevox_engine（Docker Hub）](https://hub.docker.com/r/voicevox/voicevox_engine)・各キャラクターの利用規約（VOICEVOX 公式サイト）
- Buffer：[Buffer Pricing（NapoleonCat）](https://napoleoncat.com/blog/buffer-pricing/)
- X の予約：[roboin.io](https://roboin.io/article/2026/02/01/schedule-posts-from-x-mobile-app)

## 動画の質の決まり（2026-12-01）

オーナー「参考の動画のように質を上げたい」。公開されている 4 つのリポジトリの考え方を、orime の落ち着いた見せ方に合わせて取り入れました（lemo-opuscar・mg-styles-15・ClaudeAnimationBase は MIT のコード。lemo の文書（CC BY-NC）と awesome-opus5-5-videos の指示文は写さず、考え方だけ）。

- **1 コマ目から字が出ている**：頭の白い間と、溶けて出る始まりをやめました（説明の動画は、最初の場面を 0.5 秒先から始める）。
- **場面の変わり目で溶かさない**：上へ送りながら上から消し、次の場面の字はもう出かかっている（白い画面は 0.1 秒まで）。
- **緩急は 3 つだけ**：箱は「スナップ」cubic-bezier(.7,0,.2,1)、字は「すっと止まる」、線は「角でゆるむ」cubic-bezier(.65,0,.35,1)。字は枠の中から下→上に出る（透けさせない）。
- **止まった画面をつくらない**：場面のあいだ、ごくわずか（1.5%）に寄る。
- **読める長さ**：字ごとに「出きってから 字数 ÷ 7 字/秒 ＋ 1 秒（最低 1.5 秒）」止まるよう、場面の長さを自動で延ばす（`scripts/marketing/explainer/reading.mjs`）。
- **音の大きさ**：声入りの仕上げは、測ってから −14 LUFS・最大 −1.5 dBTP にそろえる（`voice.mjs` の `masterFilter`）。
- **声を 1 本 1 回で読む**（2026-12-01 オーナー「音声のスピードや声のトーンが途中で変わる・統一させたい・AI 感を消したい」）：前は文ごとに別々に読み上げを頼んでいたので、文ごとに声の高さ・速さが変わっていた。いまは 1 本の動画の文をまとめて 1 回で読ませ、文の間の無音で切り分ける（`scripts/marketing/voiceTake.js`・切れ目は文の長さの見込みに近い長い無音・切り分けられなければ 1 回読み直し、だめなら文ごとに作って知らせる）。速さ（1.25 倍）も 1 本にまとめてかける。声は wav で受け取る（mp3 をかけ直さない）。話し方の指示は「隣の友だちに話すように・ナレーターのように読まない・語尾を上げない／伸ばさない・最初から最後まで同じ高さと速さ」（`voiceCache.mjs` の `DEFAULT_STYLE`）。仕上げで低い所を少し足し、サ行を抑え、ごく小さな部屋の空気の音を敷く（`VOICE_COLOR`・`roomTone`）。声の種類は `npm run mkt:voice -- --audition` で同じ文を 8 つの声で読ませて聞き比べる（`marketing-out/voice-audition/`・選んだら `MKT_VOICE=<名前>`）。
- **画の質**：コマは JPEG 97・x264 は crf 17・preset slow。
- **線が増えていく型**（2026-12-01 オーナー「@plainwalk_app のお昼の動画いいな」・`concept-line`・台本の `style: 'line'`）：見る人の習慣への問いから入り、小さな日付（「月曜 22:14」→「3 週間後」→「半年後」）で日を進め、残した一行の点と線が増えていき、引くと網になる → 本物の画面を iPhone の枠で（知識の地図・相談の答え）→ 一言。白と黒だけ・字は真ん中に 1 文・場面は切るだけ（溶かさない・寄らない）。部品は `eyebrow`・`center`・`note`・`net`・`phone`（render-explainer.mjs）。画面は `npm run mkt:shots` で撮る。
- **本物の画面を 1 場面**（2026-12-01 金魚の読み手「答えてくれる場面に実際の画面が無い＝本当にできるのか分からない」）：concept-consult・concept-memo に相談の答えの切り抜き（`shot`）。下に「画面は見本です。答えは、あなたのメモで変わります。」
- **小さな効果音**（Earshot・github.com/Leonxlnx/earshot・MIT・作った音は商用もクレジットなしで使える・録音から作った音は CC0）：文字が主役の動画向けの「calm」の音だけ。箱が開く所に竹の小さなしゅっ、線の絵を描き終えた所・画面の切り抜きが出た所に指先で触れたような音、最後のカードに鐘を 1 回。アプリの画面を撮った動画は、押した所にやわらかいボタンの音（`record-demo.mjs` が押した時刻を残し、`finish-video.mjs` が `sfx.json` に）。字が出る・場面の変わり目には付けない。声より 10 dB ほど下（`sfxCues.js` の `placeCues`）。曲は今までどおり Instagram・TikTok のアプリで足す（声 100%・曲 10〜15%）。
- **Openverse**（音の検索）は使わない：ライセンスが音ごとに違い（表示が要る・商用不可が混ざる）、宣伝の動画では確かめる手間に見合わない。
- 直す前と後は `npm run mkt:ref` で並べて見比べる（最初の 3 秒・0.5 秒ごと）。

## リッチな見た目と音（2026-12-03 オーナー「お金かけてる動画と見られるようにリッチに・音声もレベル高く」）

**見た目**（`render-explainer.mjs`・線の型の動画は全部・追加の手間なし）
- 紙のような地（中央が明るく四隅が少し沈む）と、1 コマごとに動くフィルムの細かい粒。
- カメラがゆっくり寄る（場面のあいだに 2%）・場面の入りは 0.3 秒で「ぼけ → ピント」（最初の場面は 1 コマ目から字が見える）。
- 字は下から出るときに少しぼけからピントが合う・判子の字と箱にやわらかい影・オリの足元に影。
- 会話：吹き出しはばねのように弾んで収まる・本が考えている間は 3 つの点が跳ねる・話している本の表紙が持ち上がって栗色の縁が光る。
- 終わりのカード：ロゴがぼけから浮かび、光が 1 回通る・文は少し遅れて出る。
- 配置の点検は、寄る前・ピントが合った配置で測る（`window.__layoutCheck`）。

**場面の写真**（2026-12-03 オーナー「画像生成は私がやる・費用はかけたくない」）
- オーナーが ChatGPT（無料の範囲）で作った画像を `marketing-out/scenes/<名前>.png` に置くと、その場面に敷かれてゆっくり寄る（`explainer/photos.mjs`・部品 `photo`）。置き方は 3 つ：冒頭の下半分（上の字の下から紙に溶ける）・会話の背景（紙の色を 7 割重ねて少しぼかす）・上半分。置いていない写真の場面は今までの絵（オリ）のまま書き出す。
- 指示文は `npm run mkt:photos`（まだ無い写真と、ChatGPT に貼る文を `marketing-out/scenes/PROMPTS.md` に）・同じ中身を `company/brand/scene-photo-prompts.md` に。決まりの文（顔を映さない・実在の人に似せない・文字/ロゴ/本の表紙の絵を入れない・上 3 分の 1 は余白）は全部の指示文に付く。
- **オーナーは画像をチャットに貼るだけでよい**（2026-12-03 オーナー「名前つけるの面倒」）：Claude が場面に合わせて名前を付け、`scripts/marketing/explainer/scenes/<名前>.jpg`（リポジトリに入れる・JPEG で 100 KB ほどに）に置く。Mac の `marketing-out/scenes/` に置いた画像のほうが先に使われる。
- 置き方は 4 つ：bottom（字の下から・写真の下のほうを見せる）・back（紙の色を重ねて薄く）・top（上から）・**dark**（夜の場面は暗いまま全面に出し、その場面の字を白に＝`phone-night`）。
- 写真を入れた投稿は「AI 情報」のラベル（§1-4）。

**本物のアプリの動き**（無料）：止めた切り抜きの代わりに、お試しモードの操作を数秒の動画で（`explainer/capture-clips.mjs`・`npm run demo` を起こして `node scripts/marketing/explainer/capture-clips.mjs`）。Chrome の画面配信でコマを集めるので高精細のまま（Playwright の録画は高精細で撮れない）。押した所と時刻を残し、動画では指で触れた丸い波紋を出す。撮った動画は `scripts/marketing/explainer/clips/<名前>.mp4`（リポジトリに入れる＝Mac で書き出すときにお試しモードを起こさなくてよい）。台本では `{ type: 'clip', name, y, w, at, rate? }`（iPhone の枠）。いま：`add-action`（「行動に追加」→ 知らせ → 振り返りの「行動」・行動）・`recall-flip`（思い出しカードをめくる・カードの所だけを大きく＝`frame: 'card'`・振り返り）・`advisor-rec`（「合っている」→ 確かめる間 → 本のカード・AI 選書）・`goal-road`（道のりをゆっくり下へ・目標）・`focus-start`（15 分 →「はじめる」）・`focus-done`（「おわる」を長押し → 今日読んだ時間・読む）・`consult-stream`（答えが流れて出る・使う場面はこれから）。線の型の動画の止めた切り抜きは、2026-12-03 にすべて動きに替えた。

**冒頭の掴みを 2 つで試す**（無料）：`moshimo-15min`（「もしも」の問いから）と `moshimo-15min-b`（1 コマ目から分が数え上がる）。中身は同じ。数日あけて出し、Instagram の分析で「3 秒後も見ていた割合」を比べて、勝った方を次の型にする。

**音**
- **効果音を会話にも**（`sfxCues.js`）：自分の吹き出し＝やわらかいボタンの音・本の吹き出し＝指先で触れた音・判子の字が収まった瞬間・数が数え上がりはじめに 1 つずつ。
- **音楽（BGM）**（`npm run mkt:music`・`mkt:videos` が自動で）：曲は ① `marketing-out/music/<動画の名前>.mp3` ② `marketing-out/music/<warm|playful|cinematic>/` に置いた曲（動画の名前で決まった 1 曲）③ ElevenLabs の鍵があれば気分ごとに 1 曲作って作り置き ④ どれも無ければ **orime のための曲をその場で作曲**（`bgm-synth.mjs`・外の素材なし・権利の心配なし・warm＝84 BPM のエレピとブラシ／playful＝100 BPM のはじく弦とマリンバと手拍子／cinematic＝72 BPM の弦とピアノと後半の低い鼓動・`npm run mkt:bgm` で `marketing-out/music/builtin/` に書き出して聞ける）。2026-12-03 オーナー「bgm も入れて欲しい」から、**どの動画にも音楽が入る**。音楽は声の居場所を空けるように、いちばん低い所を切り、声の芯（2〜4 kHz）を少し下げてから敷く。頭 0.8 秒で上がり、最後 1.6 秒で下がり、終わりのカードで少し大きくなる。**声が出ている間は自動で下がる**（ダッキング＝声を鍵にした sidechaincompress）。仕上げは今までどおり −14 LUFS。
  - 気分：あるある・クイズ・AI 選書＝playful（軽い）・もしも・目標＝cinematic（映画のように）・ほか＝warm（温かいピアノ）（`music.mjs` の `MOODS`）。
  - 置いてよい曲：SNS で使える契約の曲（Artlist・Epidemic Sound など・有料）か、利用条件を守った曲（DOVA-SYNDROME など・条件は曲ごとに**確かめてから**）。リポジトリには入れない（`marketing-out/` は git 管理外）。
  - 動画に音楽を入れたら、Instagram のアプリの中で曲を重ねない（二重になる）。アプリの中の流行りの曲を使いたい回は、音楽なし（`marketing-out/music/` を空に）で作って、アプリで足す。
- **声の色**：上のほうの「空気」を少し足してこもりを消した（`VOICE_AIR`）。
- **ElevenLabs の声**（任意・有料・日本語の自然さと声の質がいちばん高い）：
  1. https://elevenlabs.io でアカウントを作り、Creator 以上のプラン（商用で使える・192 kbps・料金は公式のページで**確かめてから**）。
  2. 声は **Voice Design（言葉で作る、だれの声でもない合成の声）** で作る：「30 代の落ち着いた日本人男性・低めで温かい・ゆっくり話す・ナレーター風ではない」。実在の人の声をまねた声・声のクローンは使わない（§1-3）。作った声を保存し、「Copy voice ID」。
  3. Mac で `npm run mkt:key -- --elevenlabs` → 鍵と声の ID を 1 回ずつ貼る（試して通ったときだけキーチェーン「orime-elevenlabs」「orime-elevenlabs-voice」に保存）。
  4. 次から `npm run mkt:videos` の声は ElevenLabs（型は `eleven_multilingual_v2`・速さ 1.1 倍・`--openai` で OpenAI に戻す）。音楽も、`marketing-out/music/` に曲が無い気分は ElevenLabs が作る。
  - 入れたら §1-4 の AI の印（合成の声）は今までどおり。

## 外の道具の使い方（2026-12-01・オーナーが見つけたリールから）

| 道具 | 使い方 | 決めたこと |
|---|---|---|
| Elephant-Goldfish Model（Google・Apache-2.0） | 考え方だけ取り入れた＝「前の会話を知らない読み手」に見せる。サブエージェント `sns-goldfish` が 1 日分の投稿と動画のコマだけを読み、何のアプリか・次に何をするかを言い直す（`/mkt-week` の決まりに入れた） | プラグインは入れない（設計書の点検用で、SNS には重い） |
| Unslop（0design・コード MIT／規則の文 CC BY 4.0） | 見た目を作ったあと、変えたファイルにだけ detector を当てる（`/frontend-design` の手順 6）。説明の動画の画面は赤 0 件（2026-12-01） | 規則の文はリポジトリに写さない。赤だけ見る |
| Agent Reach（MIT） | Mac の Claude Code で、Web・YouTube の字幕・RSS・GitHub を読ませる（競合や流行りの下調べ）。クラウドの作業環境からは Instagram・X が読めないため | X・Instagram・TikTok のログインの cookie は渡さない（アカウントが止められるおそれ・各サービスの規約）。入れるのはオーナーが決めてから |
| Claude Code Setup（Anthropic 公式プラグイン） | このリポジトリに合う自動化の提案を出させた（読むだけ・結果はオーナーへ） | 提案のうち入れるものはオーナーと決める |
| Earshot（MIT）／ Openverse | 上の「動画の質の決まり」 | Earshot だけ使う |

