#!/usr/bin/env node
// 📮 今週の投稿キット → スマホで開く毎日の投稿のページ（2026-11-29 オーナー「毎日すぐにパッとできるように」）。
//   node scripts/marketing/post-kit.mjs [company/weekly/<月曜>.md]   （省くと company/weekly/ のいちばん新しいキット）
//   → public/note-kit/post/index.html（いちばん新しい週）・public/note-kit/post/<月曜>.html・使う画像を public/note-kit/post/img/ に写す。
//   開く: https://orime.vercel.app/note-kit/post/index.html（検索に出さない＝robots の /note-kit/）。
//   文はボタンでコピー・X と Threads は本文入りで開く・画像は「画像を保存」で写真へ・出したら「済」（端末に覚える）。
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseKit, isoOf, noteNumbersByKey, noteTagsOf, latestKitMonday, kitFileFor } from './postKit.js';

const KIT_DIR = 'company/weekly';
const arg = process.argv[2];
// 省いたときは、いちばん新しい月曜のキット（同じ週に 2 つあれば止める＝予約・動画づくりと同じ 1 つを読む）
const picked = arg ? { file: basename(arg) } : kitFileFor(readdirSync(KIT_DIR), latestKitMonday(readdirSync(KIT_DIR)));
if (!picked.file) { console.error(`✗ ${picked.error}`); process.exit(1); }
const file = arg || join(KIT_DIR, picked.file);
const monday = basename(file, '.md');
const kit = parseKit(readFileSync(file, 'utf8'));
if (!kit.days.length) { console.error(`✗ ${file}: 「## N. MM/DD（曜）…」の日が見つかりません（形は company/weekly/2026-11-30.md）`); process.exit(1); }
kit.days.forEach((d) => { d.iso = isoOf(monday, d.date); });
// 自動で予約される日か（2026-12-03 SNS の自動運転）: 承認済みの週・または承認の要らない日。手で出して二重にならないよう、ページに出す
{
  const { isApproved, publishPlan, kitVideoNames } = await import('./snsPublish.js');
  const approvals = existsSync('company/weekly/approved.json') ? JSON.parse(readFileSync('company/weekly/approved.json', 'utf8')) : {};
  // 投稿ごとに、自動で予約されるか（動画は置き場に上がる前提で見る）。止められる投稿（【 】・返信つき・X の動画・カルーセル）は手で
  const fake = Object.fromEntries(kitVideoNames(kit).map((n) => [n, { video: 'v', poster: 'p' }]));
  kit.days.forEach((d) => {
    d.auto = isApproved(approvals, monday.slice(0, 10), d.iso);
    d.autoSlots = d.auto ? publishPlan({ kit, monday: monday.slice(0, 10), iso: d.iso, media: fake, approvals }).jobs.map((j) => j.slot) : [];
  });
}
// note に付けるハッシュタグ（2026-12-03 オーナー「ここに入れるべきタグを入れてほしい」）: 下書きのキー → 説明書の番号 → その記事の「ハッシュタグ（案）」
{
  const byKey = noteNumbersByKey(existsSync('company/note/board.md') ? readFileSync('company/note/board.md', 'utf8') : '');
  const MAN = 'company/note/manual';
  for (const d of kit.days) {
    const key = (String(d.noteUrl || '').match(/\/n\/(n[0-9a-z]+)/) || [])[1];
    const nn = key && byKey[key];
    const f = nn && existsSync(MAN) ? readdirSync(MAN).find((x) => x.startsWith(`${nn}-`) && x.endsWith('.md')) : null;
    if (f) d.noteTags = noteTagsOf(readFileSync(join(MAN, f), 'utf8'));
  }
}

const OUT = 'public/note-kit/post';
mkdirSync(join(OUT, 'img'), { recursive: true });
const SEARCH = ['company/note/manual/images', 'company/note/stories', 'company/note/announce', 'scripts/marketing/explainer/scenes', join(KIT_DIR, 'img', monday)];
const missing = [];
for (const d of kit.days) for (const p of Object.values(d.posts)) {
  if (!p.image) continue;
  const src = SEARCH.map((dir) => join(dir, p.image)).find((f) => existsSync(f));
  if (src) copyFileSync(src, join(OUT, 'img', p.image));
  else missing.push(`${d.date} ${p.image}`);
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const data = JSON.stringify({ monday, days: kit.days }).replace(/</g, '\\u003c');
const range = `${kit.days[0].date}〜${kit.days.at(-1).date}`;
const html = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<title>orime 毎日の投稿</title>
<link rel="stylesheet" href="post.css">
</head><body>
<main class="wrap">
<h1>今日の投稿</h1>
<p class="sub">${esc(range)}・上から順に出す。出したら「済」。</p>
<nav class="days" id="days" aria-label="日"></nav>
<div id="day"></div>
</main>
<div class="toast" id="toast" role="status" aria-live="polite"></div>
<script type="application/json" id="kit">${data}</script>
<script src="post.js"></script>
</body></html>
`;
writeFileSync(join(OUT, `${monday}.html`), html);
// 月曜の日付だけの名前でも開ける（承認のお知らせのリンク・2026-12-03）
if (monday.length > 10) writeFileSync(join(OUT, `${monday.slice(0, 10)}.html`), html);
// --artifact <ファイル>: claude.ai のアーティファクト用（外枠なし・CSS と JS を中に入れる・画像は img/ を一緒に出す）
const ai = process.argv.indexOf('--artifact');
if (ai > 0 && process.argv[ai + 1]) {
  const css = readFileSync(join(OUT, 'post.css'), 'utf8');
  const js = readFileSync(join(OUT, 'post.js'), 'utf8');
  const body = html.split('<body>')[1].split('</body>')[0].replace('<script src="post.js"></script>', `<script>${js}</script>`);
  writeFileSync(process.argv[ai + 1], `<title>orime 毎日の投稿</title>\n<meta name="claude:viewport-fit-sides" content="cover">\n<style>${css}</style>\n${body}`);
  console.log(`✓ ${process.argv[ai + 1]}（アーティファクト用）`);
}
// index.html（いま開くページ）は、まだ始まっていない週では上書きしない（2026-12-03・来週の分を先に作っても今週のページが消えない）
const todayJst = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
if (kit.days[0].iso <= todayJst || !existsSync(join(OUT, 'index.html'))) {
  writeFileSync(join(OUT, 'index.html'), html);
  console.log(`✓ ${OUT}/index.html（${range}・${kit.days.length} 日）`);
} else console.log(`✓ ${OUT}/${monday}.html（${range}・${kit.days.length} 日・まだ始まっていない週なので index.html は今のまま）`);
if (missing.length) { console.log(`⚠ 画像が見つかりません: ${missing.join('・')}`); process.exitCode = 1; }
