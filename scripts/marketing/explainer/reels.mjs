// 🎬 動くイラストの動画（explainer）の台本。
//
// 参考（2026-10-16 オーナーの見本）: 白い地に太字の箱・上に「〇〇 3選」と 1 2 3 の番号・線の絵が描かれていく縦の動画。
// アプリの画面は映さない（新しい読書のあり方を伝える回）。画面を映さないので「画面は見本です。…」の注記は要らない。
// 言葉は CLAUDE.md の GLOSSARY と company/brand-guardrails.md（`npm run mkt:explainer -- --check` と reels.test.js が確かめる）。
//
// 1 本 = { name, title（ファイル用）, caption（説明欄の下書き）, hashtags, scenes }
// scene = { sec（長さ）, items }。items は出る順に:
//   { type: 'tabs', label, active }               上の帯（「〇〇 3選」と 1 2 3・active の番号が塗られる）
//   { type: 'box', text, y, x?, size?, at }       濃い箱に白い太字（左から開く）
//   { type: 'text', text, y, x?, size?, at }      太字の文（下から出る）
//   { type: 'art', name, x, y, w, at, dur? }      線の絵（art.mjs）が描かれていく
//   { type: 'sub', text, y, at }                  栗色の小さめの一行
//   { type: 'shot', name, x, y, w, at, caption? } 本物のアプリの画面の切り抜き（shots/<name>.png・下に「画面は見本です。…」・本の表紙が映るときは caption に COVER_NOTE）
//   { type: 'end' }                               終わりのカード（ロゴ・「読んだ本と、会話しよう。」・App Store）
// 座標は 1080×1920。Instagram の画面の上（〜240）・下（1400〜）・右端（940〜）は字や印が重なるので、大事なものを置かない。

import { DEFINITION } from '../clarity.mjs';

// orime とは何か（どの動画も同じ一言・2026-11-22 オーナー「初めて知る人でも分かるように」）
const DEFINE_SCENE = {
  sec: 4.8,
  say: `${DEFINITION}。`,
  items: [
    { type: 'text', text: 'orime は', y: 300, size: 80, at: 0.1 },
    { type: 'box', text: '読んだ本のメモから', y: 430, size: 96, at: 0.4 },
    { type: 'text', text: '答えてくれる読書アプリ', y: 580, size: 84, at: 0.8 },
    { type: 'art', name: 'personBook', x: 400, y: 760, w: 260, at: 1.2, dur: 1.4 },
  ],
};

// 本物のアプリの画面を 1 場面（2026-12-01 金魚の読み手「答えてくれる場面に実際の画面が無い＝本当にできるのか分からない」）。
//   切り抜きは capture-shots.mjs がお試しモードから撮る（shots/*.png）。画面の下に「画面は見本です。…」を一緒に出す（shot の note）。
const ANSWER_SHOT_SCENE = {
  sec: 5.6,
  say: '困った日に相談すると、自分のメモから、明日やることが返ってきます。',
  items: [
    { type: 'box', text: '困った日に相談すると', y: 280, size: 84, at: 0.1 },
    { type: 'shot', name: 'consult-answer', x: 190, y: 470, w: 700, at: 0.5 },
  ],
};

// 本の表紙が映る画面の注記（オーナーの決まり: 表紙が映るときは必ず）
const COVER_NOTE = '画面は見本です。本の著者・出版社とは関係ありません。';
// 線の型の終わり 2 場面（どの動画も同じ）
const LINE_FREE = { sec: 3.2, items: [{ type: 'ori', pose: 'normal', y: 500, w: 400, at: 0 }, { type: 'center', text: '無料プランで、\n今日から試せます。', y: 860, size: 80, at: 0.1 }] };
const LINE_END = { sec: 3.4, items: [{ type: 'end' }] };
// 💬 会話の場面（2026-12-03 オーナー「一行が返ってくるじゃなく、ほんとに会話して答えが見つかる」→「今日からの動画もこの方向で」）。
//   自分の悩み → 相手（あなたの本棚・AI 選書 など）が聞き返す → 自分が答える → 明日の一歩。下に「画面は見本です。答えは AI …」。
const BOOK_CHAT_NOTE = '画面は見本です。答えは AI によるもので、著者本人の言葉ではありません。本の著者・出版社とは関係ありません。';
//   book（表紙の名前）を渡すと、読み終えた本と話す見た目（表紙・『書名』と話す・読了）。
const lineChat = ({ when, label, book, books, photo, msgs, say, sec }) => ({
  sec,
  say,
  items: book || books
    ? [ // 読み終えた本と話す: 時刻は見出しの下に（上の小さな字を 1 つ減らす）
      ...(photo ? [{ type: 'photo', name: photo, mode: 'back', at: 0 }] : []), // 場面の写真（photos.mjs・無ければ出さない）
      { type: 'chat', y: 254, book, books, sub: when, msgs },
      { type: 'note', text: BOOK_CHAT_NOTE, y: 1366, size: 24, at: 0.4 },
    ]
    : [
      { type: 'eyebrow', text: when, y: 270, at: 0 },
      { type: 'chat', y: 340, label, msgs },
      { type: 'note', text: '画面は見本です。答えは AI によるものです。', y: 1396, size: 28, at: 0.4 },
    ],
});
// 冒頭の困っていること: 線の絵（大きく）＋小さな時刻＋真ん中の 1 文。1 コマ目から字が出ている（at 0）。
const lineHook = (art, when, text) => ({
  sec: 3.8,
  items: [
    { type: 'art', name: art, x: 220, y: 300, w: 640, at: 0, dur: 0.7 },
    { type: 'eyebrow', text: when, y: 1000, at: 0 },
    { type: 'center', text, y: 1060, size: 78, at: 0 },
  ],
});

