// 🎬 縦動画の台本（record-demo.mjs が順に操作して録画する）。
//
// 1 本 = { name, title, url, steps }。
//   name  … 出力のフォルダ名（英数字と -）
//   title … 最初の 2 秒に大きく出す題（\n で改行）
//   url   … お試しモードのシナリオ（例 '/'・'/?demo=fewmemos'）
//   theme … 'light'（既定）か 'dark'
//   problem … 冒頭に出す困っていることの絵（explainer/art.mjs の名前）。あれば冒頭は題の「↓」より前と絵だけ
//   steps … 上から順に（intro: true の段は、冒頭の絵を出したまま字幕だけ。押す操作は入れない）。1 つの段に複数書いたときは say → goto → waitFor → tap → fill → type → upload → scroll → eval → hold の順
//           （押してから待つときは段を分ける）。
//
// 段に書けること（セレクタはアプリの中＝iframe の中で探す・scripts/ui-shots.mjs と同じ書き方）:
//   say: '字幕'            … 次の say まで画面の上に出す（null で消す）。.srt にも入る
//   tap: 'セレクタ'         … 押す（押した場所に丸い印が出る）
//   type: ['セレクタ', '文'] … 1 字ずつ打つ（人が打つ速さ）
//   fill: ['セレクタ', '文'] … 一度に入れる
//   waitFor: 'セレクタ'     … 出るまで待つ（timeout: ミリ秒・既定 20000）
//   scrollTo: 'セレクタ'    … その要素までなめらかに送る（block: 'start'|'center'|'end'・既定 center）
//   scrollBy: 数            … いちばん内側のスクロールの箱を数 px 送る（マイナスで上へ）
//   upload: ['セレクタ', 'ファイル'] … ファイルの入力に写真を入れる
//   fastForward: '30:00'    … アプリの時計を進める（集中モードのタイマーを一瞬で終わらせる・Playwright の clock）
//   goto: '/?focus=done'    … アプリを別のお試しのシナリオで開き直す（裏で読み込んでから差し替える。読み込みの間は前の画面のまま）
//   eval: '式'              … アプリの中で JS を実行（最後の手段）
//   zoom: 'セレクタ', z: 1.5 … その要素へ寄る（画面の枠の中で拡大・読ませたい所だけ・押す・打つ・送る前は自動で引く・2026-12-02）
//   hold: ミリ秒            … そのまま見せる（既定は操作のあと 700）
//   optional: true          … 見つからなくても止めない
//
// 台本の外側に書けること:
//   redact: { '実在の名前': '置きかえ' } … 画面の文字を録画の間だけ置きかえる（AUTHOR_REDACT に無い名前を足すとき）。
//   ※ お試しモードの本の著者名は、どの台本でも AUTHOR_REDACT で書名に置きかわる（下の redactPairs・2026-10-11）。
//   pillar: '本と会話' など               … 5 つの柱のどれか（mkt:drafts が説明欄の下書きに使う）
// お試しモードの「（お試しモードの応答です…）」の注記は、録画の間は自動で隠す（record-demo.mjs）。
//
// 台本を足すとき: ここに 1 本足すか、同じ形の JSON（配列）を作って
//   npm run mkt:record -- --file my-scenarios.json  で読み込む。
// 字幕の言葉は CLAUDE.md の用語の正典（相談・行動・メモ・積読 など）に合わせる。言い過ぎない（brand-guardrails.md）。

// 🛡 実在の著者名を映さない（2026-10-11・パブリシティ権・誤認・company/launch-2026-11/sns-playbook.md §7）。
// お試しモードに出てくる実在の著者 → その本の書名。録画の間だけ、全部の台本で置きかえる（record-demo.mjs）。
// 画面の文字は「著者名」→「『書名』」（「著者名『書名』」の形は「『書名』」に）。表紙の絵・写真で共有の画像（canvas）の
// 中の著者名は消す（書名と同じ文字が 2 回並ばないように）。お試しモードに本を足したらここにも足す
// （notes.test.js が src/demo の著者を拾って、抜けを見つける）。
import { DEFINITION } from './clarity.mjs';

