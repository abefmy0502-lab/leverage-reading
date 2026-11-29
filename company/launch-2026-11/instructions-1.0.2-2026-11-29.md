# 1.0.2 の申請：貼る指示文 4 つ（2026-11-29）

> 順番：① Supabase（Chrome の Claude）→ ② ビルド 12（Mac の Claude Code）→ ③ App Store Connect（Chrome の Claude）→ 承認後 ④ リリース（Chrome の Claude）。
> 元の文書：`submit-1.0.2-2026-11-28.md`・`mac-build-1.0.2-2026-11-28.md`・`chrome-submit-1.0.2-2026-11-28.md`。

## ① Supabase（Chrome の Claude）

先に Mac のターミナルで、流す SQL をクリップボードに入れておく（Chrome の Claude はリポジトリを読めないため）：

```
cd ~/Documents/leverage-reading && git pull && pbcopy < supabase_all_in_order.sql
```

````
あなたは orime（読書メモのアプリ）の申請の前の準備を手伝います。Supabase の SQL Editor で、データベースの決まりを流し直し、確かめます。

守ること：
- パスワード・確認コードは入力も表示もしないでください。ログインを求められたら止めて私に頼んでください。
- 書いてある SQL 以外は流さないでください。表や行を消す操作はしないでください。
- エラーが出たら続けず、エラーの文をそのまま報告してください。

作業 1：SQL を流し直す
1. supabase.com のダッシュボードで orime のプロジェクトを開き、左の「SQL Editor」→ 新しいクエリを開きます。
2. 入力欄を押して、クリップボードの中身を貼り付けます（⌘V）。私が先に入れてあります（約 37 万字・先頭は「--」で始まるコメント）。貼り付けられていなければ、止めて私に伝えてください。
3. 「Run」を押します。時間がかかることがあります。終わったら「Success」か、エラーの文かを控えます。
   - 「destructive operation」などの確認が出たら、押す前に止めて私に聞いてください。

作業 2：確かめる
1. 新しいクエリを開き、下の SQL を貼って Run します。
   select c.relname as table_name, c.relrowsecurity as rls_enabled
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r'
   order by c.relrowsecurity, c.relname;
2. rls_enabled が f の行があれば、その表の名前を全部控えます（全部 t なら「全部 t」）。

作業 3：審査用のアカウントの契約を見る（読むだけ）
1. 新しいクエリで、下の SQL を貼って Run します（orime.support+review@gmail.com は私が書き換えます）。
   select s.status, s.current_period_end, s.period_type
   from public.subscriptions s join auth.users u on u.id = s.user_id
   where u.email = 'orime.support+review@gmail.com';
2. status が active なら何もしません。canceled か、行が無ければ、下の SQL を流す前に「流してよいですか？」と聞いてください。私が「はい」と答えたら流します。
   update public.subscriptions set status = 'active', current_period_end = now() + interval '30 days'
   where user_id = (select id from auth.users where email = 'orime.support+review@gmail.com');
   （行が無いときは update では直らないので、流さずに「行がありません」と報告してください）

報告：作業 1 の結果（Success かエラーの文）／作業 2 の f の表（無ければ「全部 t」）／作業 3 の status と、流したかどうか。
````

## ② ビルド 12 を作って上げる（Mac の Claude Code・`~/Documents/leverage-reading` で開いて貼る）

````
orime の iOS 1.0.2（ビルド 12）を作って App Store Connect に上げます。リポジトリは Mac の `~/Documents/leverage-reading` です（`~/leverage-reading` と `~/Downloads/leverage-reading` は古い写しなので使わない）。

守ること：
- `.env.production.local` の中身は表示しないでください（下に書いた grep の数だけを見ます）。
- 署名・Apple ID・2 段階の確認・保管庫のパスワードを求められたら、止めて私に頼んでください。
- コミットや push はしないでください。ファイルを直す必要が出たら、直す前に私に聞いてください。
- エラーが出たら、`error:` の行とその前後 5 行をそのまま報告してください。

1. 最新にする
   - `cd ~/Documents/leverage-reading && git status --short` で、手で直したファイルが無いかを見ます（あれば一覧を報告して止まる）。
   - `git pull` で main の最新にします。
   - `git log --oneline -- src/lib/brainSystem.js | grep -c 本と話している言葉` → `1` 以上（2026-11-29 の直しまで入っているかの確かめ。`0` なら止めて報告）。
   - `grep -c 'chosen.length > 1' src/lib/consultPartner.js` → `1`（11/29 の「まとめて」の直しが入っているかの確かめ。`0` なら止めて報告）。
   - `grep -E 'MARKETING_VERSION|CURRENT_PROJECT_VERSION' ios/App/App.xcodeproj/project.pbxproj | sort -u` → `MARKETING_VERSION = 1.0.2;` と `CURRENT_PROJECT_VERSION = 12;` だけが出ること。

