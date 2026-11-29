#!/usr/bin/env node
// 📘 note の説明書の見出し画像（1280×670）を 11 枚書き出す（2026-11-29）。
//   FONT_DIR=<@fontsource の置き場> node scripts/note-headers.mjs [番号…]
//   型は company/note/manual/header/header.html・写真は App Store のプレビューと同じ company/appstore-screenshots/photos/P<n>.webp。
//   見出しの言葉は、プレビューと同じ言い方にそろえる（2026-11-29 オーナー「今回のプレビューでの情報を参考に」）。
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

import { NOTE_HEADERS } from './noteHeaders.js';
export { NOTE_HEADERS };

const only = process.argv.slice(2);
const SRC = resolve('company/note/manual/header/header.html');
const OUT = 'company/note/manual/images';
const exe = process.env.PW_EXE || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch(exe ? { executablePath: exe } : { channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1280, height: 670 } });
if (process.env.FONT_DIR) {
  const css = ['noto-serif-jp/700.css', 'noto-sans-jp/400.css'].map((f) => pathToFileURL(resolve(process.env.FONT_DIR, f)).href);
  await page.addInitScript((hrefs) => { document.addEventListener('DOMContentLoaded', () => hrefs.forEach((h) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = h; document.head.appendChild(l); })); }, css);
}
for (const x of NOTE_HEADERS) {
  if (only.length && !only.includes(x.n)) continue;
  const qs = new URLSearchParams({ p: x.p, pos: x.pos, no: x.no, h: x.h, s: x.s, ...(x.covers ? { covers: '1' } : {}) });
  await page.goto(`${pathToFileURL(SRC).href}?${qs}`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  const file = `${OUT}/${x.n}-header.png`;
  await page.screenshot({ path: file });
  console.log(`✓ ${file}`);
}
await browser.close();
