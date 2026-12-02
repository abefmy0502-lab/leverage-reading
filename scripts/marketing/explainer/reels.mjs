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
const LINE_FREE = { sec: 3.2, items: [{ type: 'center', text: '無料プランで、\n今日から試せます。', y: 860, size: 80, at: 0.1 }] };
const LINE_END = { sec: 3.4, items: [{ type: 'end' }] };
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
  {
    name: 'line-action',
    style: 'line',
    title: '読んだ本が、明日やることになる',
    caption: [
      'いい本を読んだのに、次の日には何も変わっていない。',
      '',
      'orime は、読んだ本のメモから答えてくれる読書アプリ。',
      '困った日に相談すると、答えの最後に「明日からできる一歩」が 1 つ。',
      '押すだけで、明日やることに入ります。',
      'これからは、読んだ本が明日を変える。',
      '',
      '無料プラン（ずっと無料）で試せます。プロフィールのリンクから。',
      '画面は見本です。答えは AI によるもので、著者本人の言葉ではありません。本の著者・出版社とは関係ありません。',
    ].join('\n'),
    hashtags: ['#読書メモ', '#ビジネス書', '#読書術', '#仕事術', '#orime'],
    scenes: [
      lineHook('booksFaded', '日曜 23:40', 'いい本を読んだのに、\n何も変わっていない。'),
      {
        sec: 5.2,
        say: `${DEFINITION}。困った日に、読んだ本に相談する。`,
        items: [
          { type: 'art', name: 'talk', x: 290, y: 420, w: 500, at: 0, dur: 0.8 },
          { type: 'eyebrow', text: '水曜 12:10', y: 930, at: 0 },
          { type: 'center', text: '困った日に、\n読んだ本に相談する。', y: 990, size: 76, at: 0 },
          { type: 'note', text: `${DEFINITION}。`, y: 1240, size: 38, at: 0.3 },
        ],
      },
      {
        sec: 5.6,
        items: [
          { type: 'center', text: '答えの最後に、\n明日からできる一歩。', y: 360, size: 66, at: 0 },
          { type: 'shot', name: 'consult-step', x: 64, y: 600, w: 896, at: 0.2, caption: '画面は見本です。答えは AI によるものです。' },
        ],
      },
      {
        sec: 4.8,
        items: [
          { type: 'eyebrow', text: '木曜 8:30', y: 380, at: 0 },
          { type: 'center', text: '押すだけで、\n明日やることに入る。', y: 440, size: 66, at: 0 },
          { type: 'shot', name: 'actions-list', x: 64, y: 680, w: 896, at: 0.2, caption: '画面は見本です。本の著者・出版社とは関係ありません。' },
        ],
      },
      {
        sec: 4.0,
        items: [
          { type: 'art', name: 'checklist', x: 310, y: 440, w: 460, at: 0, dur: 0.8 },
          { type: 'eyebrow', text: '金曜 18:00', y: 930, at: 0 },
          { type: 'center', text: 'これからは、\n読んだ本が、\n明日を変える。', y: 990, size: 74, at: 0 },
        ],
      },
      LINE_FREE,
      LINE_END,
    ],
  },
  {
    name: 'line-recall',
    style: 'line',
    title: '半年前の一行が、忘れかけた頃に戻ってくる',
    caption: [
      '半年前に読んだ本、何が書いてあったか覚えていますか。',
      '',
      'orime は、読んだ本のメモから答えてくれる読書アプリ。',
      '書いた一行が、忘れかけた頃に 1 枚のカードで戻ってきます。',
      '先に自分で思い出してから、答え合わせ。覚えた一行は、しばらく出てきません。',
      'これからは、読んだ本を忘れにくくなる。',
      '',
      '無料プラン（ずっと無料）で試せます。プロフィールのリンクから。',
      '画面は見本です。本の著者・出版社とは関係ありません。',
    ].join('\n'),
    hashtags: ['#読書', '#読書記録', '#ビジネス書', '#学び直し', '#orime'],
    scenes: [
      lineHook('problemForget', '12 月の朝', '半年前に読んだ本、\n何が書いてあった？'),
      {
        sec: 5.6,
        say: `${DEFINITION}。書いた一行が、忘れかけた頃に戻ってくる。`,
        items: [
          { type: 'center', text: '書いた一行が、\n忘れかけた頃に戻ってくる。', y: 440, size: 66, at: 0 },
          { type: 'shot', name: 'recall-cue', x: 64, y: 700, w: 896, at: 0.2, caption: COVER_NOTE },
          { type: 'note', text: `${DEFINITION}。`, y: 1200, size: 38, at: 0.4 },
        ],
      },
      {
        sec: 4.2,
        items: [
          { type: 'art', name: 'personThink', x: 430, y: 330, w: 220, at: 0, dur: 0.8 },
          { type: 'eyebrow', text: '3 秒だけ', y: 820, at: 0 },
          { type: 'center', text: '先に、自分で\n思い出してみる。', y: 880, size: 80, at: 0 },
        ],
      },
      {
        sec: 5.0,
        items: [
          { type: 'center', text: 'それから、答え合わせ。', y: 400, size: 66, at: 0 },
          { type: 'shot', name: 'recall-reveal', x: 64, y: 560, w: 896, at: 0.2, caption: COVER_NOTE },
        ],
      },
      {
        sec: 4.2,
        items: [
          { type: 'art', name: 'memoStack', x: 340, y: 420, w: 400, at: 0, dur: 0.8 },
          { type: 'eyebrow', text: '1 か月後', y: 930, at: 0 },
          { type: 'center', text: 'これからは、\n読んだ本を\n忘れにくくなる。', y: 990, size: 74, at: 0 },
        ],
      },
      LINE_FREE,
      LINE_END,
    ],
  },
  {
    name: 'line-advisor',
    style: 'line',
    title: '悩みを書くと、次の 1 冊が決まる',
    caption: [
      '書店に並ぶ本、どれを読めばいいか分からない。',
      '',
      'orime は、読んだ本のメモから答えてくれる読書アプリ。',
      '仕事の悩みをそのまま書くと、AI が 1 つずつ聞き返して、あなたの言葉から次の 1 冊をすすめます。',
      'すすめるのは、書店で確かめた実在する本だけ。',
      'これからは、次に読む 1 冊で迷わない。',
      '',
      '無料プラン（ずっと無料）で試せます。プロフィールのリンクから。',
      '画面は見本です。答えは AI によるものです。本の著者・出版社とは関係ありません。',
    ].join('\n'),
    hashtags: ['#読書', '#ビジネス書', '#本選び', '#仕事術', '#orime'],
    scenes: [
      lineHook('problemWhichBook', '金曜 19:30', '書店に並ぶ本、\nどれを読めばいい？'),
      {
        sec: 5.4,
        say: `${DEFINITION}。仕事の悩みを、そのまま書く。`,
        items: [
          { type: 'eyebrow', text: '金曜 19:34', y: 470, at: 0 },
          { type: 'center', text: '仕事の悩みを、\nそのまま書く。', y: 530, size: 80, at: 0 },
          { type: 'sub', text: '「仕事が回らず、\nいつも時間が足りません」', y: 830, at: 0.4 },
          { type: 'note', text: `${DEFINITION}。`, y: 1170, size: 38, at: 0.4 },
        ],
      },
      {
        sec: 5.4,
        items: [
          { type: 'center', text: 'AI が 1 つずつ、\n聞き返してくれる。', y: 262, size: 62, at: 0 },
          { type: 'shot', name: 'advisor-question', x: 190, y: 470, w: 700, at: 0.2, caption: '画面は見本です。答えは AI によるものです。' },
        ],
      },
      {
        sec: 5.6,
        items: [
          { type: 'center', text: 'あなたの言葉から、\n次の 1 冊。', y: 320, size: 66, at: 0 },
          { type: 'shot', name: 'advisor-rec', x: 100, y: 540, w: 860, at: 0.2, caption: COVER_NOTE },
        ],
      },
      {
        sec: 4.0,
        items: [
          { type: 'art', name: 'bookOpen', x: 290, y: 500, w: 500, at: 0, dur: 0.8 },
          { type: 'eyebrow', text: '月曜 7:50', y: 930, at: 0 },
          { type: 'center', text: 'これからは、\n次に読む 1 冊で\n迷わない。', y: 990, size: 74, at: 0 },
        ],
      },
      LINE_FREE,
      LINE_END,
    ],
  },
  {
    name: 'line-goal',
    style: 'line',
    title: '積んだ本の、読む順番が決まる',
    caption: [
      '成長したい。でも、何から読めばいいか分からない。',
      '',
      'orime は、読んだ本のメモから答えてくれる読書アプリ。',
      '1 年後の目標を一行書くと、1 年後までの道のりと、そのために読む本が並びます。',
      '本は、書店で確かめた実在する本だけ。',
      'これからは、今月読む 1 冊が決まっている。',
      '',
      '無料プラン（ずっと無料）で試せます。プロフィールのリンクから。',
      '画面は見本です。答えは AI によるものです。本の著者・出版社とは関係ありません。',
    ].join('\n'),
    hashtags: ['#積読', '#読書術', '#ビジネス書', '#目標設定', '#orime'],
    scenes: [
      lineHook('problemShelf', '土曜 10:00', '成長したい。\nでも、何から読む？'),
      {
        sec: 5.4,
        say: `${DEFINITION}。1 年後の目標を、一行書く。`,
        items: [
          { type: 'eyebrow', text: '土曜 10:05', y: 340, at: 0 },
          { type: 'center', text: '1 年後の目標を、\n一行書く。', y: 400, size: 80, at: 0 },
          { type: 'sub', text: '「チームを任される\nリーダーになる」', y: 680, at: 0.4 },
          { type: 'art', name: 'road', x: 330, y: 880, w: 420, at: 0.4, dur: 0.9 },
          { type: 'note', text: `${DEFINITION}。`, y: 1200, size: 38, at: 0.4 },
        ],
      },
      {
        sec: 5.8,
        items: [
          { type: 'center', text: '道のりと、\nそのために読む本が並ぶ。', y: 380, size: 66, at: 0 },
          { type: 'shot', name: 'goal-road', x: 64, y: 620, w: 896, at: 0.2, caption: COVER_NOTE },
        ],
      },
      {
        sec: 4.4,
        items: [
          { type: 'art', name: 'shelf', x: 310, y: 440, w: 460, at: 0, dur: 0.8 },
          { type: 'eyebrow', text: '3 か月後', y: 930, at: 0 },
          { type: 'center', text: 'これからは、\n今月読む 1 冊が\n決まっている。', y: 990, size: 74, at: 0 },
        ],
      },
      LINE_FREE,
      LINE_END,
    ],
  },
  {
    name: 'line-focus',
    style: 'line',
    title: '本を開いて、15 分だけ本だけになる',
    caption: [
      '本を開いても、5 分後にはスマホを触っている。',
      '',
      'orime は、読んだ本のメモから答えてくれる読書アプリ。',
      '「読む」を押して、まず 15 分。画面には、本と残り時間だけ。',
      '終わったら、心に残った一文をその場で一行メモ。読んだ時間も本ごとに残ります。',
      'これからは、読んだ 15 分が、いつかの答えになる。',
      '',
      '無料プラン（ずっと無料）で試せます。プロフィールのリンクから。',
      '画面は見本です。本の著者・出版社とは関係ありません。',
    ].join('\n'),
    hashtags: ['#読書', '#読書習慣', '#積読', '#ビジネス書', '#orime'],
    scenes: [
      lineHook('problemPhone', '日曜 23:48', '本を開いて、\n5 分後にはスマホ。'),
      {
        sec: 5.0,
        say: `${DEFINITION}。「読む」を押して、まず 15 分。`,
        items: [
          { type: 'art', name: 'clock', x: 370, y: 460, w: 340, at: 0, dur: 0.8 },
          { type: 'eyebrow', text: '23:50', y: 930, at: 0 },
          { type: 'center', text: '「読む」を押して、\nまず 15 分。', y: 990, size: 80, at: 0 },
          { type: 'note', text: `${DEFINITION}。`, y: 1250, size: 38, at: 0.3 },
        ],
      },
      {
        sec: 4.8,
        items: [
          { type: 'center', text: '画面には、本と残り時間だけ。', y: 270, size: 56, at: 0 },
          { type: 'phone', name: 'focus-screen', y: 380, w: 450, at: 0 },
          { type: 'note', text: COVER_NOTE, y: 1400, at: 0.2 },
        ],
      },
      {
        sec: 4.6,
        items: [
          { type: 'center', text: '終わったら、その場で一行メモ。', y: 270, size: 56, at: 0 },
          { type: 'phone', name: 'focus-done-screen', y: 380, w: 450, at: 0 },
          { type: 'note', text: COVER_NOTE, y: 1400, at: 0.2 },
        ],
      },
      {
        sec: 4.0,
        items: [
          { type: 'art', name: 'personBook', x: 420, y: 400, w: 240, at: 0, dur: 0.8 },
          { type: 'eyebrow', text: '1 週間後', y: 930, at: 0 },
          { type: 'center', text: 'これからは、\n読んだ 15 分が、\nいつかの答えになる。', y: 990, size: 74, at: 0 },
        ],
      },
      LINE_FREE,
      LINE_END,
    ],
  },
];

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
