#!/usr/bin/env node
// 📘 note の説明書の図を書き出す（2026-11-29 オーナー「足りないものは新たに orime の世界観を大切にしてイラストや図を作成して」）。
//   FONT_DIR=<@fontsource の置き場> node scripts/note-figures.mjs [名前…]  → company/note/manual/images/fig-<名前>.png（幅 1280）
//   図の中身は company/note/manual/figures/<名前>.html（共通の見た目は fig.css）。事実は各記事・SPEC と同じ（数の変わるものは書かない）。
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const DIR = resolve('company/note/manual/figures');
const OUT = 'company/note/manual/images';
const only = process.argv.slice(2);
const names = readdirSync(DIR).filter((f) => f.endsWith('.html')).map((f) => f.replace(/\.html$/, ''));
const exe = process.env.PW_EXE || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch(exe ? { executablePath: exe } : { channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
if (process.env.FONT_DIR) {
  const css = ['noto-serif-jp/700.css', 'noto-sans-jp/400.css', 'noto-sans-jp/600.css'].map((f) => pathToFileURL(resolve(process.env.FONT_DIR, f)).href);
  await page.addInitScript((hrefs) => { document.addEventListener('DOMContentLoaded', () => hrefs.forEach((h) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = h; document.head.appendChild(l); })); }, css);
}
for (const n of names) {
  if (only.length && !only.includes(n)) continue;
  await page.goto(pathToFileURL(`${DIR}/${n}.html`).href, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  const el = await page.$('.fig');
  await el.screenshot({ path: `${OUT}/fig-${n}.png` });
  console.log(`✓ ${OUT}/fig-${n}.png`);
}
await browser.close();
