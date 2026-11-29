#!/usr/bin/env node
// 🏪 App Store の 1 枚目（概念の 1 枚・company/appstore-screenshots/first/index.html）を 6.9／6.5 インチの PNG に書き出す（2026-11-29）。
//   node scripts/appstore-first.mjs
//   表紙（cover-1.jpg・cover-2.jpg）と画面（screen.png）を同じフォルダに置いてから流す。無ければ仮の絵で書き出す。
//   Mac はヒラギノで、Linux は Noto（FONT_DIR に @fontsource の noto-serif-jp・noto-sans-jp を入れた node_modules/@fontsource）で描く。
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

// 引数: [型の HTML] [書き出す名前]（既定は 1 枚目の見本 B）。作り直しの型は company/appstore-screenshots/v2/<番号>.html。
const [srcArg, nameArg] = process.argv.slice(2);
const SRC = resolve(srcArg || 'company/appstore-screenshots/first/index.html');
const NAME = nameArg || 'base-1-first';
const OUT = 'company/launch-2026-11/screenshots';
const SIZES = [{ name: '6.9in-1320x2868', w: 1320, h: 2868 }, { name: '6.5in-1284x2778', w: 1284, h: 2778 }];
const exe = process.env.PW_EXE || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch(exe ? { executablePath: exe } : { channel: 'chrome' });
mkdirSync(OUT, { recursive: true });
for (const s of SIZES) {
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h } });
  if (process.env.FONT_DIR) {
    const css = ['noto-serif-jp/700.css', 'noto-sans-jp/400.css'].map((f) => pathToFileURL(resolve(process.env.FONT_DIR, f)).href);
    await page.addInitScript((hrefs) => { document.addEventListener('DOMContentLoaded', () => hrefs.forEach((h) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = h; document.head.appendChild(l); })); }, css);
  }
  await page.goto(pathToFileURL(SRC).href, { waitUntil: 'load' });
  await page.evaluate((k) => document.documentElement.style.setProperty('--k', String(k)), s.w / 1320);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
  const file = `${OUT}/${NAME}-${s.name}.png`;
  // 6.5 インチ（1284×2778）は 6.9 インチと縦横の比が少し違う。幅で縮めて、下の余り（約 12px）は切る＝規格どおりの大きさにする（2026-11-29 ui-critic）。
  await page.screenshot({ path: file, clip: { x: 0, y: 0, width: s.w, height: s.h } });
  console.log(`✓ ${file}`);
  await page.close();
}
await browser.close();