// ── 2026-12-02 今週（12/2〜12/6）の 5 本を「線の型」で作り直した（オーナー「根本的にもっといい感じにできない？」）。
//   @plainwalk_app の型（小さな時刻で日が進む・真ん中に 1 文・切るだけ）に、本物の画面を大きく読める切り抜き／iPhone の枠で。
//   順は 困っていること → orime とは → 使い方（画面）→ これからは → 無料プラン（clarity.mjs）。その日の note と同じ話。
export const LINE_REELS = [
  // ── 2026-12-02 夜 オーナー「動画に面白みがない。再生数・リピート数を増やしたい」で作り直した。
  //   ① 冒頭の 1 秒で「あるある」か「問い（クイズ）」＝指が止まる ② 笑える段の積み上げ（月曜・水曜・金曜…）と落ちの 1 語（box/stamp）
  //   ③ 最後に冒頭への「回収」（金曜・帯・47 冊・21:15）＝もう 1 回見たくなる ④ クイズは答えを中盤まで出さない＝見返す・コメントする。
  //   順（困っていること → orime とは → 使い方 → これからは → 無料）と言葉の決まりは前のまま（clarity.mjs・reels.test.js）。
  {
    name: 'line-action',
    style: 'line',
    title: 'いい本を読んだ月曜、金曜には次の本を買っている',
    caption: [
      'いい本を読んだ日の夜は、明日から変わる気がする。',
      '月曜、変わらない。水曜、忘れる。金曜、次の本を買う。',
      '',
      'orime は、読んだ本のメモから答えてくれる読書アプリ。',
      '困った日に相談すると、前に残したメモをもとに聞き返してくれて、話すうちに「明日からできる一歩」が 1 つ決まります。押すだけで、明日やることに入ります。',
      '',
      'あなたは何曜日で止まりますか？',
      '無料プラン（ずっと無料）で試せます。プロフィールのリンクから。',
      '画面は見本です。答えは AI によるもので、著者本人の言葉ではありません。本の著者・出版社とは関係ありません。',
    ].join('\n'),
    hashtags: ['#読書あるある', '#ビジネス書', '#読書術', '#仕事術', '#orime'],
    scenes: [
      {
        sec: 2.6,
        items: [
          { type: 'photo', name: 'night-bed', mode: 'top', h: 740, at: 0, fallback: { type: 'ori', pose: 'hero', y: 290, w: 460, at: 0 } },
          { type: 'eyebrow', text: '日曜 23:40', y: 760, at: 0 },
          { type: 'center', text: 'いい本を読んだ。\n明日から、変わる。', y: 820, size: 84, at: 0 },
        ],
      },
      {
        sec: 4.6,
        say: '月曜、変わらない。水曜、忘れる。金曜、次の本を買う。',
        items: [
          { type: 'text', text: '月曜　変わらない', x: 120, y: 420, size: 76, at: 0 },
          { type: 'text', text: '水曜　内容を忘れる', x: 120, y: 600, size: 76, at: 1.1 },
          { type: 'box', text: '金曜　次の本を買う', x: 110, y: 790, size: 82, at: 2.2 },
        ],
      },
      {
        sec: 4.6,
        say: `${DEFINITION}。読んだ本が、明日の一歩になる。`,
        items: [
          { type: 'center', text: '読んだ本が、\n明日の一歩になるなら？', y: 560, size: 80, at: 0 },
          { type: 'note', text: `${DEFINITION}。`, y: 900, size: 38, at: 0.3 },
        ],
      },
      lineChat({
        when: '月曜 22:10',
        photo: 'desk-night',
        books: ['1兆ドルコーチ', 'HIGH OUTPUT MANAGEMENT', 'エッセンシャル思考'],
        sec: 9.8,
        say: '任せた仕事、結局自分でやってしまう。読み終えた日のメモに、任せたら口を出さない。いちばん不安なのは、どこですか？ 納期に間に合うか。なら、途中で見る日を 1 回だけ先に決めて。',
        msgs: [
          { who: 'me', text: '任せた仕事、\n結局自分でやってしまう', at: 0.2 },
          { who: 'book', book: '1兆ドルコーチ', text: '読み終えた日のメモに\n「任せたら、口を出さない」。', at: 1.4 },
          { who: 'book', book: 'HIGH OUTPUT MANAGEMENT', text: 'いちばん不安なのは、\nどこですか？', at: 2.8 },
          { who: 'me', text: '納期に間に合うか', at: 4.2 },
          { who: 'books', text: 'なら、途中で見る日を\n1 回だけ先に決めて。', at: 5.0 },
        ],
      }),
      {
        // 2026-12-03 止めた切り抜き → 本物のアプリの動き（押す → 知らせ → 振り返りの「行動」に入っている・capture-clips.mjs）
        sec: 4.8,
        items: [
          { type: 'center', text: 'その一歩は、押すだけで\n明日やることに入る。', y: 262, size: 54, at: 0 },
          { type: 'clip', name: 'add-action', y: 432, w: 420, at: 0.1 },
          { type: 'note', text: '画面は見本です。答えは AI によるものです。', y: 1396, size: 24, at: 0.3 },
        ],
      },
      {
        sec: 3.6,
        items: [
          { type: 'ori', pose: 'idea', y: 250, w: 310, at: 0.2 },
          { type: 'eyebrow', text: '金曜', y: 560, at: 0 },
          { type: 'center', text: 'これからは、\n金曜に、\nちゃんと変わってる。', y: 620, size: 76, at: 0 },
        ],
      },
      LINE_FREE,
      LINE_END,
    ],
  },
  {
    name: 'line-recall',
    style: 'line',
    title: 'この一文、どの本？ 3 秒で思い出せますか',
    caption: [
      'この一文、どの本か分かりますか？（答えは動画の中盤で）',
      '半年前の僕のメモです。書いた本人も、思い出せませんでした。',
      '',
      'orime は、読んだ本のメモから答えてくれる読書アプリ。',
      '書いた一行が、忘れかけた頃に 1 枚のカードで戻ってきます。困った日に相談すると、その一行をもとに聞き返してくれて、話すうちに答えが見つかります。',
      '',
      '何秒で当てられたか、コメントで教えてください。',
      '無料プラン（ずっと無料）で試せます。プロフィールのリンクから。',
      '画面は見本です。本の著者・出版社とは関係ありません。',
    ].join('\n'),
    hashtags: ['#読書クイズ', '#読書記録', '#ビジネス書', '#学び直し', '#orime'],
    scenes: [
      {
        sec: 3.0,
        say: 'この一文、どの本でしょう。',
        items: [
          { type: 'eyebrow', text: '半年前の僕のメモ', y: 380, at: 0 },
          { type: 'stamp', text: '「読書は投資。」', y: 520, size: 120, at: 0 },
          { type: 'center', text: 'この一文、どの本？', y: 820, size: 76, at: 0.2 },
        ],
      },
      {
        sec: 3.2,
        items: [
          { type: 'eyebrow', text: '3 秒で思い出して', y: 380, at: 0 },
          { type: 'count', from: 3, to: 1, dur: 2.6, y: 520, size: 300, at: 0 },
          { type: 'photo', name: 'memo-desk', mode: 'bottom', y: 900, at: 0, fallback: { type: 'ori', pose: 'think', y: 960, w: 340, at: 0.3 } },
        ],
      },
      {
        sec: 4.6,
        say: '答えは、レバレッジ・リーディング。書いた僕も、忘れていました。',
        items: [
          { type: 'box', text: '答え', x: 100, y: 330, size: 72, at: 0 },
          { type: 'clip', name: 'recall-flip', frame: 'card', x: 64, y: 470, w: 896, at: 0.1, caption: COVER_NOTE }, // 2026-12-03 めくる動き
          { type: 'center', text: '書いた僕も、\n忘れていました。', y: 1190, size: 62, at: 0.6 },
        ],
      },
      {
        sec: 5.0,
        say: `${DEFINITION}。忘れかけた頃に、自分の一行が戻ってくる。`,
        items: [
          { type: 'art', name: 'memoStack', x: 360, y: 330, w: 360, at: 0, dur: 0.7 },
          { type: 'center', text: '忘れかけた頃に、\n自分の一行が戻ってくる。', y: 760, size: 72, at: 0 },
          { type: 'note', text: `${DEFINITION}。`, y: 1040, size: 38, at: 0.3 },
        ],
      },
      lineChat({
        when: '翌週、会議の前夜',
        photo: 'conference-eve',
        books: ['レバレッジ・リーディング', '数値化の鬼', '人を動かす'],
        sec: 10.2,
        say: '研修の予算、削られそう。どう話せばいい？ 読み終えた日のメモに、読書は投資。削られて困るのは、誰ですか？ 入ったばかりの新人。なら、新人 1 人に月 1 冊、と数字で話してみては。',
        msgs: [
          { who: 'me', text: '研修の予算、削られそう。\nどう話せばいい？', at: 0.2 },
          { who: 'book', book: 'レバレッジ・リーディング', text: '読み終えた日のメモに\n「読書は投資。」', at: 1.4 },
          { who: 'book', book: '数値化の鬼', text: '削られて困るのは、\n誰ですか？', at: 2.8 },
          { who: 'me', text: '入ったばかりの新人', at: 4.2 },
          { who: 'books', text: '「新人 1 人に、月 1 冊」と\n数字で話してみては。', at: 5.0 },
        ],
      }),
      {
        sec: 3.6,
        items: [
          { type: 'ori', pose: 'idea', y: 300, w: 340, at: 0.2 },
          { type: 'center', text: 'これからは、\n思い出した一行が、\n会議で使える。', y: 700, size: 80, at: 0 },
        ],
      },
      LINE_FREE,
      LINE_END,
    ],
  },
  {
    name: 'line-advisor',
    style: 'line',
    title: '本の選び方、正直こう。そして読まない',
    caption: [
      '本の選び方、正直こうでした。',
      '表紙がかっこいい、買う。帯がすごい、買う。平台にある、買う。そして、読まない。',
      '',
      'orime は、読んだ本のメモから答えてくれる読書アプリ。',
      '仕事の悩みをそのまま書くと、AI が 1 つずつ聞き返して、あなたの言葉から次の 1 冊をすすめます。すすめるのは、書店で確かめた実在する本だけ。',
      '',
      'あなたはどれで買いますか？',
      '無料プラン（ずっと無料）で試せます。プロフィールのリンクから。',
      '画面は見本です。答えは AI によるものです。本の著者・出版社とは関係ありません。',
    ].join('\n'),
    hashtags: ['#読書あるある', '#ビジネス書', '#本選び', '#仕事術', '#orime'],
    scenes: [
      {
        sec: 2.4,
        items: [
          { type: 'photo', name: 'bookstore-table', mode: 'bottom', y: 960, at: 0 },
          { type: 'eyebrow', text: '書店で', y: 640, at: 0 },
          { type: 'center', text: '本の選び方、\n正直こう。', y: 700, size: 92, at: 0 },
        ],
      },
      {
        sec: 5.4,
        say: '表紙がかっこいい、買う。帯がすごい、買う。平台にある、買う。そして、読まない。',
        items: [
          { type: 'text', text: '表紙がかっこいい → 買う', x: 100, y: 380, size: 66, at: 0 },
          { type: 'text', text: '帯がすごい → 買う', x: 100, y: 540, size: 66, at: 1.0 },
          { type: 'text', text: '平台にある → 買う', x: 100, y: 700, size: 66, at: 2.0 },
          { type: 'stamp', text: 'そして、\n読まない。', y: 880, size: 110, at: 3.1 },
          { type: 'ori', pose: 'sleep', y: 1165, w: 305, at: 3.5 },
        ],
      },
      {
        sec: 4.6,
        say: `${DEFINITION}。悩みから、次の 1 冊を選ぶ。`,
        items: [
          { type: 'center', text: '悩みから、\n次の 1 冊を選べたら？', y: 560, size: 80, at: 0 },
          { type: 'note', text: `${DEFINITION}。`, y: 900, size: 38, at: 0.3 },
        ],
      },
      lineChat({
        when: '悩みを書くと',
        label: 'AI 選書',
        sec: 9.2,
        say: '会議で、いつも意見を言えない。言えないのは、どんな会議のときですか？ 上の人がいる会議。なら、角を立てずに反対を伝える本から、1 冊。',
        msgs: [
          { who: 'me', text: '会議で、いつも\n意見を言えない', at: 0.2 },
          { who: 'book', text: '言えないのは、\nどんな会議のときですか？', at: 1.4 },
          { who: 'me', text: '上の人がいる会議', at: 3.2 },
          { who: 'book', text: 'なら、角を立てずに\n反対を伝える本から、1 冊。', at: 4.2, label: false },
        ],
      }),
      {
        sec: 5.4,
        items: [
          { type: 'center', text: 'あなたの言葉から、\n次の 1 冊。', y: 262, size: 56, at: 0 },
          { type: 'clip', name: 'advisor-rec', y: 420, w: 410, at: 0.1, rate: 1.25 }, // 2026-12-03 「合っている」→ 確かめる間 → 本のカード
          { type: 'note', text: COVER_NOTE, y: 1396, size: 24, at: 0.3 },
        ],
      },
      {
        sec: 3.6,
        items: [
          { type: 'ori', pose: 'idea', y: 300, w: 340, at: 0.2 },
          { type: 'center', text: 'これからは、\n帯じゃなく、\n悩みで選ぶ。', y: 700, size: 80, at: 0 },
        ],
      },
      LINE_FREE,
      LINE_END,
    ],
  },
  {
    name: 'line-goal',
    style: 'line',
    title: '積読 47 冊、どれから読む？',
    caption: [
      '積読、気づけば 47 冊。どれから読めばいいか、決められない。',
      '',
      'orime は、読んだ本のメモから答えてくれる読書アプリ。',
      '1 年後の目標を一行書くと、「達成するには？」と聞き返してくれて、答えるうちに、1 年後までの道のりと、そのために読む本が並びます。本は、書店で確かめた実在する本だけ。',
      '最後、47 冊が 1 冊になります。',
      '',
      'あなたの積読は何冊ですか？',
      '無料プラン（ずっと無料）で試せます。プロフィールのリンクから。',
      '画面は見本です。答えは AI によるものです。本の著者・出版社とは関係ありません。',
    ].join('\n'),
    hashtags: ['#積読', '#読書あるある', '#ビジネス書', '#目標設定', '#orime'],
    scenes: [
      {
        sec: 3.4,
        say: '積読、気づけばこの数。どれから読む？',
        items: [
          { type: 'eyebrow', text: '僕の積読', y: 360, at: 0 },
          { type: 'count', from: 3, to: 47, dur: 1.6, suffix: ' 冊', y: 460, size: 260, at: 0 },
          { type: 'center', text: 'どれから読む？', y: 860, size: 84, at: 0.8 },
          { type: 'photo', name: 'book-stack', mode: 'bottom', y: 940, at: 0, fallback: { type: 'ori', pose: 'think', y: 1000, w: 320, at: 1.0 } },
        ],
      },
      {
        sec: 5.4,
        say: `${DEFINITION}。1 年後の目標を、一行書くと。`,
        items: [
          { type: 'center', text: '1 年後の目標を、\n一行書くと', y: 360, size: 80, at: 0 },
          { type: 'sub', text: '「チームを任される\nリーダーになる」', y: 640, at: 0.4 },
          { type: 'note', text: `${DEFINITION}。`, y: 1000, size: 38, at: 0.4 },
          { type: 'ori', pose: 'goal', y: 1125, w: 420, at: 0.6 },
        ],
      },
      lineChat({
        when: '達成するには？',
        label: 'AI',
        sec: 8.6,
        say: 'リーダーになるために、いま足りないことは？ 人に任せること。全部、自分でやってしまう。なら、最初の 3 か月は、任せ方の本から。',
        msgs: [
          { who: 'book', text: 'リーダーになるために、\nいま足りないことは？', at: 0.2 },
          { who: 'me', text: '人に任せること。\n全部、自分でやってしまう', at: 2.0 },
          { who: 'book', text: 'なら、最初の 3 か月は、\n任せ方の本から。', at: 4.0, label: false },
        ],
      }),
      {
        sec: 5.6,
        items: [
          { type: 'center', text: '道のりと、\nそのために読む本が並ぶ。', y: 262, size: 56, at: 0 },
          { type: 'clip', name: 'goal-road', y: 420, w: 410, at: 0.1 }, // 2026-12-03 道のりをゆっくり下へ
          { type: 'note', text: COVER_NOTE, y: 1396, size: 24, at: 0.3 },
        ],
      },
      {
        sec: 4.2,
        items: [
          { type: 'count', from: 47, to: 1, dur: 1.6, suffix: ' 冊', y: 380, size: 260, at: 0 },
          { type: 'center', text: 'これからは、\n今月読む 1 冊が\n決まっている。', y: 760, size: 72, at: 0.6 },
          { type: 'ori', pose: 'idea', y: 1080, w: 300, at: 0.8 },
        ],
      },
      LINE_FREE,
      LINE_END,
    ],
  },
  {
    name: 'line-focus',
    style: 'line',
    title: '21:00 本を開く。22:40 まだスマホ',
    caption: [
      '21:00 本を開く。21:03 通知を見る。21:05 ちょっとだけ。22:40 まだスマホ。',
      '',
      'orime は、読んだ本のメモから答えてくれる読書アプリ。',
      '「読む」を押して、まず 15 分。画面には、本と残り時間だけ。終わったら、その場で一行メモ。',
      '',
      'あなたは何分で、スマホに手が伸びますか？',
      '無料プラン（ずっと無料）で試せます。プロフィールのリンクから。',
      '画面は見本です。本の著者・出版社とは関係ありません。',
    ].join('\n'),
    hashtags: ['#読書あるある', '#読書習慣', '#積読', '#ビジネス書', '#orime'],
    scenes: [
      {
        sec: 2.2,
        say: '21 時、本を開く。',
        items: [
          { type: 'photo', name: 'sunday-sofa', mode: 'bottom', y: 620, at: 0, fallback: { type: 'ori', pose: 'hero', y: 200, w: 400, at: 0 } },
          { type: 'eyebrow', text: '日曜', y: 420, at: 0 },
          { type: 'center', text: '21:00　本を開く。', y: 480, size: 88, at: 0 },
        ],
      },
      {
        sec: 5.2,
        say: '21 時 3 分、通知を見る。5 分、ちょっとだけ。22 時 40 分、まだスマホ。',
        items: [
          { type: 'photo', name: 'phone-night', mode: 'dark', at: 0 },
          { type: 'text', text: '21:03　通知を見る', x: 110, y: 400, size: 72, at: 0 },
          { type: 'text', text: '21:05　ちょっとだけ', x: 110, y: 570, size: 72, at: 1.1 },
          { type: 'box', text: '22:40　まだスマホ', x: 100, y: 760, size: 84, at: 2.3 },
        ],
      },
      {
        sec: 4.8,
        say: `${DEFINITION}。「読む」を押して、まず 15 分。`,
        items: [
          { type: 'art', name: 'clock', x: 390, y: 360, w: 300, at: 0, dur: 0.7 },
          { type: 'center', text: '「読む」を押して、\nまず 15 分。', y: 760, size: 80, at: 0 },
          { type: 'note', text: `${DEFINITION}。`, y: 1020, size: 38, at: 0.3 },
        ],
      },
      {
        sec: 4.6,
        items: [
          { type: 'center', text: '画面には、本と残り時間だけ。', y: 270, size: 56, at: 0 },
          { type: 'clip', name: 'focus-start', y: 380, w: 450, at: 0 }, // 2026-12-03 15 分 →「はじめる」→ 本と残り時間だけ
          { type: 'note', text: COVER_NOTE, y: 1400, at: 0.2 },
        ],
      },
      {
        sec: 4.4,
        items: [
          { type: 'center', text: '終わったら、その場で一行メモ。', y: 270, size: 56, at: 0 },
          { type: 'clip', name: 'focus-done', y: 380, w: 450, at: 0 }, // 2026-12-03 「おわる」を長押し → 今日読んだ時間
          { type: 'note', text: COVER_NOTE, y: 1400, at: 0.2 },
        ],
      },
      {
        sec: 3.6,
        say: 'これからは、21 時 15 分に、もう読み終えている。',
        items: [
          { type: 'ori', pose: 'idea', y: 250, w: 340, at: 0.2 },
          { type: 'eyebrow', text: '日曜', y: 600, at: 0 },
          { type: 'center', text: 'これからは、\n21:15 に、\nもう読み終えている。', y: 660, size: 72, at: 0 },
        ],
      },
      LINE_FREE,
      LINE_END,
    ],
  },
];

