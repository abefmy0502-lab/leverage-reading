# 計測イベント — 初日の体験（2026-10-02）

`src/lib/analytics.js` の `track(event, props)` が `analytics_events(user_id, event, props, created_at)` に書くイベントのうち、
初日の体験（「自分のメモから答えが返ってきた」までの流れ）に関わるものの一覧。
props は数・真偽・32 字までの短い文字列だけ（本文・書名・検索語は入らない＝`sanitizeProps`）。
全体の方針と、ほかのイベントは `company/analytics-plan.md`。

## 流れと使うイベント

```
初回ガイド ─ onboard_path {path}
   ├ import     → import_previewed → import_done → onboard_path_done {path:'import'} → try_consult {from:'import'}
   ├ ocr        → book_added → memo_added → onboard_path_done {path:'ocr'} → try_consult {from:'ocr'}
   ├ quickstart → quickstart_started → quickstart_completed → onboard_path_done {path:'quickstart'} → try_consult {from:'quickstart'}
   ├ advisor    → （AI 選書）→ 読みたいに追加 → onboard_path_done {path:'advisor'}（2026-11-26）
   └ skip（× で閉じた）
相談 ─ first_consult_sent → ai_used {feature:'brain'}
メモ ─ memos_reached_10
```

## 新しく足したイベント（2026-10-02）

| イベント | いつ | props | 送るところ |
|---|---|---|---|
| `onboard_habit` | 初回ガイドの最後の画面で「最近、本を読んでいますか？」に答えた（2026-11-27） | `habit`: `yes` / `little` | `Onboarding.jsx` |
| `onboard_path` | 初回ガイドの最後の画面で道を選んだ・選ばずに閉じた（×・Esc） | `path`: `import` / `ocr` / `quickstart` / `skip`、`step`: 閉じた／選んだ画面（1 / 2） | `Onboarding.jsx` |
| `onboard_path_done` | 初回ガイドで選んだ道を終えた（端末で 1 回） | `path`、取り込みは `memos`（入ったメモ＋まとめの数）、ページを撮るは `photo`（写真から書き起こした文を入れたか） | `App.jsx`（取り込みの保存・初日クイックスタートのメモ保存・メモのシートの保存） |
| `try_consult` | 道を終えた画面の「相談してみる」（取り込み・ページを撮る）／初日クイックスタートの「相談する」を押した | `from`: `import` / `ocr` / `quickstart` / `home_memo`（ホームでメモを保存した知らせ・自分のメモが 10 件未満の間・2026-10-11） | `App.jsx`・`PastBooksQuickstart.jsx` |
| `first_consult_sent` | はじめての相談（AI に送る相談）を送った。前の相談が履歴に無いときだけ・端末で 1 回 | `memos`: 自分のメモの件数（数えている途中は -1）、`path`: 初回ガイドで選んだ道（無ければ `none`）、`preset`: ほかの画面から入れた相談か | `MyBookBrain.jsx` |
| `goal_saved` | 目標（1・3・5 年後）を保存した（2026-11-15） | `horizon`: y1/y3/y5、`cleared`: 消したか | `GoalScreen.jsx` |
| `goal_interview_start` | 「達成するには？」を始めた | `horizon` | `GoalScreen.jsx` |
| `goal_roadmap_built` | ロードマップができた | `horizon`、`asks`: 答えた問いの数 | `GoalScreen.jsx` |
| `reading_plan_minutes` | 読書計画の 1 日に読む時間を選んだ | `minutes` | `GoalScreen.jsx` |
| `reading_plan_actions` | 読み始める日を行動に入れた | `count` | `GoalScreen.jsx` |
| `memos_reached_10` | メモ（カード式＋学び＋この本のまとめ）が 10 件になった。10 件より少ないのをこの端末で見たあとだけ（前からのユーザーはリリースの日に一斉に送らない）・端末で 1 回 | `memos`: その時の件数、`where`: `home` / `consult` | `HomeScreen.jsx`・`MyBookBrain.jsx` |

「端末で 1 回」は localStorage の印（`lib/firstDay.js` の `FIRST_DAY_KEYS`）。端末を変える・データを消すと
もう一度送ることがあるので、**集計は 1 人の最初の 1 件**で数える（下の SQL は `min(created_at)`）。

