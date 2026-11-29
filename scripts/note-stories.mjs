#!/usr/bin/env node
// 📘 note の説明書を Instagram のストーリーに載せる画像（1080×1920）を 11 枚と、ハイライトの表紙を書き出す（2026-11-29）。
//   FONT_DIR=<@fontsource の置き場> node scripts/note-stories.mjs [番号…]
//   → company/note/stories/NN-story.png・cover.png（public/note-kit/stories/ にも写す＝Mac の localhost から開ける）
//   中身は見出し画像と同じ（scripts/noteHeaders.js）。型は company/note/stories/story.html。
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { NOTE_HEADERS } from './noteHeaders.js';

const only = process.argv.slice(2);
const SRC = pathToFileURL(resolve('company/note/stories/story.html')).href;
const OUT = 'company/note/stories';
const PUB = 'public/note-kit/stories';
mkdirSync(PUB, { recursive: true });
const exe = process.env.PW_EXE || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch(exe ? { executablePath: exe } : { channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
if (process.env.FONT_DIR) {
  const css = ['noto-serif-jp/700.css', 'noto-sans-jp/400.css'].map((f) => pathToFileURL(resolve(process.env.FONT_DIR, f)).href);
  await page.addInitScript((hrefs) => { document.addEventListener('DOMContentLoaded', () => hrefs.forEach((h) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = h; document.head.appendChild(l); })); }, css);
}
const shot = async (url, name) => {
  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/${name}` });
  copyFileSync(`${OUT}/${name}`, `${PUB}/${name}`);
  console.log(`✓ ${OUT}/${name}`);
};
for (const x of NOTE_HEADERS) {
  if (only.length && !only.includes(x.n)) continue;
  // 00 の写真の本（実在の表紙）は載せない＝写真だけ
  const pos = x.covers ? 'center 100%' : x.pos; // 00 は本の表紙を外すと机だけになるので、ペンと眼鏡の写る下のほう
  await shot(`${SRC}?${new URLSearchParams({ p: x.p, pos, no: x.no, h: x.h, s: x.s })}`, `${x.n}-story.png`);
}
if (!only.length || only.includes('cover')) await shot(`${SRC}?k=cover`, 'cover.png');
await browser.close();
