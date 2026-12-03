#!/usr/bin/env node
// 🎥 説明の動画に入れる「本物のアプリの動き」を、お試しモードから短い動画で撮る（2026-12-03 オーナー「無料の範囲でできることを・続けて」）。
//   止めた切り抜き（capture-shots.mjs）の代わりに、押した・流れて出た・一覧に入った、までを数秒で見せる。
//   npm run demo（別のターミナル）→ node scripts/marketing/explainer/capture-clips.mjs [名前…]
//   → scripts/marketing/explainer/clips/<名前>.mp4（リポジトリに入れる・小さい）。動画では「画面は見本です。…」を一緒に出す（reels.mjs の clip）。
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { useRealCovers } from '../demoCovers.mjs';
import { findFfmpeg } from '../finish-video.mjs';

const BASE = process.env.BASE || 'http://localhost:5173';
const OUT = join('scripts', 'marketing', 'explainer', 'clips');
const TMP = join('marketing-out', 'clip-raw');
mkdirSync(OUT, { recursive: true });
mkdirSync(TMP, { recursive: true });
const exe = process.env.PW_EXE || '/opt/pw-browsers/chromium';
const browser = await chromium.launch({ executablePath: exe }).catch(() => chromium.launch({ channel: 'chrome' }));
const ffmpeg = await findFfmpeg();
const W = 390; const H = 844; const SCALE = 2;

// お試しモードだけの注記（「お試しモードの応答」）は、出るたびに隠す（宣伝の画面に写さない）
const HIDE_DEMO_NOTE = `new MutationObserver(() => {
  const has = (el) => (el.textContent || '').includes('お試しモードの応答');
  for (const el of document.querySelectorAll('body *')) if (has(el) && ![...el.children].some(has) && el.style.display !== 'none') el.style.display = 'none';
}).observe(document, { childList: true, subtree: true, characterData: true });`;

/** 1 本の動きを撮る。run(page, mark) の中で mark('start') / mark('end') を呼んだ間だけを残す。
 *  Playwright の録画は高精細（deviceScaleFactor 2）で撮れない（左上 4 分の 1 になる）ので、Chrome の画面配信（screencast）でコマを集め、
 *  時刻どおりに並べて 30 fps の動画にする。 */