// 📣 広がる続きもの（2026-12-03 オーナー「広がる・拡散されるように徹底的に戦略を」・company/sns-spread-strategy-2026-12-03.md §5）
//   orime の使い方は入れない（最後まで見られる・もう一度見られる・送られることだけを狙う）。名前は最後のロゴだけ。
//   ① オリの積読あるある（日曜）② この言葉、どの本？（水曜）。頭と終わりの絵がつながる＝もう一度見る。
export const SPREAD_REELS = [
  {
    name: 'ori-tsundoku',
    style: 'line',
    title: '積読ができるまで',
    caption: [
      '買った日がいちばん読む気がある。',
      '',
      '積読、何冊ありますか？',
    ].join('\n'),
    hashtags: ['#積読', '#読書あるある', '#ビジネス書', '#本好き'],
    scenes: [
      {
        sec: 2.6,
        items: [
          { type: 'ori', pose: 'cheer', y: 300, w: 380, at: 0 },
          { type: 'center', text: '本を買った日が、\nいちばん\n読む気がある。', y: 700, size: 92, at: 0 },
        ],
      },
      {
        sec: 4.8,
        items: [
          { type: 'text', text: '1 日目　帯を読む', x: 120, y: 420, size: 76, at: 0 },
          { type: 'text', text: '3 日目　机の上', x: 120, y: 600, size: 76, at: 1.1 },
          { type: 'box', text: '1 か月後　本の下に、本', x: 110, y: 790, size: 78, at: 2.2 },
          { type: 'ori', pose: 'reading', y: 1080, w: 300, at: 0.4 },
        ],
      },
      {
        sec: 3.4,
        items: [
          { type: 'stamp', text: '積読、\n完成。', y: 560, size: 150, at: 0 },
          { type: 'ori', pose: 'sleep', y: 1000, w: 340, at: 0.5 },
        ],
      },
      {
        sec: 3.4,
        items: [
          { type: 'ori', pose: 'think', y: 330, w: 340, at: 0 },
          { type: 'center', text: '積読、\n何冊ありますか？', y: 760, size: 88, at: 0 },
        ],
      },
      { sec: 3.4, items: [{ type: 'end' }] },
    ],
  },
  // 📈 参考のリール（2026-12-03 オーナー「これ参考にしたい」・company/research/ref-reel-moshimo-2026-12-03.md）から:
  //   ①「もしも」の問い＋数え上がる数字で 1 秒目に止める ②手順は STEP の番号 ③下に話し手（オリ）④途中で 1 回だけ保存
  //   ⑤最後はコメントの言葉で DM（Instagram の仕組み＝company/sns-instagram-comment-dm-2026-12.md）。
  {
    // 2026-12-03 3 回目（オーナー「はじめての人でも分かるように、面白くついつい最後まで読んでしまう。それでいて意識高い人は気になってダウンロードしてしまう」）:
    //   ① 数字が気持ちよく増える（18 冊）→ ② 落とす（「中身、言えますか？」→「…出てこない。」）＝笑い・自分ごと
    //   → ③ 気づき「差がつくのは、読んだ量じゃなく、使えた量。」＝意識の高い人が止まる
    //   → ④ 困った夜の場面 → 本物の画面（自分の一行が戻る）→ 明日やることが決まる ⑤ orime とは（1 回だけ）→ 無料。
    name: 'moshimo-15min',
    style: 'line',
    title: 'もしも、毎日 15 分だけ本を読んだら？',
    caption: [
      'もしも、毎日 15 分だけ本を読んだら？',
      '1 年で 91 時間。1 冊 5 時間なら、18 冊ぶん（目安の計算です）。',
      '',
      'でも 1 年後、18 冊の中身を言えるかというと……。',
      '差がつくのは、読んだ量じゃなく、使えた量でした。',
      '',
      'orime は、読んだ本のメモから答えてくれる読書アプリ。困った日に聞くと、前に残したメモをもとに聞き返してくれて、話しているうちに答えが見つかります。',
      '無料プラン（ずっと無料）で試せます。プロフィールのリンクから。',
      '画面は見本です。答えは AI によるもので、著者本人の言葉ではありません。本の著者・出版社とは関係ありません。',
    ].join('\n'),
    hashtags: ['#読書習慣', '#ビジネス書', '#もしもシリーズ', '#読書'],
    scenes: [
      {
        sec: 2.8,
        items: [
          { type: 'eyebrow', text: 'もしも', y: 380, at: 0 },
          { type: 'stamp', text: '毎日 15 分、\n本を読んだら？', y: 460, size: 110, at: 0 },
          { type: 'photo', name: 'cafe-morning', mode: 'bottom', y: 820, at: 0, fallback: { type: 'ori', pose: 'think', y: 980, w: 340, at: 0.3 } },
        ],
      },
      {
        sec: 2.6,
        say: '1 年で、5475 分。',
        items: [
          { type: 'eyebrow', text: '1 年で', y: 420, at: 0 },
          { type: 'count', from: 15, to: 5475, dur: 1.8, suffix: ' 分', y: 520, size: 200, at: 0 },
        ],
      },
      {
        sec: 3.2,
        say: '91 時間。1 冊 5 時間なら、18 冊。',
        items: [
          { type: 'eyebrow', text: '91 時間。1 冊 5 時間なら', y: 400, at: 0 },
          { type: 'count', from: 0, to: 18, dur: 1.4, suffix: ' 冊', y: 500, size: 260, at: 0 },
          { type: 'note', text: '読む速さは人それぞれ。目安の計算です。', y: 900, size: 36, at: 0.5 },
        ],
      },
      {
        sec: 2.6,
        say: 'でも、1 年後。じゅうはっさつの中身、言えますか？',
        items: [
          { type: 'photo', name: 'shelf-dust', mode: 'bottom', y: 820, at: 0 },
          { type: 'eyebrow', text: 'でも、1 年後', y: 480, at: 0 },
          { type: 'center', text: '18 冊の中身、\n言えますか？', y: 540, size: 96, at: 0 },
        ],
      },
      {
        sec: 2.4,
        items: [
          { type: 'stamp', text: '……\n出てこない。', y: 480, size: 120, at: 0 },
          { type: 'ori', pose: 'sleep', y: 900, w: 340, at: 0.4 },
        ],
      },
      {
        sec: 3.4,
        say: '差は、読んだ量じゃなく、使えた量。',
        items: [
          { type: 'center', text: '差は、\n読んだ量じゃなく、', y: 480, size: 88, at: 0 },
          { type: 'box', text: '使えた量。', x: 300, y: 760, size: 110, at: 0.6 },
        ],
      },
      {
        // 2026-12-03 オーナー「一行が返ってくるじゃなく、ほんとに会話して答えが見つかる」＝聞く → 本棚が聞き返す → 答える → 一歩が決まる
        sec: 10.2,
        say: '部下の評価面談、何から話せばいい？ 読み終えた日のメモに、先に聞く。いちばん気になるのは、どんな人ですか？ 結果は出てるのに、元気がない。なら、最近どう？から。最初の 10 分は、聞くだけに。',
        items: [
          { type: 'photo', name: 'desk-night', mode: 'back', at: 0 },
          {
            type: 'chat', y: 254, books: ['7つの習慣', '嫌われる勇気', 'HIGH OUTPUT MANAGEMENT'], sub: '半年後、夜 23 時',
            msgs: [
              { who: 'me', text: '部下の評価面談、\n何から話せばいい？', at: 0.2 },
              { who: 'book', book: '7つの習慣', text: '読み終えた日のメモに\n「先に聞く」。', at: 1.4 },
              { who: 'book', book: '嫌われる勇気', text: 'いちばん気になるのは、\nどんな人ですか？', at: 2.8 },
              { who: 'me', text: '結果は出てるのに、元気がない', at: 4.2 },
              { who: 'books', text: 'なら「最近どう？」から。\n最初の 10 分は、聞くだけに。', at: 5.0 },
            ],
          },
          { type: 'note', text: BOOK_CHAT_NOTE, y: 1366, size: 24, at: 0.4 },
        ],
      },
      {
        sec: 3.2,
        say: `答えが、見つかった。${DEFINITION}。`,
        items: [
          { type: 'ori', pose: 'idea', y: 300, w: 320, at: 0 },
          { type: 'stamp', text: '答えが、\n見つかった。', y: 700, size: 120, at: 0.1 },
          { type: 'note', text: `${DEFINITION}。`, y: 1080, size: 36, at: 0.4 },
        ],
      },
      LINE_FREE,
      LINE_END,
    ],
  },
  {
    name: 'steps-1on1',
    style: 'line',
    title: '1on1 の前に読む一行',
    caption: [
      '1on1 で、何を話せばいいか分からない。',
      '',
      '前の日に、読んだ本に聞いてみると、一行と明日の使い方が返ってきます。3 つだけ。',
      '「1on1」とコメントすると、3 冊の一行と使い方をまとめたシートを DM で送ります。',
      '',
      '画面は見本です。答えは AI によるものです。一行は各書からの引用と要旨です。本の著者・出版社とは関係ありません。',
    ].join('\n'),
    hashtags: ['#1on1', '#マネジメント', '#ビジネス書', '#リーダー'],
    scenes: [
      {
        sec: 3.0,
        items: [
          { type: 'eyebrow', text: '明日、1on1', y: 380, at: 0 },
          { type: 'stamp', text: '何を話せば\nいいか分からない', y: 460, size: 100, at: 0 },
          { type: 'photo', name: 'meeting-room', mode: 'bottom', y: 820, at: 0, fallback: { type: 'ori', pose: 'think', y: 980, w: 340, at: 0.3 } },
        ],
      },
      {
        // 2026-12-03 オーナー「steps-1on1 も同じ会話の形にして」＝STEP ごとに、悩みを聞く → 本棚が一行と使い方で答える
        sec: 3.2,
        items: [
          { type: 'center', text: '前の日に、\n読んだ本に聞いてみる。', y: 560, size: 76, at: 0 },
          { type: 'note', text: 'あとで見返すなら、保存を。', y: 860, size: 38, at: 0.6 },
        ],
      },
      {
        say: '何から話せばいい？ まず理解に徹し、そして理解される。最初の 10 分は、言い換えて返すだけ。',
        sec: 7.0,
        items: [
          { type: 'eyebrow', text: 'STEP 1/3', y: 270, at: 0 },
          {
            type: 'chat', y: 330, books: ['7つの習慣', '嫌われる勇気', 'HIGH OUTPUT MANAGEMENT'],
            msgs: [
              { who: 'me', text: '何から話せばいい？', at: 0.2 },
              { who: 'book', book: '7つの習慣', text: '「まず理解に徹し、\nそして理解される」。\n最初の 10 分は、\n言い換えて返すだけ。', at: 1.4 },
            ],
          },
          { type: 'ori', pose: 'normal', y: 1060, w: 260, at: 0.2 },
          { type: 'note', text: BOOK_CHAT_NOTE, y: 1366, size: 24, at: 0.4 },
        ],
      },
      {
        say: '相手の悩み、どこまで背負う？ 課題の分離。相手が決めることと、手伝えることを分けて。',
        sec: 7.0,
        items: [
          { type: 'eyebrow', text: 'STEP 2/3', y: 270, at: 0 },
          {
            type: 'chat', y: 330, books: ['7つの習慣', '嫌われる勇気', 'HIGH OUTPUT MANAGEMENT'],
            msgs: [
              { who: 'me', text: '相手の悩み、どこまで背負う？', at: 0.2 },
              { who: 'book', book: '嫌われる勇気', text: '「課題の分離」。\n相手が決めることと、\n手伝えることを分けて。', at: 1.4 },
            ],
          },
          { type: 'ori', pose: 'reading', y: 1060, w: 260, at: 0.2 },
          { type: 'note', text: BOOK_CHAT_NOTE, y: 1366, size: 24, at: 0.4 },
        ],
      },
      {
        say: '議題が決まらない。1on1 は部下のための時間。議題は、相手に先に書いてもらう。',
        sec: 7.0,
        items: [
          { type: 'eyebrow', text: 'STEP 3/3', y: 270, at: 0 },
          {
            type: 'chat', y: 330, books: ['7つの習慣', '嫌われる勇気', 'HIGH OUTPUT MANAGEMENT'],
            msgs: [
              { who: 'me', text: '議題が決まらない', at: 0.2 },
              { who: 'book', book: 'HIGH OUTPUT MANAGEMENT', text: '1on1 は、部下のための時間\n（要旨）。\n議題は、相手に先に\n書いてもらう。', at: 1.4 },
            ],
          },
          { type: 'ori', pose: 'idea', y: 1060, w: 260, at: 0.2 },
          { type: 'note', text: BOOK_CHAT_NOTE, y: 1366, size: 24, at: 0.4 },
        ],
      },
      {
        sec: 4.2,
        items: [
          { type: 'eyebrow', text: '「1on1」とコメントで', y: 520, at: 0 },
          { type: 'center', text: '3 冊の一行と使い方を、\nDM で送ります。', y: 580, size: 76, at: 0 },
          { type: 'note', text: '一行は各書からの引用と要旨です。本の著者・出版社とは関係ありません。', y: 940, size: 32, at: 0.3 },
        ],
      },
      { sec: 3.4, items: [{ type: 'end' }] },
    ],
  },
  {
    name: 'quiz-book-1',
    style: 'line',
    title: 'この言葉、どの本？',
    caption: [
      'この言葉、どの本の言葉か分かりますか？（答えは動画の中で）',
      '',
      '何秒で当てられたか、コメントで教えてください。',
      '本の著者・出版社とは関係ありません。',
    ].join('\n'),
    hashtags: ['#読書クイズ', '#ビジネス書', '#自己啓発', '#読書'],
    scenes: [
      {
        sec: 3.0,
        items: [
          { type: 'eyebrow', text: 'この言葉、どの本？', y: 420, at: 0 },
          { type: 'stamp', text: '「終わりを思い描く\nことから始める」', y: 560, size: 92, at: 0 },
        ],
      },
      {
        sec: 3.2,
        items: [
          { type: 'center', text: '「終わりを思い描く\nことから始める」', y: 300, size: 64, at: 0 },
          { type: 'eyebrow', text: '3 秒で思い出して', y: 540, at: 0 },
          { type: 'count', from: 3, to: 1, dur: 2.6, y: 610, size: 280, at: 0 },
          { type: 'ori', pose: 'think', y: 1000, w: 320, at: 0.3 },
        ],
      },
      {
        sec: 4.0,
        say: '答えは、ななつの習慣。だいにの習慣です。',
        items: [
          { type: 'ori', pose: 'idea', y: 280, w: 320, at: 0 },
          { type: 'box', text: '答え', x: 100, y: 640, size: 72, at: 0 },
          { type: 'center', text: '『7つの習慣』\n第 2 の習慣', y: 820, size: 84, at: 0.2 },
        ],
      },
      {
        sec: 4.4,
        items: [
          { type: 'eyebrow', text: '仕事で使うなら', y: 520, at: 0 },
          { type: 'center', text: '1 年後の自分を決めてから、\n今日やることを決める。', y: 580, size: 66, at: 0 },
          { type: 'note', text: '本の著者・出版社とは関係ありません。', y: 1000, size: 34, at: 0.3 },
        ],
      },
      {
        sec: 3.0,
        items: [
          { type: 'center', text: '何秒で\n当てられた？', y: 700, size: 92, at: 0 },
        ],
      },
      { sec: 3.4, items: [{ type: 'end' }] },
    ],
  },
];