export const AUTHOR_REDACT = {
  '本田直之': 'レバレッジ・リーディング',
  '安宅和人': 'イシューからはじめよ',
  'グレッグ・マキューン': 'エッセンシャル思考',
  'D・カーネギー': '人を動かす',
  '岸見一郎・古賀史健': '嫌われる勇気',
  '岸見一郎': '嫌われる勇気',
  '古賀史健': '嫌われる勇気',
  '樺沢紫苑': 'アウトプット大全',
  '安藤広大': '数値化の鬼',
  'エリック・シュミット': '1兆ドルコーチ',
  'リンダ・グラットン': 'LIFE SHIFT',
  'スペンサー・ジョンソン': 'チーズはどこへ消えた？',
  'ユヴァル・ノア・ハラリ': 'サピエンス全史',
  '西野精治': 'スタンフォード式 最高の睡眠',
  'スティーブン・R・コヴィー': '7つの習慣',
  'ロバート・B・チャルディーニ': '影響力の武器',
  'ハンス・ロスリング': 'ファクトフルネス',
  '佐々木圭一': '伝え方が9割',
  '前田裕二': 'メモの魔力',
  '外山滋比古': '思考の整理学',
  'ジェイク・ナップ': '時間術大全',
  'アンジェラ・ダックワース': 'GRIT やり抜く力',
  'カル・ニューポート': '大事なことに集中する',
  'ハロルド・ジェニーン': 'プロフェッショナルマネジャー',
  '稲盛和夫': '考え方',
  // 本棚の写真から追加（demoFetch.js の「書名 ／ 著者」）・フォローの見本の本棚（demoSocial.js）・2026-12-01 に足した
  '森岡毅・今西聖貴': '確率思考の戦略論',
  '森岡毅': '確率思考の戦略論',
  '石井遼介': '心理的安全性のつくりかた',
  '李英俊': 'チームが自然に生まれ変わる',
  'バイロン・シャープ': 'ブランディングの科学',
};
// 著者ではないが、サンプルのメモに名前が出る実在の人（本の題材）。
export const PERSON_REDACT = { 'ビル・キャンベル': 'そのコーチ', 'キャンベル': 'そのコーチ' };

// 置きかえの組（上から順に当てる）。text＝画面の文字、media＝表紙の絵・canvas の文字。長い名前から先に。
export function redactPairs(extra = {}) {
  const text = [];
  const media = [];
  for (const [from, to] of Object.entries(extra || {})) { text.push([from, to]); media.push([from, to]); }
  const authors = Object.keys(AUTHOR_REDACT).sort((a, b) => b.length - a.length);
  for (const a of authors) {
    const t = `『${AUTHOR_REDACT[a]}』`;
    text.push([`${a}『`, '『'], [`｜${a}`, ''], [`- ${a}`, ''], [`${a} ほか`, t], [a, t]);
    media.push([`${a} ほか`, ''], [a, '']);
  }
  for (const [from, to] of Object.entries(PERSON_REDACT)) { text.push([from, to]); media.push([from, to]); }
  return { text, media };
}

const nav = (name) => `nav button[aria-label="${name}"]`;
const ASK = 'textarea[aria-label="相談したいこと"]';
const SEND = 'button[aria-label="送信"]';
// 送ったあとキーボードを閉じる（2026-11-27 から送ってもキーボードを閉じない・指の端末は入力欄にカーソルがある間チップを隠す＝撮影も指の端末）
const CLOSE_KB = 'document.activeElement && document.activeElement.blur()';
const CHIPS = '[aria-label="続けて聞く"] button';
const DECIDE = 'button:has-text("ここで答えと行動を") >> nth=-1'; // 2026-11-22 から問いの箱の中の文字ボタン（チップの行には出ない）
const ANSWER_DONE = '[aria-label="相談への答え"]:not([aria-busy]) button:has-text("行動に追加")';
const EVIDENCE = 'summary:has-text("根拠を見る") >> nth=-1'; // いちばん新しい答えの根拠

// 冒頭に出す題。困っていることの絵（problem）がある台本は、題の「↓」より前（困っていること）だけを出して読む（2026-11-22 オーナー「冒頭は課題を、シンプルなイラストで」）。
export const openingTitle = (s) => String((s.problem ? String(s.title || '').split(/\n?↓\n?/)[0] : s.title) || '');