## 毎日の輪のイベント（2026-10-10）

メモ → 相談 → 行動 → 思い出す、の輪をつなぐ入口。どれも相談は下書きを入れて開くだけ（送らない）。送ったかは `ai_used {feature:'brain'}` で見る。

| イベント | いつ | props | 送るところ |
|---|---|---|---|
| `home_actions_row` | ホームの「今日の行動 N 件 ›」「明日の行動 N 件 ›」を押した | `kind`: `today` / `tomorrow`、`count`: 件数 | `HomeScreen.jsx` |
| `consult_from_action` | 完了した行動の欄の「この結果を相談する」を押した | `reflected`: ふりかえりを書いていたか | `ActionList.jsx` |
| `consult_from_recall` | メモの「…」の「このメモで相談する」を押した | `where`: `recall`（思い出しカード）/ `list`（月ごと・検索）、`book`: 本のメモか | `Review.jsx` |
| `grown_card` | ホームの「相談相手が育ちました」を押した／閉じた（端末で 1 回） | `action`: `open` / `dismiss` | `HomeScreen.jsx` |
| `try_consult` `{from:'grown'}` | 同じく「相談してみる」を押した（上と一緒に送る） | `from`: `grown` | `App.jsx` |
| `trial_next_consult` | 7 日間無料が始まった知らせの「相談してみる」を押した | なし | `Paywall.jsx` |
| `notify_optin` `{where:'import'\|'ocr'\|'memo3'}` | 通知の案内（取り込みの完了・写真から書き起こしたメモの保存のあと・ホームでメモを保存した直後でメモ 3 件以上＝2026-11-26）を出した／答えた | もとからと同じ | `NotifyOptInCard.jsx` |

## 入れた理由のイベント（2026-10-18）