// 🅰🅱 冒頭の掴みを 2 つ作って、見続けた割合で選ぶ（2026-12-03 オーナー「無料の範囲でできることを」・参考のリールの「1 秒目から数字が動く」）。
//   a＝moshimo-15min（「もしも」の問いから）・b＝moshimo-15min-b（1 コマ目から分が数え上がる）。中身は同じ。
//   同じ週に出さない（a を出して数日あけて b）。Instagram の分析の「3 秒後も見ていた割合」で比べ、勝った方を次の型に。
{
  const a = SPREAD_REELS.find((r) => r.name === 'moshimo-15min');
  SPREAD_REELS.push({
    ...a,
    name: 'moshimo-15min-b',
    title: '毎日 15 分の読書、1 年で何分？',
    scenes: [
      {
        sec: 3.0,
        say: '毎日 15 分の読書。1 年で、5475 分。',
        items: [
          { type: 'eyebrow', text: '毎日 15 分の読書、1 年で', y: 380, at: 0 },
          { type: 'count', from: 15, to: 5475, dur: 1.6, suffix: ' 分', y: 470, size: 200, at: 0 },
          { type: 'photo', name: 'cafe-morning', mode: 'bottom', y: 820, at: 0, fallback: { type: 'ori', pose: 'think', y: 980, w: 340, at: 0.4 } },
        ],
      },
      ...a.scenes.slice(2),
    ],
  });
}