2. 値を確かめる（違う結果なら止めて報告）
   - `ls .env.production.local` → ファイルがあること
   - `grep -cE '^VITE_(SUPABASE_URL|SUPABASE_ANON_KEY|REVENUECAT_IOS_KEY)=.+' .env.production.local` → `3`
   - `grep -E '^VITE_FOUNDING_OFFER_END=' .env.production.local | grep -vc '=2027-01-10$'` → `0`（行が無いか、2027-01-10 のどちらか）
   - `grep -cE '^VITE_SOCIAL=(off|false)' .env.production.local` → `0`

3. 作る
   - `npm ci && npm run build && npx cap sync ios`（新しい部品が 2 つあるので、`npm ci` と `cap sync` を飛ばさない）

4. 確かめる（違う結果なら止めて報告）
   - `grep -c 'LocalNotifications\|InAppReview' ios/App/CapApp-SPM/Package.swift` → `4`
   - `grep -A1 NSCameraUsageDescription ios/App/App/Info.plist` に「QR コード」が入っている
   - `node scripts/ios-prepare.mjs --check` →「iOS の準備はそろっています。」
   - `grep -l "2026-12-16" dist/assets/*.js` → 何も出ない
   - `grep -l "2027-01-10" dist/assets/*.js | head -1` → ファイル名が 1 つ出る
   - `grep -E 'contentInset|scrollEnabled' ios/App/App/capacitor.config.json` → `"contentInset": "never"` と `"scrollEnabled": false` の 2 行（入力欄を押したときに画面が揺れない直し・2026-11-29）
   - `git status --short` → `ios/App/App/public` 以外に変わったファイルが無い（あれば一覧を報告。止まらなくてよい）

5. Archive する
   - `xcodebuild -resolvePackageDependencies -project ios/App/App.xcodeproj`
   - `xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' clean archive -archivePath build/App-1.0.2-12.xcarchive`
   - `errSecInternalComponent` が出たら、保管庫の鍵がかかっています。私に「`security unlock-keychain ~/Library/Keychains/orime-build.keychain-db` を流してください」と頼んで止まってください（パスワードは私が入れます）。私が流したらもう一度 Archive します。
   - それでも通らなければ、「Xcode の Product → Archive で作ってください」と私に頼んで止まってください（窓が出たら私が orime-build のパスワード →「常に許可」を押します）。
   - 署名の保管庫は orime-build だけを使います。「ログイン」と orime-signing の保管庫は署名に使わず、消したり探す一覧から外したりもしないでください。

6. 上げる
   - `open build/App-1.0.2-12.xcarchive` で Xcode の Organizer を開き、私に「Distribute App → App Store Connect → Upload を押してください」と頼んで止まってください（私が押します）。
   - または `xcodebuild -exportArchive` で上げられる設定（`ExportOptions.plist` の method が app-store-connect・destination が upload）がすでにあれば、それで上げてもかまいません。無ければ作らずに、上の Organizer の道にしてください。

7. 報告
   - ビルド番号（1.0.2 (12)）
   - 1〜4 の確かめの結果（全部合っていたか・違ったものは何か）
   - Archive とアップロードが終わったか（Organizer で私が押す場合は「押してもらう前で止まった」と）
   - エラーは文のまま
````

## ③ App Store Connect で審査に出す直前まで（Chrome の Claude・ビルド 12 が TestFlight に出てから）

先に Mac で `cd ~/Documents/leverage-reading && git pull` をして、`company/launch-2026-11/screenshots-1.0.2/` を Finder で開いておく（スクリーンショットをドラッグするため）。

````
あなたは orime（読書メモのアプリ）の App Store の申請を手伝います。App Store Connect で、バージョン 1.0.2 の文とビルドを入れて、審査に出す直前まで進めます。

守ること：
- パスワード・確認コードは入力も表示もしないでください。ログインや 2 段階の確認を求められたら、止めて私に頼んでください。
- 書いてある操作以外はしないでください。消す・取り下げる操作は、私に聞いてからにしてください。
- **「審査用に追加」「審査に提出」「このバージョンをリリース」は、押す直前に必ず止まって「押してよいですか？」と聞いてください。** 私が「はい」と答えるまで押さないでください。
- エラーや見慣れない表示が出たら続けず、その文をそのまま報告してください。

