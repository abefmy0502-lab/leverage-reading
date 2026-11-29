# note に貼る作業を Claude in Chrome に任せる指示文（2026-11-29）

**前提**
- 画像を入れるときだけ、Mac で `git pull` 済みの `company/note/manual/images/` を使う。
- Chrome で note.com にログイン済み。
- 貼る元のページは orime のサイトにも置いた（https://orime.vercel.app/note-kit/NN.html・検索には出さない）。Claude in Chrome は file:// を開けないので、こちらを使う。

**Claude in Chrome にできないこと**
- 画像の取り込み（ファイルを選ぶ画面）。見出し画像と本文の画像は、オーナーが Finder の `company/note/manual/images/` からドラッグする。
- 「公開」はオーナーが押す（画像を入れてから）。

---

（ここから下を Claude in Chrome に貼る。NN は 00 から）

note の記事を 1 本、下書きとして作ってください。「公開」は押さず、「下書き保存」までにしてください。

1. 新しいタブで https://orime.vercel.app/note-kit/00.html を開く。
2. 自分の note のプロフィールの URL（https://note.com/◯◯◯）を確かめる。本文の中の https://note.com/orime_app と違えば、貼ったあとに本文の中のそれを自分の URL に直す。
3. 別のタブで https://note.com/notes/new を開き、テキストの記事を作る。
4. 00.html の「題」の文をそのまま note の題に入れる。
5. 00.html の「本文」の枠の中を全部選んでコピーし、note の本文に貼る（見出し・箇条書き・太字・リンクがそのまま入っているか確かめる）。
6. 黄色の「📷 ここに画像：◯◯.png」の行は消さずに残す。
7. 「下書き保存」を押す。
8. 次のことを私に一覧で知らせる。
   - 下書きの URL
   - 黄色の行の数と、それぞれのファイル名
   - 見出し画像のファイル名（00-header.png）
   - 公開の設定で入れるハッシュタグ（00.html の「ハッシュタグ」の行）

終わったら、01.html でも同じことをしてください。02 以降は、私が言ったときだけ。

（ここまで）

---

**オーナーがやること（1 本 約 3 分）**
1. 下書きを開き、黄色の行を消して、その場所に同じ名前の画像をドラッグする。
2. 見出し画像を入れる。
3. 「公開に進む」でハッシュタグを入れて公開する。

公開したら、記事の URL を Claude Code に伝える → `public/note-links.json` に入れる（アプリのヘルプ・設定・LP・/llms.txt・サイトの説明書に出る）。