export const REELS = [
  {
    // 2026-12-01 オーナー「@plainwalk_app のお昼の動画いいな」の型: 習慣への問い → 小さな日付で日が進む → 1 本の線が増えて網になる
    //   → 引いて全体 → 本物の画面を iPhone の枠で → 一言。白と黒だけ・字は真ん中に 1 文・場面は切るだけ（style: 'line'）。
    name: 'concept-line',
    style: 'line',
    title: '一行ずつ残したメモが、つながって答えになる',
    caption: [
      '読んだ本、閉じたら終わりになっていませんか。',
      '',
      'orime は、読んだ本のメモから答えてくれる読書アプリ。',
      '心に残った一文を、一行だけ残しておく。',
      '残した一行どうしが、少しずつつながっていく。',
      '困った日、そのつながりから答えが返ってきます。',
      '',
      '今日の一行が、いつかのあなたの答えになる。',
      '無料プラン（ずっと無料）で試せます。プロフィールのリンクから。',
    ].join('\n'),
    hashtags: ['#読書', '#読書メモ', '#読書記録', '#ビジネス書', '#orime'],
    scenes: [
      {
        sec: 4.2,
        items: [
          { type: 'net', count: 1, y: 160, label: '最初の一行', at: 0 },
          { type: 'eyebrow', text: '月曜 22:14', y: 1040, at: 0.1 },
          { type: 'center', text: '読んだ本、\n閉じたら終わってない？', y: 1110, size: 74, at: 0.2 },
        ],
      },
      {
        sec: 5.6,
        say: `${DEFINITION}。心に残った一文を、一行だけ残す。`,
        items: [
          { type: 'net', count: 4, prev: 1, dur: 1.6, y: 160, label: '最初の一行', at: 0 },
          { type: 'eyebrow', text: '水曜 23:02', y: 1040, at: 0.1 },
          { type: 'center', text: '心に残った一文を、\n一行だけ残す。', y: 1110, size: 74, at: 0.2 },
          { type: 'note', text: `${DEFINITION}。`, y: 1330, at: 0.4 },
        ],
      },
      {
        sec: 4.6,
        items: [
          { type: 'net', count: 16, prev: 4, dur: 2.4, zoom: [1, 0.8], y: 160, at: 0 },
          { type: 'eyebrow', text: '3 週間後', y: 1040, at: 0.1 },
          { type: 'center', text: '残した一行が、\nつながっていく。', y: 1110, size: 74, at: 0.2 },
        ],
      },
      {
        sec: 3.4,
        items: [
          { type: 'net', count: 140, prev: 16, dur: 2.2, zoom: [0.8, 0.34], y: 160, at: 0 },
          { type: 'eyebrow', text: '半年後', y: 1040, at: 0.1 },
        ],
      },
      {
        sec: 4.4,
        say: '読んだ本どうしが、つながって見える。',
        items: [
          { type: 'phone', name: 'knowledge-map-screen', y: 260, w: 400, at: 0 },
          { type: 'center', text: '読んだ本どうしが、\nつながって見える。', y: 1180, size: 62, at: 0.3 },
          { type: 'note', text: '画面は見本です。', y: 1370, at: 0.3 },
        ],
      },
      {
        sec: 5.4,
        say: 'これからは、困った日に読んだ本に聞ける。今日の一行が、いつかの答えになる。',
        items: [
          { type: 'phone', name: 'consult-screen', y: 260, w: 400, at: 0 },
          { type: 'eyebrow', text: 'これからは、困った日に読んだ本に聞ける。', y: 1150, at: 0.2 },
          { type: 'center', text: '今日の一行が、\nいつかの答えになる。', y: 1215, size: 62, at: 0.4 },
          { type: 'note', text: '画面は見本です。答えは、あなたのメモで変わります。', y: 1395, at: 0.4 },
        ],
      },
      {
        sec: 3.4,
        items: [
          { type: 'center', text: '無料プランで、\n今日から試せます。', y: 860, size: 80, at: 0.1 },
        ],
      },
      { sec: 3.4, items: [{ type: 'end' }] },
    ],
  },
  // ── 2026-11-22 オーナー「実際の画面を映さなくても、概念的に orime の効果を示せるものも」＝ビフォー → アフターの概念の動画（SNS 戦略 §3-2・§3-4）。
  {
    name: 'concept-consult',
    title: '読んだのに残らない → 読んだ本が相談相手に',
    caption: [
      'これまでは、読み終えた本を閉じたら終わりにしていた。',
      '困った日は、ネットの一般論で迷っていた。',
      '',
      'orime は、読んだ本のメモから答える読書アプリ。',
      '読みながら一行メモを残しておけば、困った日に、その本に相談できる。',
      '答えのもとは、自分が残したメモ。明日やることが 1 つ決まる。',
      '',
      '無料プラン（ずっと無料）で試せます。プロフィールのリンクから。',
    ].join('\n'),
    hashtags: ['#読書', '#読書メモ', '#読書術', '#ビジネス書', '#orime'],
    scenes: [
      // 冒頭は困っていること（2026-11-22 オーナー）: 1 行と、大きな 1 枚のイラスト
      {
        sec: 4.8,
        items: [
          { type: 'box', text: '困ったときに', y: 290, size: 96, at: 0.1 },
          { type: 'text', text: '読んだ本が、出てこない。', y: 440, size: 76, at: 0.5 },
          { type: 'art', name: 'problemForget', x: 200, y: 600, w: 680, at: 0.35, dur: 1.1 }, // 2026-12-01 金魚の読み手「最初の 5 秒、同じ絵がゆっくり描かれるだけ」→ 早く描き終える
        ],
      },
      {
        sec: 4.6,
        items: [
          { type: 'text', text: 'これまでは', y: 300, size: 72, at: 0.1 },
          { type: 'box', text: '閉じたら終わり', y: 420, size: 104, at: 0.4 },
          { type: 'art', name: 'bookOpen', x: 60, y: 760, w: 360, at: 0.9, dur: 1.0 },
          { type: 'art', name: 'arrow', x: 435, y: 830, w: 150, at: 1.8, dur: 0.5 },
          { type: 'art', name: 'shelf', x: 610, y: 700, w: 320, at: 2.2, dur: 1.2 },
          { type: 'sub', text: '読み終えた日が、\nゴールになっていた。', y: 1220, at: 3.0 },
        ],
      },
      DEFINE_SCENE,
      {
        sec: 5.6,
        items: [
          { type: 'text', text: '使い方', y: 300, size: 72, at: 0.1 },
          { type: 'box', text: '① 読みながら一行メモ', y: 420, size: 88, at: 0.4 },
          { type: 'art', name: 'pageHighlight', x: 90, y: 600, w: 280, at: 0.9, dur: 1.0 },
          { type: 'box', text: '② 困った日に本に相談', y: 980, size: 88, at: 2.2 },
          { type: 'art', name: 'talk', x: 500, y: 620, w: 380, at: 2.6, dur: 1.2 },
        ],
      },
      {
        sec: 5.4,
        items: [
          { type: 'text', text: 'これからは', y: 300, size: 72, at: 0.1 },
          { type: 'box', text: '自分のメモに聞く', y: 420, size: 104, at: 0.4 },
          { type: 'art', name: 'memoStack', x: 60, y: 760, w: 320, at: 1.0, dur: 1.2 },
          { type: 'art', name: 'arrow', x: 395, y: 900, w: 110, at: 2.0, dur: 0.5 },
          { type: 'art', name: 'checklist', x: 540, y: 760, w: 340, at: 2.4, dur: 1.2 },
          { type: 'sub', text: '線を引いた一行から、\n明日やることが 1 つ決まる。', y: 1220, at: 3.2 },
        ],
      },
      ANSWER_SHOT_SCENE,
      {
        sec: 3.6,
        items: [
          { type: 'box', text: '無料プランで', y: 520, size: 104, at: 0.1 },
          { type: 'text', text: '今日から試せます。', y: 680, size: 88, at: 0.5 },
        ],
      },
      { sec: 3.4, items: [{ type: 'end' }] },
    ],
  },
  {
    name: 'concept-goal',
    title: '何から読めばいいか分からない → 1 年後から逆算した読む順番',
    caption: [
      '成長したい。でも、何から読めばいいか分からない。',
      '本選びが、行き当たりばったりになっていた。',
      '',
      '読書メモのアプリ orime では、1 年後の目標を書いて「達成するには？」に答えると、',
      '必要なこと・区切りごとの道のり・読む本の順番ができる。',
      'これからは、今月読む 1 冊が決まっている。',
      '',
      '無料プラン（ずっと無料）で試せます。プロフィールのリンクから。',
    ].join('\n'),
    hashtags: ['#読書', '#目標設定', '#自己成長', '#ビジネス書', '#orime'],
    scenes: [
      {
        sec: 4.8,
        items: [
          { type: 'text', text: '成長したい。でも', y: 290, size: 72, at: 0.1 },
          { type: 'box', text: '何から読む？', y: 400, size: 104, at: 0.4 },
          { type: 'art', name: 'problemWhichBook', x: 200, y: 600, w: 680, at: 0.35, dur: 1.1 }, // 2026-12-01 金魚の読み手「最初の 5 秒、同じ絵がゆっくり描かれるだけ」→ 早く描き終える
        ],
      },
      DEFINE_SCENE,
      {
        sec: 5.2,
        items: [
          { type: 'text', text: '目標から、読む本も決められる', y: 300, size: 64, at: 0.1 },
          { type: 'box', text: '① 1 年後の目標を書く', y: 430, size: 84, at: 0.6 },
          { type: 'box', text: '② AI の質問に答える', y: 600, size: 84, at: 1.6 },
        ],
      },
      {
        sec: 5.4,
        items: [
          { type: 'text', text: 'すると', y: 300, size: 72, at: 0.1 },
          { type: 'box', text: '道のりと読む本の順番', y: 420, size: 92, at: 0.4 },
          { type: 'art', name: 'road', x: 90, y: 680, w: 760, at: 0.9, dur: 2.0 },
          { type: 'sub', text: '道のりに合わせて、\n読む本が並ぶ。', y: 1230, at: 3.0 },
        ],
      },
      {
        sec: 4.6,
        items: [
          { type: 'text', text: 'これからは', y: 300, size: 72, at: 0.1 },
          { type: 'box', text: '今月読む 1 冊が', y: 420, size: 104, at: 0.4 },
          { type: 'text', text: '決まっている。', y: 580, size: 92, at: 0.8 },
          { type: 'art', name: 'personBook', x: 380, y: 720, w: 300, at: 1.2, dur: 1.4 },
        ],
      },
      {
        sec: 3.6,
        items: [
          { type: 'box', text: '無料プランで', y: 520, size: 104, at: 0.1 },
          { type: 'text', text: '今日から試せます。', y: 680, size: 88, at: 0.5 },
        ],
      },
      { sec: 3.4, items: [{ type: 'end' }] },
    ],
  },
  {
    name: 'concept-focus',
    title: 'スマホで 1 日が終わる → 1 日 15 分、本だけの時間',
    caption: [
      '読まなきゃ、と思いながら、スマホで 1 日が終わっていた。',
      '',
      '読書メモのアプリ orime の「読む」は、時間を決めて、表紙と残り時間だけの画面で読む機能。',
      'これからは、まず 15 分だけ。1 日 15 分で、1 か月に 7 時間半。',
      '',
      '無料プラン（ずっと無料）で試せます。プロフィールのリンクから。',
    ].join('\n'),
    hashtags: ['#読書', '#読書習慣', '#積読', '#朝活', '#orime'],
    scenes: [
      {
        sec: 4.6,
        items: [
          { type: 'text', text: '読まなきゃ、と思いながら', y: 290, size: 68, at: 0.1 },
          { type: 'box', text: 'スマホで 1 日終了', y: 400, size: 96, at: 0.4 },
          { type: 'art', name: 'problemPhone', x: 200, y: 600, w: 680, at: 0.35, dur: 1.1 }, // 2026-12-01 金魚の読み手「最初の 5 秒、同じ絵がゆっくり描かれるだけ」→ 早く描き終える
        ],
      },
      DEFINE_SCENE,
      {
        sec: 5.4,
        items: [
          { type: 'text', text: '本を読む時間も、つくれる', y: 300, size: 64, at: 0.1 },
          { type: 'box', text: '「読む」', y: 420, size: 104, at: 0.4 },
          { type: 'art', name: 'clock', x: 90, y: 700, w: 330, at: 0.9, dur: 1.2 },
          { type: 'art', name: 'bookOpen', x: 500, y: 780, w: 380, at: 1.8, dur: 1.0 },
          { type: 'sub', text: '時間を決めて、表紙と\n残り時間だけの画面で読む。', y: 1230, at: 2.8 },
        ],
      },
      {
        sec: 5.0,
        items: [
          { type: 'text', text: 'これからは', y: 300, size: 72, at: 0.1 },
          { type: 'box', text: 'まず 15 分だけ', y: 420, size: 104, at: 0.4 },
          { type: 'box', text: '1 か月で 7 時間半', y: 640, size: 96, at: 1.4 },
          { type: 'art', name: 'shelf', x: 360, y: 820, w: 340, at: 1.8, dur: 1.2 },
        ],
      },
      {
        sec: 3.6,
        items: [
          { type: 'box', text: '無料プランで', y: 520, size: 104, at: 0.1 },
          { type: 'text', text: '今日から試せます。', y: 680, size: 88, at: 0.5 },
        ],
      },
      { sec: 3.4, items: [{ type: 'end' }] },
    ],
  },
  {
    // 2026-11-29 オーナー「毎日分の動画を切らさない」: メモの書き方（note 2 と同じ日）。線を引いても残らない → 一行のメモが、あとで答えのもとに。
    name: 'concept-memo',
    title: '線を引いても残らない → 一行のメモが、あとで答えのもとに',
    caption: [
      '線を引いたのに、何が書いてあったか覚えていない。',
      '',
      '読書メモのアプリ orime のメモは、心に残った一文を、一行だけ残すもの。',
      'ページ番号も写真も、あとから足せます。',
      'これからは、残した一行が、困った日の答えのもとになる。',
      '',
      '無料プラン（ずっと無料）で試せます。プロフィールのリンクから。',
    ].join('\n'),
    hashtags: ['#読書', '#読書メモ', '#読書記録', '#ビジネス書', '#orime'],
    scenes: [
      {
        sec: 4.8,
        items: [
          { type: 'text', text: '線を引いたのに', y: 290, size: 72, at: 0.1 },
          { type: 'box', text: '覚えていない', y: 400, size: 104, at: 0.4 },
          { type: 'art', name: 'problemForget', x: 200, y: 600, w: 680, at: 0.35, dur: 1.1 }, // 2026-12-01 金魚の読み手「最初の 5 秒、同じ絵がゆっくり描かれるだけ」→ 早く描き終える
        ],
      },
      DEFINE_SCENE,
      {
        sec: 5.4,
        items: [
          { type: 'text', text: 'メモは', y: 300, size: 72, at: 0.1 },
          { type: 'box', text: '一行でいい', y: 420, size: 104, at: 0.4 },
          { type: 'art', name: 'pageHighlight', x: 90, y: 680, w: 300, at: 0.9, dur: 1.0 },
          { type: 'art', name: 'arrow', x: 420, y: 820, w: 130, at: 1.8, dur: 0.5 },
          { type: 'art', name: 'memoStack', x: 580, y: 700, w: 300, at: 2.2, dur: 1.2 },
          { type: 'sub', text: '心に残った一文を、\n本ごとに残しておく。', y: 1230, at: 3.0 },
        ],
      },
      {
        sec: 5.4,
        items: [
          { type: 'text', text: 'これからは', y: 300, size: 72, at: 0.1 },
          { type: 'box', text: '残した一行が', y: 420, size: 104, at: 0.4 },
          { type: 'text', text: '困った日の答えのもとに。', y: 580, size: 80, at: 0.8 },
          { type: 'art', name: 'talk', x: 330, y: 760, w: 420, at: 1.4, dur: 1.2 },
        ],
      },
      ANSWER_SHOT_SCENE,
      {
        sec: 3.6,
        items: [
          { type: 'box', text: '無料プランで', y: 520, size: 104, at: 0.1 },
          { type: 'text', text: '今日から試せます。', y: 680, size: 88, at: 0.5 },
        ],
      },
      { sec: 3.4, items: [{ type: 'end' }] },
    ],
  },
  {
    name: 'read-change-3',
    title: '読んでも変わらない人の特徴 3選',
    caption: [
      '本を読んでも、何も変わらない。',
      'それは、読み方より「読んだあと」の問題かもしれません。',
      '',
      '読書を、受け身から会話へ。',
      '読んだ本の一文をメモすると、困ったときにそのメモから答えが返ってきます。',
    ].join('\n'),
    hashtags: ['#読書', '#読書記録', '#読書好きな人と繋がりたい', '#読書術', '#本のある暮らし', '#orime'],
    scenes: [
      {
        sec: 3.2,
        items: [
          { type: 'box', text: '本を読んでも', y: 330, size: 104, at: 0.1 },
          { type: 'text', text: '何も変わらない人の', y: 490, size: 92, at: 0.5 },
          { type: 'box', text: '特徴 3選', y: 620, size: 104, at: 0.9 },
          { type: 'art', name: 'personBook', x: 350, y: 820, w: 370, at: 0.6, dur: 1.6 },
        ],
      },
      {
        sec: 5.6,
        items: [
          { type: 'tabs', label: '変わらない人の特徴 3選', active: 1 },
          { type: 'box', text: '読んで終わり', y: 400, size: 112, at: 0.15 },
          { type: 'text', text: 'になっている。', y: 580, size: 84, at: 0.6 },
          { type: 'art', name: 'bookOpen', x: 64, y: 850, w: 346, at: 1.0, dur: 1.0 },
          { type: 'art', name: 'arrow', x: 425, y: 920, w: 160, at: 1.9, dur: 0.6 },
          { type: 'art', name: 'shelf', x: 600, y: 800, w: 340, at: 2.4, dur: 1.2 },
          { type: 'sub', text: '読み終えた日が、\nゴールになっている。', y: 1230, at: 3.4 },
        ],
      },
      {
        sec: 5.6,
        items: [
          { type: 'tabs', label: '変わらない人の特徴 3選', active: 2 },
          { type: 'box', text: '線を引くだけ', y: 400, size: 112, at: 0.15 },
          { type: 'text', text: 'で、自分の言葉がない。', y: 580, size: 84, at: 0.6 },
          { type: 'art', name: 'pageHighlight', x: 90, y: 760, w: 330, at: 1.0, dur: 1.2 },
          { type: 'art', name: 'memoEmpty', x: 580, y: 800, w: 300, at: 2.0, dur: 1.0 },
          { type: 'sub', text: '引いた線は、\nあとで読み返さない。', y: 1230, at: 3.2 },
        ],
      },
      {
        sec: 5.6,
        items: [
          { type: 'tabs', label: '変わらない人の特徴 3選', active: 3 },
          { type: 'box', text: '困ったときに', y: 400, size: 112, at: 0.15 },
          { type: 'text', text: '読んだ本を思い出せない。', y: 580, size: 84, at: 0.6 },
          { type: 'art', name: 'personThink', x: 110, y: 740, w: 250, at: 1.0, dur: 1.4 },
          { type: 'art', name: 'booksFaded', x: 450, y: 900, w: 440, at: 2.0, dur: 1.2 },
          { type: 'sub', text: 'せっかく読んだのに、\n手元に残っていない。', y: 1250, at: 3.2 },
        ],
      },
      {
        sec: 6.4,
        items: [
          { type: 'text', text: '読書を、', y: 360, size: 96, at: 0.1 },
          { type: 'box', text: '受け身から会話へ。', y: 490, size: 96, at: 0.5 },
          { type: 'art', name: 'memoStack', x: 60, y: 780, w: 320, at: 1.2, dur: 1.2 },
          { type: 'art', name: 'arrow', x: 395, y: 920, w: 110, at: 2.2, dur: 0.5 },
          { type: 'art', name: 'talk', x: 515, y: 800, w: 420, at: 2.6, dur: 1.2 },
          { type: 'sub', text: '一言ずつのメモが、\n自分だけの相談相手になる。', y: 1230, at: 3.6 },
        ],
      },
      { sec: 3.4, items: [{ type: 'end' }] },
    ],
  },
  ...LINE_REELS,
  ...SPREAD_REELS,
];

export const END_LINE = '読んだ本と、会話できる。'; // 2026-11-22 訴求の軸（lp-axis）に合わせた
export const END_STORE = 'App Store で「orime」';

// 台本の中の、画面に出るすべての文（確かめる用）
export function reelTexts(reel) {
  const out = [reel.title, reel.caption, ...reel.hashtags];
  for (const s of reel.scenes) for (const it of s.items) {
    if (it.text) out.push(it.text);
    if (it.label) out.push(it.label);
  }
  return out;
}

export const reelDuration = (reel) => reel.scenes.reduce((n, s) => n + s.sec, 0);
