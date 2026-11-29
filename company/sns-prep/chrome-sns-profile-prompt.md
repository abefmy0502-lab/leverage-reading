# SNS のプロフィールを今の形に直す（Claude in Chrome に任せる指示文・2026-11-29）

正は `company/sns-prep/profiles.md`。画像は `company/note/profile/` から写した `public/note-kit/profile/`。

**前提（Mac のターミナル）**

```
lsof -ti:8000 | xargs kill 2>/dev/null; cd ~/Documents/leverage-reading && git pull && cd public && python3 -m http.server 8000
```

- Vercel の公開が今日の上限に達しているので、画像は Mac の中から渡す（`http://localhost:8000/note-kit/profile/…`）。
- Chrome で X・Instagram・Threads・TikTok にログイン済み。

---

（ここから下を Claude in Chrome に貼る）

orime の SNS のプロフィールを直してください。**投稿はしないでください**（プロフィールの保存だけ）。ユーザー名は変えないでください。

使う画像（タブで開いて、note のときと同じやり方で取り込む）:
- アイコン: http://localhost:8000/note-kit/profile/icon.png（1024×1024）
- X のヘッダー: http://localhost:8000/note-kit/profile/xheader.png（1500×500）

### 1. X（https://x.com/settings/profile か、プロフィールの「プロフィールを編集」）
- 名前: `orime｜読んだ本と、会話できる`
- 自己紹介（改行もそのまま）:
```
読んだ本と、会話できる。
今日の一行が、いつかのあなたの答えになる。
読書メモが、自分だけの相談相手に育つアプリ「orime」（iPhone・無料プランあり）
```
- ウェブサイト: `https://apps.apple.com/jp/app/id6821277760?ct=x_profile`
- アイコン: icon.png（切り抜きは真ん中のまま）
- ヘッダー: xheader.png（切り抜きは全体が入るように）
- 固定ポストに「11/17 公開」「近日公開」のような古い文があれば、固定を外す（消さない）。

### 2. Instagram（https://www.instagram.com/accounts/edit/）
- 名前: `orime｜読んだ本と、会話できる`
- 自己紹介:
```
読んだ本と、会話できる。
今日の一行が、いつかのあなたの答えになる。
読書メモが、相談相手に育つアプリ（iPhone・無料プランあり）
一行メモ・相談・本棚の使い方を紹介しています。
```
- リンク（1 つだけ）: `https://apps.apple.com/jp/app/id6821277760?ct=ig_profile`（前のリンクがあれば、これに置き換える）
- プロフィール写真: icon.png

### 3. Threads（https://www.threads.net/ の自分のプロフィール →「プロフィールを編集」）
- 自己紹介:
```
読んだ本と、会話できる。
今日の一行が、いつかのあなたの答えになる。読書メモアプリ orime。
読んだ本に、1 つだけ相談できるなら何を聞く？ そんな話をしています。
```
- リンク: `https://apps.apple.com/jp/app/id6821277760?ct=th_profile`
- 写真が Instagram と別になっていて古いままなら icon.png に。

### 4. TikTok（https://www.tiktok.com/ の自分のプロフィール →「プロフィールを編集」）
- 名前: `orime｜読んだ本と、会話できる`（30 字に入らなければ `orime`）
- 自己紹介:
```
読んだ本と、会話できる。
今日の一行が、いつかのあなたの答えになる。
App Store で「orime」と検索
```
- ウェブサイトの欄があれば: `https://apps.apple.com/jp/app/id6821277760?ct=tt_profile`（欄が無ければ飛ばす）
- プロフィール写真: icon.png

### 終わったら知らせること（一覧で）
- 場ごとに: 直した欄・直せなかった欄とその理由（文字数の上限・欄が無い・確認のコードを求められた など）
- 画像が丸や横長に切られて、文字や印が欠けていないか（欠けていたらその場で直さずに知らせる）

（ここまで）

---

**オーナーがやること**
- Chrome Claude の知らせを読み、X のヘッダーとアイコンが欠けずに出ているかをスマホの X で 1 回見る。
- 確認のコード（メール・SMS）を求められたら入れる。