async function clip(name, run) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE, locale: 'ja-JP', colorScheme: 'light' });
  await useRealCovers(ctx);
  await ctx.addInitScript(HIDE_DEMO_NOTE);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', async (f) => {
    frames.push({ t: f.metadata.timestamp, data: f.data });
    try { await cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }); } catch { /* 閉じた後 */ }
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W * SCALE, maxHeight: H * SCALE, everyNthFrame: 1 });
  const marks = {};
  const taps = [];
  // 押した所と時刻を残す（動画で指の波紋を出す）
  const tap = async (locator) => {
    const b = await locator.boundingBox();
    if (b) taps.push({ t: Date.now() / 1000, x: (b.x + b.width / 2) / W, y: (b.y + b.height / 2) / H });
    await locator.click();
  };
  let crop = null; // 画面の一部だけを大きく見せるとき（CSS の px）
  await run(page, (k) => { marks[k] = Date.now() / 1000; }, tap, (b) => { crop = b; });
  await page.waitForTimeout(200);
  await cdp.send('Page.stopScreencast');
  await ctx.close();
  // 印の間のコマを、次のコマまでの長さつきで並べる（画面が変わらない間はコマが来ないので、前のコマを伸ばす）
  const dir = join(TMP, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const inRange = frames.filter((f, k) => f.t <= marks.end && (frames[k + 1]?.t ?? Infinity) >= marks.start);
  if (!inRange.length) throw new Error(`${name}: コマが撮れませんでした`);
  const list = [];
  inRange.forEach((f, k) => {
    const file = join(dir, `${String(k).padStart(5, '0')}.jpg`);
    writeFileSync(file, Buffer.from(f.data, 'base64'));
    const from = Math.max(f.t, marks.start);
    const to = Math.min(inRange[k + 1]?.t ?? marks.end, marks.end);
    list.push(`file '${resolve(file)}'`, `duration ${Math.max(0.001, to - from).toFixed(4)}`);
  });
  list.push(`file '${resolve(join(dir, `${String(inRange.length - 1).padStart(5, '0')}.jpg`))}'`);
  writeFileSync(join(dir, 'list.txt'), list.join('\n'));
  const out = join(OUT, `${name}.mp4`);
  const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'),
    '-vf', `fps=30,scale=${W * SCALE}:${H * SCALE}:flags=lanczos${crop ? `,crop=${even(crop.width * SCALE)}:${even(crop.height * SCALE)}:${Math.round(crop.x * SCALE)}:${Math.round(crop.y * SCALE)}` : ''},format=yuv420p`, '-c:v', 'libx264', '-crf', '20', '-preset', 'slow', '-an', '-movflags', '+faststart', out], { encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr}`);
  const dur = marks.end - marks.start;
  // 押した所は、切り抜いた枠の中の割合に直す（枠の外を押したものは出さない）
  const box = crop || { x: 0, y: 0, width: W, height: H };
  const tapsRel = taps.filter((x) => x.t >= marks.start && x.t <= marks.end)
    .map((x) => ({ t: Math.round((x.t - marks.start) * 100) / 100, x: (x.x * W - box.x) / box.width, y: (x.y * H - box.y) / box.height }))
    .filter((x) => x.x >= 0 && x.x <= 1 && x.y >= 0 && x.y <= 1)
    .map((x) => ({ ...x, x: Math.round(x.x * 1000) / 1000, y: Math.round(x.y * 1000) / 1000 }));
  writeFileSync(join(OUT, `${name}.json`), JSON.stringify({ duration: Math.round(dur * 100) / 100, width: even(box.width * SCALE), height: even(box.height * SCALE), taps: tapsRel }, null, 1));
  console.log(`✓ ${out}（${dur.toFixed(1)} 秒・コマ ${inRange.length}）`);
}

const even = (n) => Math.round(n / 2) * 2;
const ASK = 'textarea[aria-label="相談したいこと"]';
async function toAnswer(page, question) {
  await page.goto(`${BASE}/?seen=all`);
  await page.locator('nav button[aria-label="相談"]').click();
  await page.locator(ASK).fill(question);
  await page.locator('button[aria-label="送信"]').click();
  await page.locator(ASK).evaluate((el) => el.blur());
}

const CLIPS = {
  // 答えが流れて出る（「ここで答えと行動を」を押してから、明日からできる一歩が出きるまで）
  'consult-stream': async (page, mark, tap) => {
    await toAnswer(page, '部下の報告がいつも遅くて、困っています');
    const decide = page.locator('button:has-text("ここで答えと行動を") >> nth=-1');
    await decide.waitFor({ timeout: 30000 });
    await decide.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    mark('start');
    await page.waitForTimeout(250);
    await tap(decide);
    await page.locator('[aria-label="相談への答え"]:not([aria-busy]) button:has-text("行動に追加")').last().waitFor({ timeout: 40000 });
    await page.locator('button:has-text("行動に追加")').last().scrollIntoViewIfNeeded();
    await page.waitForTimeout(900);
    mark('end');
  },
  // 「行動に追加」を押す → 知らせ → 振り返りの「行動」に入っている
  'add-action': async (page, mark, tap) => {
    await toAnswer(page, '部下の報告がいつも遅くて、困っています');
    await page.locator('button:has-text("ここで答えと行動を") >> nth=-1').click({ timeout: 30000 });
    const add = page.locator('[aria-label="相談への答え"]:not([aria-busy]) button:has-text("行動に追加")').last();
    await add.waitFor({ timeout: 40000 });
    await add.scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    mark('start');
    await page.waitForTimeout(500);
    await tap(add);
    await page.waitForTimeout(1300);
    await tap(page.locator('nav button[aria-label="振り返り"]'));
    await page.waitForTimeout(1900);
    mark('end');
  },
  // 思い出しカード: 「メモを見る」でめくる → 自分のメモと本が出る（カードのまわりだけを大きく）
  'recall-flip': async (page, mark, tap, setCrop) => {
    await page.goto(`${BASE}/?seen=all`);
    await page.locator('nav button[aria-label="振り返り"]').click();
    await page.locator('button[role=tab]:has-text("メモ")').click();
    const cue = page.locator('[data-recall-cue]').first();
    await cue.waitFor({ timeout: 20000 });
    await cue.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(700);
    const top = await cue.boundingBox();
    mark('start');
    await page.waitForTimeout(700);
    await tap(page.locator('button:has-text("メモを見る")').first());
    await page.waitForTimeout(1600);
    const d = await page.locator('button:has-text("覚えた")').first().boundingBox();
    setCrop({ x: 4, y: Math.max(0, top.y - 16), width: W - 8, height: Math.min(H - Math.max(0, top.y - 16), d.y + d.height + 16 - Math.max(0, top.y - 16)) });
    await page.waitForTimeout(400);
    mark('end');
  },
  // AI 選書: 「合っている」→ 実在を確かめる間 → 本のカードが出る
  'advisor-rec': async (page, mark, tap) => {
    await page.goto(`${BASE}/?seen=all`);
    await page.locator('nav button[aria-label="相談"]').click();
    await page.locator('button[role=tab]:has-text("AI 選書")').click();
    await page.locator('textarea[aria-label="AI 選書への相談内容"]').fill('仕事が回らず、いつも時間が足りません');
    await page.locator('button[aria-label="本を探す"]').click();
    await page.locator('[aria-label^="答えの候補"] button:has-text("大事なことほど後回しになる")').click({ timeout: 30000 });
    await page.locator('button[aria-label="答える"]').click();
    await page.locator('[aria-label^="答えの候補"] button:has-text("夕方に自分の仕事を進めたい")').click({ timeout: 30000 });
    await page.locator('button[aria-label="答える"]').click();
    const ok = page.locator('button:has-text("合っている")');
    await ok.waitFor({ timeout: 30000 });
    await ok.scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);
    mark('start');
    await page.waitForTimeout(300);
    await tap(ok);
    const add = page.locator('button:has-text("読みたいに追加")').first();
    await add.waitFor({ timeout: 40000 });
    await page.waitForTimeout(700);
    await page.locator('text=なぜあなたに').first().evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'smooth' }));
    await page.waitForTimeout(1600);
    mark('end');
  },
  // 目標: 道のりと読む本をゆっくり下へ
  'goal-road': async (page, mark) => {
    await page.goto(`${BASE}/?seen=all&goals=on`);
    await page.locator('nav button[aria-label="振り返り"]').click();
    await page.locator('button[role=tab]:has-text("行動")').click();
    await page.locator('button.goal-entry').click();
    const road = page.locator('#rm-road');
    await road.waitFor({ timeout: 30000 });
    await road.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.evaluate(() => { const sc = [...document.querySelectorAll('*')].find((e) => e.scrollTop > 0 && e.scrollHeight > e.clientHeight + 10); if (sc) sc.scrollTop -= 16; });
    await page.waitForTimeout(700);
    mark('start');
    await page.waitForTimeout(600);
    await page.mouse.move(W / 2, H / 2);
    for (let i = 0; i < 26; i += 1) { await page.mouse.wheel(0, 18); await page.waitForTimeout(60); }
    await page.waitForTimeout(900);
    mark('end');
  },
  // 読む: 15 分を選んで「はじめる」→ 本と残り時間だけの画面
  'focus-start': async (page, mark, tap) => {
    await page.goto(`${BASE}/?seen=all&focus=start`);
    const start = page.locator('button:has-text("はじめる")').last();
    await start.waitFor({ timeout: 20000 });
    await page.waitForTimeout(800);
    mark('start');
    await page.waitForTimeout(300);
    await tap(page.locator('button:has-text("15 分")').last());
    await page.waitForTimeout(500);
    await tap(start);
    await page.waitForTimeout(2600);
    mark('end');
  },
  // 読み終える: 「おわる」を長押し → 今日読んだ時間と「メモを書く」
  'focus-done': async (page, mark, tap) => {
    await page.goto(`${BASE}/?seen=all&focus=start`);
    const start = page.locator('button:has-text("はじめる")').last();
    await start.waitFor({ timeout: 20000 });
    await start.click();
    const end = page.locator('button[aria-label^="おわる"]').last();
    await end.waitFor({ timeout: 20000 });
    await page.waitForTimeout(1500);
    mark('start');
    await page.waitForTimeout(300);
    const b = await end.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    // 長押し（約 1 秒）。波紋は押しはじめに
    await tap({ boundingBox: async () => b, click: async () => { await page.mouse.down(); await page.waitForTimeout(1300); await page.mouse.up(); } });
    await page.waitForTimeout(2200);
    mark('end');
  },
};

const names = process.argv.slice(2).filter((a) => !a.startsWith('--'));
try {
  for (const [name, run] of Object.entries(CLIPS)) if (!names.length || names.includes(name)) await clip(name, run);
} finally {
  await browser.close();
  try { for (const f of readdirSync(TMP)) rmSync(join(TMP, f), { force: true }); } catch { /* なし */ }
}