| イベント | いつ | props | 送るところ |
|---|---|---|---|
| `app_purpose_set` | 「orime を入れた理由」を書いた（初回ガイドの 2 枚目で「次へ」・設定で「保存」） | `where`: `onboarding` / `settings`、`choice`（初回ガイドだけ）: どの書き出しで始めたか `s1`〜`s5`（`APP_PURPOSE_STARTERS` の順）／書き出しを使わなければ `own`（本文は送らない） | `Onboarding.jsx`・`AppPurposeSheets.jsx` |
| `purpose_check` | 解約（プランを管理）・退会の前の「目的は達成できましたか？」に答えた／閉じた | `where`: `cancel` / `delete`、`result`: `done`（達成できた）/ `ongoing`（まだ途中）/ `closed`（キャンセル） | `AppPurposeSheets.jsx` |
| `onboard_step` | 初回ガイドの各画面を開いた（2026-10-20・どこで離れるかを見る） | `step`: 1〜3、`id`: 画面の名前（入れた理由は `purpose`・ほかは `s1` など） | `Onboarding.jsx` |
| `profile_set` | プロフィールを保存した（2026-11-21） | `from`: `onboarding` / `settings`、`book` / `line` / `pub` / `shelf` / `bio`（好きな本・1 行・公開する・本棚も公開する・自己紹介） | `Onboarding.jsx`・`ProfileSheet.jsx` |
| `profile_skip` | 初回ガイドのプロフィールで「あとで」 | なし | `Onboarding.jsx` |
| `profile_link` | プロフィールの「リンクを共有」を押した | なし | `ProfileSheet.jsx` |
| `home_growth_action` | ホームの「あと N 件で相談相手が育ちます」の右の文字ボタンを押した（2026-10-20） | `action`: `consult`（相談してみる）/ `one_line`（一言をメモする） | `HomeScreen.jsx` |
| `tokens_back` | ホームの「今月の相談が戻りました」を押した／閉じた（2026-10-20） | `action`: `open` / `dismiss` | `HomeScreen.jsx` |
| `reask_nudge` | ホームの「先月の相談『…』のあと、メモが N 件増えました」を押した／閉じた（2026-10-21） | `action`: `open` / `dismiss` | `HomeScreen.jsx` |
| `renewal_review` | ホームの「年額プランの更新まで N 日。この 1 年で、…」を押した／閉じた（2026-10-22） | `action`: `open` / `dismiss` | `HomeScreen.jsx` |
| `annual_nudge` | ホームの 12〜1 月の「来年も読むなら、年額プランは…」を押した／閉じた（2026-10-22） | `action`: `open` / `dismiss` | `HomeScreen.jsx` |
| `referral_share` | 設定の「友だちに紹介する」を押した（2026-10-22） | `action`: `open` | `AccountSettings.jsx` |
| `review_link` | 設定の「App Store でレビューを書く」を押した（2026-11-26） | `action`: `open` | `AccountSettings.jsx` |
| `invite_share` | 設定の「orime を友だちに教える」を押した（2026-11-26・全員） | `action`: `open` | `AccountSettings.jsx` |
| `consult_share` | 相談の答えの下の「共有」を押した（2026-11-26・結論と一歩だけ・相談した文は送らない・App Store のキャンペーン `share_consult`） | `action`: `open` | `MyBookBrain.jsx` |
| `advisor_share` | AI 選書の本のカードの「共有」を押した（2026-11-26・全員・本と核心の 1 文だけ・悩みは送らない・App Store のキャンペーン `share_advisor`） | `action`: `open` | `AdvisorStoreLinks.jsx` |
| `return_moment` | ホームの また開いたときの 1 行（2026-11-26・3 日以上あけた日の「おかえりなさい」／はじめて 1 か月〜1 年） | `kind`: `back` / `anniv`、`action`: `shown` / `open` / `dismiss`、`to`（shown だけ・`read` / `compare` / `memo` / `book`）、`gap`（back の shown だけ・あけた日数）・`days`（anniv の shown だけ・30/90/180/365…） | `HomeScreen.jsx`・`hooks/useReturnMoment.js` |
| `mcp_connect` | AI と連携（MCP）のシート（2026-11-07） | `action`: `open` / `create` / `revoke` | `McpConnectSheet.jsx` |
| `prompt_maker` | AI への指示文のシート（2026-10-21） | `action`: `open` / `create` / `copy` / `open_chatgpt` / `open_claude`、`from`: `book` / `consult`、`books`（create だけ・9 まで）、`format`（create だけ） | `PromptMakerSheet.jsx` |
| `memo_share_text` | 自分のメモを文のまま送った（共有シートで送ったときだけ・2026-12-19） | `scope`: `one`（メモの…）/ `book`（本の…のまとめて）、`count`・`total`（book だけ＝入れた件数・メモの件数） | `BookMemoList.jsx` / `App.jsx` |
| `brain_reask` | 過去の相談（14 日より前）の「いまのメモで、もう一度相談する」を押した（2026-10-20） | なし | `MyBookBrain.jsx` |
| `consult_find_books` | 行動に追加した相談の下の「この悩みに合う本を AI 選書で探す」を押した（2026-10-20） | なし | `MyBookBrain.jsx` |

`purpose_check` の `closed` は、確かめたあと解約・退会に進まなかった数。継続との関係は `app_purpose_set` の `choice` ごとの 30 日後の継続（`docs/launch-kpis.md` ③）と並べて見る。

## もとからあるイベント（同じ流れで使う）

| イベント | 意味 |
|---|---|
| `signup_source` `{ch}` | 初回ガイドの「どこで知りましたか」 |
| `brain_memo_answer_overlap` `{}` | メモが答える相談の「2 つのメモを重ねて考える」を押した（2026-11-27） |
| `import_handoff` `{action:'open'}` | 取り込みの「手順をパソコンへ送る」を押した（2026-11-27） |
| `import_previewed` `{source, books, memos, …}` / `import_done` `{source, books, matched, memos, reviews}` | 取り込みの確かめる画面／取り込んだ |
| `quickstart_started` / `quickstart_completed` `{books, memos}` / `quickstart_first_consult` `{example}` | 初日クイックスタート |
| `book_added` `{via}` / `memo_added` `{via, count?}` | 本・メモを足した |
| `ai_used` `{feature:'brain', mode}` | 相談の答えを受け取った（中止は数えない） |
| `trial_nudge` `{action, offer}` | 10 件で出る「相談相手が育ってきました」（7 日間無料の案内） |
| `token_usage` `{action:'open'\|'add'\|'trial'\|'plans', from:'settings'\|'consult', plan}` | トークンの使い方のシート（2026-10-11）を開いた／下のボタン（トークンを追加・7 日間無料で試す・プランを見る）を押した。追加課金の入口としての効き目を見る（`TokenUsageSheet.jsx`） |
| `checkout_started` / `checkout_completed` | プランの購入 |

