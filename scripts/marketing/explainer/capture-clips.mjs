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
  await run(page, (k) => { marks[k] = Date.now() / 1000; }, tap);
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
    '-vf', `fps=30,scale=${W * SCALE}:${H * SCALE}:flags=lanczos,format=yuv420p`, '-c:v', 'libx264', '-crf', '20', '-preset', 'slow', '-an', '-movflags', '+faststart', out], { encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr}`);
  const dur = marks.end - marks.start;
  const tapsRel = taps.filter((x) => x.t >= marks.start && x.t <= marks.end).map((x) => ({ t: Math.round((x.t - marks.start) * 100) / 100, x: Math.round(x.x * 1000) / 1000, y: Math.round(x.y * 1000) / 1000 }));
  writeFileSync(join(OUT, `${name}.json`), JSON.stringify({ duration: Math.round(dur * 100) / 100, width: W * SCALE, height: H * SCALE, taps: tapsRel }, null, 1));
  console.log(`✓ ${out}（${dur.toFixed(1)} 秒・コマ ${inRange.length}）`);
}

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
};

const names = process.argv.slice(2).filter((a) => !a.startsWith('--'));
try {
  for (const [name, run] of Object.entries(CLIPS)) if (!names.length || names.includes(name)) await clip(name, run);
} finally {
  await browser.close();
  try { for (const f of readdirSync(TMP)) rmSync(join(TMP, f), { force: true }); } catch { /* なし */ }
}