作業 0：今の状態を見る（読むだけ）
1. App Store Connect →「アプリ」→ orime を開きます。
2. 左の「iOS App」の下に並ぶバージョンと、それぞれの状態（例：配信準備完了・App Store で配信中・審査待ち・審査中・デベロッパのリリース待ち・提出準備中）を控えます。
3. 状態ごとに次のとおり進めます。
   - 1.0.1 が「App Store で配信中」（または「配信準備完了」）→ 作業 1 へ。
   - 1.0.1 が「デベロッパのリリース待ち」（承認済み）→ 止まって「1.0.1 をリリースしてよいですか？」と聞いてください。「はい」なら 1.0.1 の画面の「このバージョンをリリース」を押し、配信中になってから作業 1 へ。
   - 1.0.1 が「審査待ち」か「審査中」→ 止まって、その状態を報告してください（取り下げるかどうかは私が決めます）。
   - 1.0.2 がもう「提出準備中」で並んでいる → 作り直さず、それを開いて作業 2 へ。

作業 1：バージョン 1.0.2 を作る
1. 左の「iOS App」の横の「＋」（またはバージョンを追加）を押し、バージョン番号に **1.0.2** と入れて作ります。

作業 2：1.0.2 の中身を入れる
1. 「iOS App」の「1.0.2」を開きます。
2. 「このバージョンの新機能」の今の文をすべて消し、下の【新機能】の囲みの中をそのまま貼ります（前に入れた文の 1 行目を直したため・2026-11-29）。
3. 概要（説明文）・プロモーションテキスト・キーワード・サポート URL は**変えません**（前の版から引き継がれているはずです。空なら止めて報告）。
3-2. **iPhone のスクリーンショットを新しい 8 枚に差し替えます**（2026-11-29）。
   - 「App プレビューとスクリーンショット」の iPhone の「6.9 インチディスプレイ」を開き、今ある画像をすべて削除します（削除の前に「消してよいですか？」と私に聞いてください）。
   - 画像のファイルを選ぶ画面になったら、止まって私に「`company/launch-2026-11/screenshots-1.0.2/` の `1-6.9in-1320x2868.png` 〜 `8-6.9in-1320x2868.png` を、1 から 8 の順にここへドラッグしてください」と頼んでください（ファイルは私が入れます）。
   - 入ったら、並びが 1 → 8 の順か確かめます（違えばドラッグで並べ替え）。
   - 「6.5 インチディスプレイ」の欄があれば、同じように `1-6.5in-1284x2778.png` 〜 `8-6.5in-1284x2778.png` を入れてもらいます。欄が無い（6.9 インチから自動で作る設定）なら飛ばします。
   - iPad のスクリーンショットは変えません。
   - プレビューの動画（App プレビュー）があれば、消さずにそのまま残します。
4. 「ビルド」の欄で **1.0.2 (12)** を選びます。1.0.2 (11) が並んでいても選ばないでください（12 が新しい版です）。すでに 11 が入っていたら、外して 12 に替えます。
   - まだ出ていなければ「ビルドがまだ出ていません」と報告して止まってください（アップロードから 15〜30 分かかることがあります）。
   - 暗号化の質問が出たら「いいえ（使用していない）」を選びます（アプリに免除の設定が入っています）。
5. 「App Review に関する情報」の「メモ」で、先頭にある「1.0.1 の変更:」から始まる 3 行があれば消し、代わりに下の【審査メモに足す】の 4 行を先頭に入れます。それ以外のメモは消しません。デモアカウントの欄は変えません。
6. 「バージョンのリリース」は **「このバージョンを手動でリリースする」** を選びます。
7. 右上の「保存」を押します。

作業 3：アプリ内課金（読むだけ）
1. 「収益化」→「サブスクリプション」で、月額・年額の商品の状態を控えます（「承認済み」以外のものがあれば、その名前と状態）。
2. 「アプリ内課金」（追加トークンの 2 つ）も同じく状態を控えます。
3. 「審査待ちに追加が必要」などの表示があれば、何もせずに報告してください。

作業 4：申請の直前で止まる
1. 1.0.2 の画面の右上の「審査用に追加」（または「審査に提出」）の前で止まり、私に「押してよいですか？」と聞いてください。
2. 私が「はい」と答えたら押し、確かめの画面が出たら進めます（広告識別子の質問が出たら「いいえ」）。
3. 状態が「審査待ち」（Waiting for Review）になったことを控えます。