## 運営の集計（service_role で SQL Editor）

**正式なローンチの数字は `docs/launch-kpis.md`**（`supabase_admin_launch_kpis.sql` の `admin_launch_kpis`）。①「初日に相談」は
`chat_messages` を正とし、`first_consult_sent` は補助（記録の取りこぼしを拾う）。②「7 日でメモ 10 件」は `book_memos` を正とし、
`memos_reached_10` は補助。下の SQL は、イベントだけで見るときの目安と、初回ガイドの道ごとの比較用。

```sql
-- 登録から 24 時間以内に最初の相談を送った人の割合（直近 30 日に登録した人）
with u as (
  select id, created_at from auth.users
  where created_at > now() - interval '30 days' and created_at < now() - interval '1 day'
), f as (
  select user_id, min(created_at) as at from analytics_events
  where event = 'first_consult_sent' group by user_id
)
select count(*) as signups,
       count(*) filter (where f.at <= u.created_at + interval '24 hours') as consulted_24h
from u left join f on f.user_id = u.id;

-- 登録から 7 日以内にメモが 10 件になった人
-- （取り込んだメモは元の日付で入るので、book_memos.created_at ではなくこのイベントで数える）
select count(*) filter (where m.at <= u.created_at + interval '7 days') as reached_10_in_7d, count(*) as signups
from auth.users u
left join (select user_id, min(created_at) as at from analytics_events where event = 'memos_reached_10' group by user_id) m
  on m.user_id = u.id
where u.created_at between now() - interval '60 days' and now() - interval '7 days';

-- 初回ガイドの道ごとの、道を終えた率・最初の相談まで進んだ率
with p as (
  select distinct on (user_id) user_id, props->>'path' as path
  from analytics_events where event = 'onboard_path' order by user_id, created_at
)
select p.path, count(*) as users,
       count(*) filter (where exists (select 1 from analytics_events e where e.user_id = p.user_id and e.event = 'onboard_path_done')) as done,
       count(*) filter (where exists (select 1 from analytics_events e where e.user_id = p.user_id and e.event = 'first_consult_sent')) as consulted
from p group by p.path order by users desc;
```

初回ガイド 2 枚目「入れた理由」（必須入力）の通過率（2026-10-21・離脱点になっていないかを公開から 2 週間で見る）：

```sql
-- 2 枚目を開いた人のうち、「次へ」で書いた人・そこで閉じた人
with v as (select distinct user_id from analytics_events where event = 'onboard_step' and props->>'id' = 'purpose'),
     w as (select distinct user_id from analytics_events where event = 'app_purpose_set' and props->>'where' = 'onboarding'),
     x as (select distinct user_id from analytics_events where event = 'onboard_path' and props->>'path' = 'skip' and props->>'step' = '2')
select count(*) as opened,
       count(*) filter (where exists (select 1 from w where w.user_id = v.user_id)) as wrote,
       count(*) filter (where exists (select 1 from x where x.user_id = v.user_id)) as closed_here
from v;
```

2 枚目では「次へ」まで × を出さない（`canDismiss`）ので、`closed_here` はふつう 0。離れた人＝`opened − wrote`（アプリごと閉じた人）。

決まり：`wrote ÷ opened` が **80% 未満**なら必須をやめて「あとで書く」を足す（書いた人の `choice` ごとの 30 日後の継続と並べて、必須の価値も同時に見る）。80% 以上なら今のまま。

D30（30 日後も使っている）と 7 日間無料 → 有料は、運営ダッシュボードの `admin_growth()`（`supabase_admin_growth.sql`）と
`subscriptions.period_type` で数える（このイベントは使わない）。

## 11 月の公開に向けて足したイベント（2026-10-08・マーケ戦略 §6）

### 🧪 はじめての相談の答えのあとの 7 日間無料（実験・§6-1／§9-2）

