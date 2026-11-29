#!/usr/bin/env node
// 📘 note の説明書の連載を X・Threads で知らせる画像（2026-11-29）。
//   FONT_DIR=<@fontsource の置き場> node scripts/note-announce.mjs → company/note/announce/{x,th}.png（public/note-kit/announce/ にも写す）
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const OUT = 'company/note/announce';
const PUB = 'public/note-kit/announce';
const exe = process.env.PW_EXE || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch(exe ? { executablePath: exe } : { channel: 'chrome' });
mkdirSync(PUB, { recursive: true });
for (const s of [{ k: 'x', w: 1600, h: 900 }, { k: 'th', w: 1080, h: 1350 }]) {
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h } });
  if (process.env.FONT_DIR) {
    const css = ['noto-serif-jp/700.css', 'noto-sans-jp/400.css', 'noto-sans-jp/700.css'].map((f) => pathToFileURL(resolve(process.env.FONT_DIR, f)).href);
    await page.addInitScript((hrefs) => { document.addEventListener('DOMContentLoaded', () => hrefs.forEach((h) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = h; document.head.appendChild(l); })); }, css);
  }
  await page.goto(`${pathToFileURL(resolve(OUT, 'announce.html')).href}?k=${s.k}`, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${s.k}.png` });
  copyFileSync(`${OUT}/${s.k}.png`, `${PUB}/${s.k}.png`);
  await page.close();
  console.log(`✓ ${OUT}/${s.k}.png`);
}
await browser.close();