報告（最後にまとめて）：
- 作業 0 の各バージョンの状態
- 作業 2 で選んだビルド番号と、保存できたか
- 作業 2 の 3-2 で入れたスクリーンショットの枚数と並び（6.9・6.5 インチ）
- 作業 3 で「承認済み」以外だった商品（無ければ「全部承認済み」）
- 作業 4 の状態
- エラーや見慣れない表示は文のまま

【新機能】
```
・相談で「本と話す」「著者と話す」を選べるようになりました。2 冊を選んで、考えをぶつけることもできます（答えは AI の解釈です）。
・家の本棚を撮ると、背表紙から何冊もまとめて本棚に入れられます。バーコードも続けて読み取れます。
・ブクログ・読書メーター・Kindle の記録を、もっとまとめて取り込めるようになりました。
・AI 選書を無料プランでも使えるようになり、AI の答えの回数も増えました。
・知識の地図で、読んできた本とメモのつながりを眺められます。どこまで読んだかの記録と、アーカイブも。
・お気に入りの著者の新しい本を、ホームでお知らせします。
・QR コードでフォローし合えるようになりました。ID は押すだけでコピーできます。
・言葉づかいと使い心地を全体に見直しました。
```

【審査メモに足す】
```
1.0.2 の変更: 相談に「本と話す」「著者と話す」を加えました。答えはどれも「AI の解釈で、著者本人の言葉ではありません」と画面に明記し、本人として名乗りません。
「本棚の写真からまとめて追加」とフォローの QR コードの読み取りでカメラを使います（写真は書名を読むためだけに AI へ送り、保存しません。AI に送る前に同意を確認します）。
思い出しと行動の期限の知らせは、端末の中だけの通知です（オンにしたときだけ・サーバーから送りません）。
デモアカウントは前回と同じです（課金済みの状態）。
```
````

### ③ の結果（2026-11-29 15:55）

- 1.0.2 (12) を審査に提出 →「審査待ち」（最大 48 時間・手動でリリース）。課金の 4 つは承認済み。
- 次の版のための覚え書き（2026 年秋の App Store Connect）:
  - スクリーンショットは 1.0.2 のページの 2 つめのタブ「アプリプレビューとスクリーンショット」→「メディアマネージャーですべてのサイズを表示」。画像は「アセットライブラリ」に入り、版ごとに選ぶ形。1 つめのタブ「ヘッダと検索結果」は任意（空ならスクリーンショットが使われる）。
  - 欄の名前: 「Dynamic Island搭載iPhone（大型ディスプレイ）」＝1320×2868（6.9in）／「Face ID搭載iPhone（大型ディスプレイ）」＝1284×2778（6.5in）／「…（中型ディスプレイ）」は**必須**だが大型の画像を縮めて使う（入れなくてよい）。
  - 6.5in は欄の青い「アップロード」から入れる（ドラッグは上の 6.9in の欄に落ちて「サイズが無効です」になった）。
  - 「すべて削除」は版の欄から外すだけ（アセットライブラリには残る）。
- 宿題: 中国本土の「セキュリティアセスメント」「AIGC の申告」（既存のアプリは 2027-01-31 まで）。申告するか、配信の国から中国本土を外すかを決める。

## ④ 承認されたら公開（Chrome の Claude）

````
orime の App Store Connect で、承認された 1.0.2 を公開します。パスワード・確認コードは入力も表示もしないでください。
1. App Store Connect → orime →「iOS App」の 1.0.2 を開き、状態が「デベロッパのリリース待ち」であることを確かめます。
2. 「このバージョンをリリース」の前で止まり、「押してよいですか？」と聞いてください。私が「はい」と答えたら押します。
3. 状態が「App Store で配信中」（または配信の準備中）になったことを報告してください。
````

公開したら、LP を 1.0.2 に合わせる（Claude に「LP の 1.0.2 の差分を出して」と言えばやる）：
- `git apply company/launch-2026-11/lp-1.0.2.patch` → テスト → main へ（本棚を撮るだけで、まとめて登録／AI 選書は無料プランでも・プランの印を外す／1 年後の目標から、読む本を決める／心に残った一文を、1 枚の写真に／読書仲間の本棚を、のぞいてみる／話しながら、明日の一歩を決める）。
- 1.0.1 には本棚の写真と無料の AI 選書の画面が無いので、公開の前には出さない。

承認されたら、審査用のアカウントを `canceled` に戻す：
```sql
update public.subscriptions set status = 'canceled'
where user_id = (select id from auth.users where email = 'orime.support+review@gmail.com');
```