export const SCENARIOS = [
  {
    name: 'consult-answer',
    pillar: '本と会話',
    title: '読んだのに、出てこない\n↓\n線を引いた一行が、\n答えの根拠に', // 2026-11-22 ビフォー → アフター（SNS 戦略 §3-2）
    problem: 'problemForget',
    url: '/',
    steps: [
      // 2026-11-22 オーナー「この動画だけで何を伝えたいのか分かるように、丁寧に」: 悩み → orime とは → 使い方 → 変化 → 無料で試せる
      { say: 'はじめて部下ができて、報告がいつも遅い', hold: 900, intro: true },
      { say: '前に読んだ本に、ヒントがあったはずなのに', hold: 900, intro: true },
      { say: DEFINITION, hold: 1400 },
      { say: '読みながら、心に残った一文をメモしておく', hold: 1400 },
      { tap: nav('相談') },
      { say: '困ったら、悩みをそのまま書いて送る', type: [ASK, '部下の報告がいつも遅くて、困っています'] },
      { tap: SEND, eval: CLOSE_KB },
      { say: 'まず、状況を 1 つ聞き返してくれる', waitFor: CHIPS, timeout: 30000, zoom: '[aria-label="相談への答え"] >> nth=-1', z: 1.45, hold: 1800 },
      { say: '「ここで答えと行動を」を押すと', tap: DECIDE },
      { say: '自分のメモをもとに、答えが返ってくる', waitFor: ANSWER_DONE, timeout: 40000, zoom: '[aria-label="相談への答え"] >> nth=-1', z: 1.45, hold: 2200 },
      { scrollTo: EVIDENCE, block: 'center', hold: 600 },
      { say: 'どの本の、どのメモから答えたかも見られる', tap: EVIDENCE, hold: 400 },
      { scrollBy: 260, hold: 400 },
      { zoom: 'details[open] >> nth=-1', z: 1.5, hold: 2600 },
      { say: '明日やることを 1 つ、「行動」に入れておける', scrollTo: 'button:has-text("行動に追加")', block: 'center', hold: 600 },
      { tap: 'button:has-text("行動に追加")', hold: 1200 },
      { say: 'これからは、困った日に、読んだ本に聞ける', hold: 2400 },
      { say: '無料プランで、今日から試せます', hold: 2200 }, // 入手への道（SNS 戦略 §3-2 の 4・2026-11-22 オーナー「目的はダウンロード」）
    ],
  },
  {
    name: 'memo-to-consult',
    pillar: '本と会話',
    title: '読みながら残した一行が、\nあとで相談の根拠になる',
    url: '/',
    steps: [
      { say: '読みながら、一行だけ残す', hold: 600 },
      { tap: '.lvg-page button:has-text("メモを書く") >> nth=0' },
      { type: ['textarea[aria-label="メモ本文"]', 'よいマネージャーは答えを渡さず、質問で考えてもらう。'] },
      { tap: '[role=dialog] button:text-is("保存")', hold: 1400 },
      { tap: '[role=status] button[aria-label="閉じる"]', optional: true, timeout: 2000, hold: 300 }, // 保存の知らせが入力欄に重なるので閉じる
      { say: '数週間後、仕事で迷ったら' },
      { tap: nav('相談') },
      { type: [ASK, '部下が自分で考えて動くようにしたい'] },
      { say: 'さっきの一行から答える', tap: SEND, eval: CLOSE_KB },
      { waitFor: CHIPS, timeout: 30000, hold: 1200 },
      { tap: DECIDE },
      { waitFor: ANSWER_DONE, timeout: 40000, hold: 800 },
      { scrollTo: EVIDENCE, block: 'center' },
      { say: '書いた本とメモが、根拠に並ぶ', tap: EVIDENCE, hold: 600 },
      { scrollBy: 260, hold: 3000 },
    ],
  },
  {
    // 1 冊に相談 → 本の語り口の答え（名前の行に「本の語り口で・AI」）→ 根拠の本とページ。
    // 実在の著者名は映さない（AUTHOR_REDACT で書名に置きかわる）。「著者と話せる」とは字幕でも言わない（marketing-master-plan §0）。
    name: 'consult-book',
    pillar: '本と会話',
    title: '読んだ本と、\n会話しよう。',
    url: '/',
    steps: [
      { say: '前に読んだ 1 冊を開いて', hold: 500 },
      { tap: 'button:has-text("すべての本")' },
      { tap: '.lvg-page button:has-text("1兆ドルコーチ")', hold: 900 },
      { scrollTo: 'button:has-text("この本に相談する")', block: 'center', hold: 400 },
      { say: '「この本に相談する」', tap: 'button:has-text("この本に相談する")', hold: 600 },
      { type: [ASK, '1on1 で、部下が本音を話してくれません'] },
      { say: '自分のメモをもとに、本の語り口で', tap: SEND, eval: CLOSE_KB },
      { waitFor: CHIPS, timeout: 30000, hold: 2400 },
      { say: '聞き返しに答えて、行動まで決める', tap: DECIDE },
      { waitFor: ANSWER_DONE, timeout: 40000, hold: 1400 },
      { scrollTo: EVIDENCE, block: 'center' },
      { say: '根拠は、自分が残したメモとページ', tap: EVIDENCE, hold: 600 },
      { scrollBy: 240, hold: 3000 },
    ],
  },
  {
    // 時間を決めて読む → 読みながら一行 → 時間になったら「今日 N 分 読みました」。
    // 30 分はアプリの時計を進めて作る（fastForward・本物の 30 分は待てない）。
    name: 'focus-mode',
    pillar: '習慣',
    title: 'スマホで 1 日が終わっていた\n↓\n1 日 15 分、\n本だけの画面で読む',
    problem: 'problemPhone',
    url: '/',
    steps: [
      { say: '読まなきゃ、と思いながらスマホを触っていた', hold: 900, intro: true },
      { say: DEFINITION, hold: 1400 },
      { say: '「読む」を押して、読む時間を決める', tap: '.lvg-page button:has-text("読む") >> nth=1', hold: 700 }, // 『数値化の鬼』（後半の &focus=done と同じ本）
      { say: 'まず 15 分だけ', tap: '[role=dialog] button[role=radio][aria-label="15 分"]', hold: 600 },
      { tap: '[role=dialog] button[data-focus-start]', hold: 1800 },
      { say: '画面には、本と残り時間だけ', hold: 1600 },
      { say: '心に残った一文は、その場でメモ', tap: 'button[aria-label="メモを書く"]', hold: 400 }, // 読み上げの名前（見える名前は「メモ」）
      { type: ['textarea[aria-label="メモ本文"]', '数字にすると、言い訳がなくなる'] },
      { tap: '[role=dialog] button:text-is("保存")', hold: 1400 },
      { say: '15 分後', fastForward: '15:00', waitFor: 'button:text-is("おわる")', hold: 1800 },
      { tap: 'button:text-is("おわる")', hold: 600 },
      { say: 'これからは、1 日 15 分。読んだ時間も残る', zoom: '[role="status"][aria-label^="今日"]', z: 1.35, hold: 2800 },
      { say: '無料プランで、今日から試せます', hold: 2200 }, // 入手への道（SNS 戦略 §3-2 の 4・2026-11-22 オーナー「目的はダウンロード」）
    ],
  },
  {
    // 記録の「読書の時間」と「分野」→ まだ本がない分野から AI 選書へ（送らない）。
    name: 'record-fields',
    pillar: '客観視',
    title: '自分の読書を、\n客観的に見る',
    url: '/',
    steps: [
      { tap: nav('振り返り') },
      { tap: 'button[role=tab]:has-text("記録")', hold: 0 },
      { waitFor: '[data-reading-time]', timeout: 30000, hold: 300 },
      { say: 'どんな本に、どれくらい時間を使ったか', scrollTo: '[data-reading-time]', block: 'start', hold: 2400 },
      { say: '分野ごとに見ると、手薄なところも分かる', scrollTo: '[data-book-fields-record]', block: 'start', hold: 2000 },
      { scrollTo: '[data-empty-fields] >> nth=0', block: 'center', hold: 1400 },
      { say: 'まだ本がない分野から、次の 1 冊を探す', tap: '[data-empty-fields] button >> nth=0', hold: 300 },
      { waitFor: ':text("次に読む本を探す")', timeout: 30000, hold: 3000 },
    ],
  },
  {
    // 🔍 AI 選書（2026-12-02 作り直し・note 6「AI 選書」の日＝12/4）: 悩み → orime とは → 聞き取り → 受け取り方 → 実在の本と読む順番 → これからは → 無料。
    // 2026-11-25 から無料プランでも使える（AI 選書の答え 1 回 約 20 トークン）。すすめるのは書店で確かめた本だけ＝字幕でも言う。
    name: 'advisor-pick',
    pillar: '客観視',
    title: '本選びで、また外した\n↓\n悩みを書くと、\n次の 1 冊が決まる',
    problem: 'problemWhichBook',
    url: '/',
    steps: [
      { say: '平台で買った本、3 ページで閉じた', hold: 900, intro: true },
      { say: 'いま読むべき 1 冊が、分からない', hold: 900, intro: true },
      { say: DEFINITION, hold: 1400 },
      { say: '悩みから、次の 1 冊も選べる', tap: nav('相談') },
      { tap: 'button[role=tab]:has-text("AI 選書")', hold: 500 },
      { say: '仕事の悩みを、そのまま書く', type: ['textarea[aria-label="AI 選書への相談内容"]', '仕事が回らず、いつも時間が足りません'] },
      { tap: 'button[aria-label="本を探す"]' },
      { say: 'AI が、話を聞き返してくれる', waitFor: '[aria-label^="答えの候補"] button', timeout: 30000, hold: 1400 },
      { tap: '[aria-label^="答えの候補"] button:has-text("大事なことほど後回しになる")', hold: 600 },
      { tap: 'button[aria-label="答える"]' },
      { waitFor: '[aria-label^="答えの候補"] button:has-text("夕方に自分の仕事を進めたい")', timeout: 30000, hold: 900 },
      { tap: '[aria-label^="答えの候補"] button:has-text("夕方に自分の仕事を進めたい")', hold: 500 },
      { tap: 'button[aria-label="答える"]' },
      { say: '受け取った悩みを、確かめてから', waitFor: 'button:has-text("合っている")', timeout: 30000, hold: 1800 },
      { tap: 'button:has-text("合っている")' },
      { say: 'すすめるのは、書店で確かめた本だけ', waitFor: 'button:has-text("読みたいに追加")', timeout: 40000, scrollTo: 'button:has-text("読みたいに追加") >> nth=0', block: 'center', hold: 300 },
      { zoom: 'button:has-text("読みたいに追加") >> nth=0', z: 1.35, hold: 2400 },
      { say: '読む順番まで分かる', scrollTo: ':text("読む順番")', block: 'start', optional: true, hold: 2200 },
      { scrollTo: 'button:has-text("読みたいに追加") >> nth=0', block: 'center', hold: 500 },
      { say: 'これからは、次に読む 1 冊で迷わない', tap: 'button:has-text("読みたいに追加") >> nth=0' },
      { waitFor: 'button:has-text("追加済み・開く")', timeout: 20000, hold: 2400 },
      { say: '無料プランで、今日から試せます', hold: 2200 },
    ],
  },
  {
    // 🔁 振り返り（2026-12-02・note 5「振り返り」の日＝12/3）: 忘れていた → orime とは → 思い出しカード → 先に思い出す → メモを見る → 覚えた → これからは → 無料。
    // 連続日数・バッジは無い（字幕でも言わない＝反ゲーミフィケーション）。
    name: 'recall-cards',
    pillar: '記憶',
    title: '半年前に読んだ本、覚えていない\n↓\n忘れかけた頃に、\n自分のメモが戻ってくる',
    problem: 'problemForget',
    url: '/',
    steps: [
      { say: '半年前に読んだ本、何が書いてあったっけ', hold: 900, intro: true },
      { say: '線を引いたのに、読み返さないまま', hold: 900, intro: true },
      { say: DEFINITION, hold: 1400 },
      { say: '読み返す画面を開くと', tap: nav('振り返り') },
      { tap: 'button[role=tab]:has-text("メモ")', hold: 600 },
      { say: '前に書いたメモが、1 枚のカードで戻ってくる', waitFor: '[data-recall-cue]', timeout: 20000, scrollTo: '[data-recall-cue]', block: 'center', hold: 400 },
      { say: 'まず、どんな一行だったか、自分で思い出す', zoom: '[data-recall-cue]', z: 1.5, hold: 2400 },
      { say: '「メモを見る」で、答え合わせ', tap: 'button:has-text("メモを見る")', hold: 400 },
      { zoom: 'button:has-text("覚えた")', z: 1.4, hold: 2400 },
      { say: '覚えていたら「覚えた」。次は、もっとあとに出てくる', tap: 'button:has-text("覚えた")', hold: 2000 },
      { say: 'これからは、読んだ本を忘れにくくなる', hold: 2400 },
      { say: '無料プランで、今日から試せます', hold: 2200 },
    ],
  },
  {
    // 📚 本棚の写真から追加（2026-11-22・SNS 戦略 §3-3 の 1 週目）: 本を追加 → 本棚を撮る → 読み取った本を確かめて → まとめて本棚へ。
    name: 'shelf-scan',
    pillar: '本と会話',
    title: '本棚の記録、3 冊で止まっていた\n↓\n1 枚撮って、\nまとめて本棚へ',
    problem: 'problemShelf',
    url: '/',
    steps: [
      { say: '家の本棚、アプリに 1 冊ずつ入れるのは大変', hold: 900, intro: true },
      { say: DEFINITION, hold: 1400 },
      { say: 'まずは、家の本棚を写真で撮る', tap: 'button:has-text("本を追加") >> nth=0', hold: 900 },
      { say: '「本棚の写真から追加」を選んで', tap: 'button:has-text("本棚の写真から追加")', hold: 900 },
      { upload: ['[role=dialog] input[type=file]', 'scripts/fixtures/share-photo.jpg'] },
      { say: 'AI が写真から本を読み取って、確かめる', waitFor: 'button:has-text("冊を本棚に入れる")', timeout: 40000, hold: 2200 },
      { say: '入れる本を選んで', scrollBy: 320, hold: 1600 },
      { say: 'これからは、1 枚撮るだけで本棚がそろう', tap: 'button:has-text("冊を本棚に入れる")', hold: 2000 },
      { say: 'あとは、読みながらメモを残していくだけ', hold: 1600 },
      { say: '無料プランで、今日から試せます', hold: 2200 }, // 入手への道（SNS 戦略 §3-2 の 4・2026-11-22 オーナー「目的はダウンロード」）
    ],
  },
  {
    // 🧭 目標とロードマップ（2026-11-22・SNS 戦略 §3-3 の 1 週目・入口 A「成長したい」）: 目標 → 「達成するには？」→ 道のり → 読む本。
    name: 'goal-roadmap',
    pillar: '成果',
    title: '何から読めばいいか、分からない\n↓\n1 年後から逆算した、\n読む順番',
    problem: 'problemWhichBook',
    url: '/?goals=noroadmap',
    steps: [
      { say: '成長したい。でも、何から読めばいい？', hold: 900, intro: true },
      { say: DEFINITION, hold: 1400 },
      { say: '目標から、読む本を決めることもできる', tap: nav('振り返り') },
      { tap: 'button[role=tab]:has-text("行動")', hold: 600 },
      { say: 'まず、1 年後の目標を書く', tap: 'button.goal-entry', hold: 1600 },
      { say: 'ボタンを押して', tap: '.goal-screen button:has-text("ロードマップをつくる") >> nth=0' },
      { say: 'AI の質問に 1 つ答えると', waitFor: 'button.goal-chip', timeout: 30000, hold: 900 },
      { tap: 'button.goal-chip >> nth=0', hold: 600 },
      { tap: 'button:has-text("このくらいでつくる")' },
      { say: '1 年後までの道のりができる', waitFor: '#rm-road', timeout: 40000, hold: 1200 },
      { say: '道のりに合わせて、読む本も並ぶ', scrollTo: '#rm-road', block: 'start', hold: 400 },
      { zoom: '#rm-road', z: 1.4, hold: 2400 },
      { say: 'これからは、今月読む 1 冊が決まっている', scrollBy: 420, hold: 2600 },
      { say: '無料プランで、今日から試せます', hold: 2200 }, // 入手への道（SNS 戦略 §3-2 の 4・2026-11-22 オーナー「目的はダウンロード」）
    ],
  },
  {
    name: 'share-magazine',
    pillar: '発信',
    title: '心に残った一文を、\n雑誌の 1 ページに',
    url: '/',
    steps: [
      { say: '読み終えた本から', hold: 400 },
      { tap: 'button:has-text("すべての本")' },
      { tap: '.lvg-page button:has-text("イシューからはじめよ")', hold: 900 },
      { tap: 'button[aria-label="その他の操作"]' },
      { say: '「写真で共有」を押して', tap: '[role=menu] [role=menuitem]:has-text("写真で共有")', hold: 900 },
      { upload: ['[role=dialog] input[type=file]', 'scripts/fixtures/share-photo.jpg'], optional: true },
      { tap: '[role=dialog] button:has-text("写真から選ぶ")', optional: true, hold: 300 },
      { upload: ['[role=dialog] input[type=file]', 'scripts/fixtures/share-photo.jpg'], optional: true, hold: 1500 },
      { say: '自分の言葉が、1 枚の画像に', tap: '[role=dialog] [role=radiogroup][aria-label="見せ方"] [role=radio]:has-text("雑誌")', hold: 2400 },
      { say: '形は投稿とストーリーから', tap: '[role=dialog] [role=radio][aria-label="ストーリー（9:16）"]', optional: true, hold: 2600 },
    ],
  },
];
