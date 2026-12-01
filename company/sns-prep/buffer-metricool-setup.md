# Buffer と Metricool をつなぐ（2026-12-01）

> オーナー「Metricool・Buffer・Typefully も使って」「諸々できることは全てやろ」。
> 決めたこと: **予約は Buffer（無料）**、**分析と競合は Metricool（無料）**。Typefully は無料が月 10 本で毎日の X には足りないので見送り（X は今の「毎日の投稿のページ」の「X で開く（本文入り）」のまま）。
> どちらも無料プランで MCP（Claude からの操作）に対応。下の数字は 2026-12 時点の第三者のまとめ記事と公式ヘルプの情報で、登録の画面で必ず確かめる。

## 1. Buffer（予約・無料）

- 無料: アカウント 3 つ・1 つにつき予約 10 本まで（出るたびに空く＝1 週間分の 7 本は入る）。
- つなぐ 3 つ: **Instagram（プロアカウント）・TikTok・Threads**。Instagram と TikTok は自動で投稿（プロアカウントのとき）。
- ストーリーは手で（自動で出せるか未確認）。

手順（10 分）
1. https://buffer.com で無料登録（Google かメール）。
2. 「Channels」→ Instagram・TikTok・Threads をつなぐ（それぞれのアプリのログインで許可）。
3. claude.ai →「設定」→「コネクタ」→「カスタムコネクタを追加」→ 名前 `Buffer`・URL `https://mcp.buffer.com/mcp` →「接続」→ Buffer で許可。
4. 終わったら Claude に「Buffer つないだ」と言う。

## 2. Metricool（分析・競合・無料）

- 無料: 1 ブランド・予約 月 20 本・競合 5 アカウント・30 日の数字。X は無料ではつなげない。
- 使い道: Instagram・TikTok・Threads の数字と、似たアカウント 5 つの動き（毎週月曜の数字の見直しに使う）。予約には使わない。

手順（10 分）
1. https://metricool.com で無料登録。
2. Instagram・TikTok・Threads をつなぐ。
3. 「競合」に見たいアカウントを 5 つまで（例: @plainwalk_app・読書アプリ・読書術のアカウント）。
4. claude.ai →「設定」→「コネクタ」→「カスタムコネクタを追加」→ 名前 `Metricool`・URL `https://ai.metricool.com/mcp` →「接続」→ Metricool で許可。

## 3. つないだあと Claude がやること

- **毎週土曜の投稿キット**（スケジュールされたタスク）を、Buffer を使える形で作り直す（今のタスクにはコネクタを足せないので、同じ中身で作り直す）。
  - **Threads**: 文と画像（`public/note-kit/post/img/` ＝サイトの公開の URL）を、月〜日の決まった時刻で Buffer に予約する。
  - **Instagram・TikTok**: 動画は Mac にあるので、オーナーが土曜に Buffer のアプリで 7 本を上げる（説明文は毎日の投稿のページの「説明欄をコピー」）。時刻は 21:00。
- **毎週月曜の数字の見直し**: Metricool から先週の数字（再生・保存・プロフィールへの移動・フォロー）と競合 5 つの動きを読み、`company/weekly/review-<日付>.md` に書く。

## 4. 毎日の作業は、こう減る

| | いま | つないだあと |
|---|---|---|
| X | 毎日（投稿のページから） | 毎日（同じ） |
| Threads | 毎日 | **なし**（予約済み） |
| Instagram リール・TikTok | 毎日 21:00 | **なし**（土曜に 7 本まとめて上げる） |
| ストーリー・note | 毎日 | 毎日（同じ） |