| イベント | いつ | props | 送るところ |
|---|---|---|---|
| `first_answer_trial` `{action:'eligible'}` | はじめての相談の答えが出きって、カードを出せる条件がそろった（無料プラン・7 日間無料を使える・関係するメモが無かった答えでない・根拠を確かめられた・③ を閉じていない）。**両方の組で送る**＝比べる母数 | `group`: `show`（見せる組）/ `hold`（見せない組） | `MyBookBrain.jsx` |
| `first_answer_trial` `{action:'shown'}` | 見せる組で、カード「この相談相手と、7 日間無料でもっと話す」を出した | `group: 'show'` | 同上 |
| `first_answer_trial` `{action:'tap'}` / `{action:'dismiss'}` | カードを押した（有料プランの画面へ）／× で閉じた | `group: 'show'` | 同上 |
| `paywall_viewed` `{reason:'first_answer'}` | カードから有料プランの画面を開いた | — | `Paywall.jsx` |
| `offer_code` `{action:'open'}` | 設定の「コードを使う」を押した（iPhone のアプリだけ・§6-6） | — | `AccountSettings.jsx` |

組はユーザー ID と実験の名前（`first_answer_trial_2026_11`）から決まる（`lib/firstAnswerTrial.js` の `firstAnswerTrialGroup`・どの端末でも同じ）。
**比べるのは `eligible` を送った人どうし**（`show` と `hold`）。見る数字は戦略 §7 の ⑥ 初日の 7 日間無料の開始率・⑦ 7 日間無料 → 有料・⑧ 継続。

```sql
-- 組ごとの、当日に 7 日間無料を始めた率と、有料になった率（subscription_events・supabase_subscription_events.sql）
with e as (
  select distinct on (user_id) user_id, props->>'group' as grp, created_at as at
  from analytics_events where event = 'first_answer_trial' and props->>'action' = 'eligible'
  order by user_id, created_at
), t as (
  select user_id, min(event_at) as trial_at from subscription_events
  where period_type = 'trial' group by user_id
), c as (
  select user_id, min(event_at) as paid_at from subscription_events
  where is_trial_conversion group by user_id
)
select e.grp, count(*) as eligible,
       count(*) filter (where t.trial_at between e.at and e.at + interval '24 hours') as trial_24h,
       count(*) filter (where c.paid_at is not null) as converted
from e left join t on t.user_id = e.user_id left join c on c.user_id = e.user_id
group by e.grp order by e.grp;

-- 見せる組の中で、押した・閉じた・何もしなかった
select props->>'action' as action, count(distinct user_id) from analytics_events
where event = 'first_answer_trial' and props->>'group' = 'show' group by 1 order by 2 desc;
```

> 管理者（`app_admins`）とテスト用アカウントは除いて見る。組の人数は 1 日数人のうちは揺れるので、判断は各組の `eligible` が 100 人ほどたまってから（目安・戦略 §9-2 の判断に使う）。

## 続けて使ってもらうための記録（2026-10-10）

