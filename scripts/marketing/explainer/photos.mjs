#!/usr/bin/env node
// 🖼 動画の場面の写真（2026-12-03 オーナー「画像生成は私がやる・費用はかけたくない」）。
//   オーナーが ChatGPT（無料の範囲）で作った画像を marketing-out/scenes/<名前>.png（jpg・webp も）に置くと、
//   動画のその場面の背景（back）・下半分（bottom）・上半分（top）に敷かれ、ゆっくり寄る。置いていなければ今までの絵のまま（fallback）。
//   npm run mkt:photos → まだ無い写真と、ChatGPT に貼る指示文の一覧（marketing-out/scenes/PROMPTS.md にも書き出す）。
//   決まり: 人の顔は映さない（後ろ姿か手元だけ）・実在の人に似せない・文字/ロゴ/本の表紙の絵/書名を入れない（本は無地）。
//          AI で作った画像を使った投稿は「AI 情報」のラベルを付ける（docs/ai-marketing-automation.md §1-4）。
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const SCENE_DIRS = [process.env.MKT_SCENES_DIR || join('marketing-out', 'scenes'), join('scripts', 'marketing', 'explainer', 'scenes')];

// どの写真にも付ける決まりの文（画の質をそろえ、決まりを守らせる）
export const PHOTO_STYLE = [
  '縦長（2:3・1024×1536）。',
  '写真のようにリアル。映画のワンシーンのような、やわらかく暖かい光（生成り色と栗色が主役・彩度は控えめ）。浅い被写界深度で背景はぼける。',
  '人の顔は映さない（映すなら後ろ姿か手元だけ）。実在の人に似せない。',
  '画像の中に文字・数字・ロゴ・看板・本の書名や表紙の絵を入れない（本は無地の表紙と無地の背表紙だけ）。',
  '画面の上 3 分の 1 は、明るく静かな余白（あとで字を重ねる）。',
].join('');

export const PHOTOS = {
  'cafe-morning': { use: 'もしも（冒頭）', prompt: '朝のカフェの窓際。木のテーブルに、開いた本と湯気の立つコーヒー。やわらかい朝の光。手元だけが少し写る。' },
  'shelf-dust': { use: 'もしも（「中身、言えますか？」）', prompt: '本棚に並んだ本の背表紙（すべて無地）。午後の斜めの光と、空気に舞う小さなほこり。少しさびしい空気。' },
  'desk-night': { use: 'もしも・行動（会話の背景）', prompt: '夜 23 時のオフィスのデスク。デスクライトだけが灯り、閉じかけのノートパソコン、手帳、読み終えた本が数冊（表紙は無地）。窓の外に街の夜景のぼけ。人はいない。' },
  'meeting-room': { use: '1on1（冒頭）', prompt: '小さな会議室。テーブルをはさんで向かい合う椅子が 2 つ。テーブルにメモ帳とコーヒーが 2 つ。夕方の光。人はいない。' },
  'conference-eve': { use: '振り返り（会話の背景）', prompt: '会議の前夜の机。資料の束、付箋がたくさん貼られた本（表紙は無地）、ペン、マグカップ。デスクライトの暖かい光。人はいない。' },
  'night-bed': { use: '行動（冒頭「いい本を読んだ。明日から、変わる。」）', prompt: '夜の寝室。ベッドサイドのランプの光、閉じて置かれた読み終えた本（表紙は無地）、眼鏡。静かで満ち足りた空気。人はいない。' },
  'bookstore-table': { use: 'AI 選書（冒頭「書店で」）', prompt: '書店の平台に本が並んでいる（表紙は無地で、生成り・栗色・紺のやさしい色だけ）。店名・看板・値札は映さない。やわらかい店内の光。人はいない。' },
  'book-stack': { use: '目標（冒頭「積読 47 冊」）', prompt: '部屋の床に高く積み上がった本の山（表紙も背表紙も無地）。横に書店の紙袋（ロゴなし）。明るい昼の部屋。少し笑える空気。人はいない。' },
};

export const photoPrompt = (name) => `${PHOTOS[name]?.prompt || ''}\n${PHOTO_STYLE}`;

/** 置いてある写真のファイル。無ければ null */
export function photoFile(name, dirs = SCENE_DIRS) {
  for (const d of dirs) for (const ext of ['png', 'jpg', 'jpeg', 'webp']) {
    const f = resolve(d, `${name}.${ext}`);
    if (existsSync(f)) return f;
  }
  return null;
}

/** 台本で使っている写真の名前（重なりなし） */
export function photosInReels(reels) {
  const out = new Set();
  for (const r of reels) for (const sc of r.scenes) for (const it of sc.items) if (it.type === 'photo') out.add(it.name);
  return [...out];
}

export function promptsMarkdown(names, dirs = SCENE_DIRS) {
  const lines = ['# 動画の場面の写真（ChatGPT に貼る指示文）', '',
    `作った画像は ${dirs[0]}/<名前>.png に保存（名前はそのまま）。置けば、次の書き出しから入る。無料の範囲で 1 日に数枚ずつで大丈夫（無い写真の場面は、今までの絵のまま）。`, ''];
  for (const n of names) {
    lines.push(`## ${n}${photoFile(n, dirs) ? '（置いてあります）' : ''}`, `使う所: ${PHOTOS[n]?.use || ''}`, '', '```', photoPrompt(n), '```', '');
  }
  return lines.join('\n');
}

if (process.argv[1] && process.argv[1].endsWith('photos.mjs')) {
  const { REELS } = await import('./reels.mjs');
  const names = photosInReels(REELS);
  const missing = names.filter((n) => !photoFile(n));
  mkdirSync(SCENE_DIRS[0], { recursive: true });
  const md = join(SCENE_DIRS[0], 'PROMPTS.md');
  writeFileSync(md, promptsMarkdown(names));
  console.log(`写真 ${names.length} 枚のうち、まだ無いのは ${missing.length} 枚: ${missing.join('・') || 'なし'}`);
  console.log(`ChatGPT に貼る指示文: ${md}`);
}