| イベント | いつ | props | 送るところ |
|---|---|---|---|
| `app_open` | 起動のたび（`trigger:'launch'`）＋前面に戻ったとき（`trigger:'foreground'`・その端末の日付で app_open をまだ送っていない日だけ＝1 日に多くても 1 回・iOS のアプリを裏から戻したときも visibilitychange で拾う） | `trigger`: `launch` / `foreground` | `App.jsx`（`lib/analytics.js` の `trackAppOpen`・端末の印 `orime.analytics.appOpenDay`） |
| `app_ready` | 起動して最初の画面（ホームの本）が描けたとき（起動ごとに 1 回・ログインしている人だけ）。iPhone で実際の起動の速さを確かめるため（2026-12-16） | `ms`: `<250` / `250-499` / `500-749` / `750-999` / `1000-1499` / `1500-1999` / `2000-2999` / `3000+`（ページを読み込み始めてからの時間＝端末がアプリを立ち上げる時間は入らない）・`cached`: `yes`（端末の控えで描いた）/ `no`・`platform`: `ios` / `web` | `App.jsx`（`lib/analytics.js` の `readyMsBucket`） |
| `push_opened` | 通知を押してアプリを開いた（Web の通知・iPhone の通知どちらも） | `kind`: `recall`（思い出しの通知）/ `action_deadline`（行動の期限の通知） | `App.jsx`（通知の URL の `push=` を読んで消す。前の版の通知は `lib/nativePush.js` の `withPushKind` が種類を足す） |
| `action_added` | 行動を足した | `source`: `consult`（相談の答えから）/ `memo`（メモ・思い出しカードから）/ `manual`（振り返り › 行動の「追加」・本の詳細の「＋ 行動を追加」） | `App.jsx`（`addActionFromMemo` / `createActionForBook`） |
| `focus_done` | 読む（集中モード）をおえた（30 秒未満の押し間違いは数えない） | `mode`: `timer` / `count`、`minutes`: `<5` / `5-14` / `15-29` / `30-59` / `60+` | `FocusMode.jsx` |
| `share_source` | 「写真で共有」を押して出る選ぶシートで、背景を選んだ（2026-10-11） | `source`: `camera`（カメラで撮る）/ `album`（写真から選ぶ）/ `none`（写真なし＝本の表紙） | `App.jsx`（`ShareSourceSheet.jsx`） |
| `recall_answered` | 振り返りの思い出しカードで「覚えた」「まだ覚えていない」を押した | `mastered`: 覚えた＝true | `Review.jsx` |
| `recall_revealed` | 振り返りの思い出しカードで、手がかりと問いを見てから「メモを見る」（かカード）を押した（先に思い出す・2026-12-01） | なし | `Review.jsx` |
| `checkout_started` に `memos` | プランの購入を始めたときの、ホームで最後に数えたメモの件数の区分 | `memos`: `unknown` / `0` / `1-2` / `3-9` / `10-29` / `30+` | `Paywall.jsx` |

思い出しの通知は 2026-10-10 から、作って 2 日たったメモから出す（1 日目に書いた人には 3 日目の朝ごろ・多くても週に 1 回は同じ）。
押すとそのメモの本を開いてそのメモまで送る（`/?book=<本>&memo=<メモ>&push=recall`）。

```sql
-- 通知の種類ごとの、送った週に開いた人（push_opened）
select date_trunc('week', created_at) as wk, props->>'kind' as kind, count(distinct user_id) as users
from analytics_events where event = 'push_opened' group by 1, 2 order by 1 desc, 2;

-- 行動を足したところ別（相談・メモ・手で）
select props->>'source' as source, count(*) from analytics_events
where event = 'action_added' and created_at > now() - interval '30 days' group by 1 order by 2 desc;
```

## LP（紹介ページ）の記録は別の表

ログインしていない訪問者の記録（`lp_view`・`cta_click`・`section_view`・`waitlist_submit`・`login_click`・`footer_link`・`hero_secondary` など）は `analytics_events` ではなく `lp_events` に入る（`api/lp-event.js`・`supabase_lp_events.sql`）。公開のお知らせの登録そのものは `lp_waitlist`（`api/lp-waitlist.js`）。一覧と集計例は `docs/lp-measurement.md`（2026-10-05）。


## 2026-10-12 追加・変更（初ログイン → 有料の転換を測る）
- `checkout_started` / `checkout_completed` に `reason`（有料プランの画面を開いた入口: free_used・grown・first_answer・feature・free_ocr_used・none など）を足した。`checkout_completed` には `trial`（7 日間無料で始めたか）も。
- `paywall_closed {reason}` を新設（有料プランの画面を買わずに閉じた）。`paywall_viewed` − `checkout_started` − `paywall_closed` で画面の中の離脱を見る。
- `first_answer_trial` は実験の名前を `first_answer_trial_2026_11_v2` に改めた（出す場所を「はじめての相談の結論＋明日からできる一歩の答えの下」に変更）。前の組と混ぜて比べない。

## 登録せずに始める（2026-11-19）

| イベント | いつ | props |
|---|---|---|
| `guest_started` | ログインの画面の「登録せずに始める」で始めた | なし |
| `guest_linked` | 登録せずに始めた人がアカウントを作った（Apple でつないだ・メールの確認を送った） | `via`（`apple` / `email_sent`） |
