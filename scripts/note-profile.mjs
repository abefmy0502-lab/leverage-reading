#!/usr/bin/env node
// 📘 note のクリエイターページの画像を書き出す（2026-11-29）: アイコン 1024×1024・ヘッダー 2560×1340・マガジンの表紙 1280×670・X のヘッダー 1500×500（SNS のプロフィールにも使う＝company/sns-prep/profiles.md）。
//   FONT_DIR=<@fontsource の置き場> node scripts/note-profile.mjs → company/note/profile/{icon,header,xheader,magazine}.png
//   アイコンとヘッダーは company/note/profile/profile.html、マガジンの表紙は説明書の見出し画像と同じ型（company/note/manual/header/header.html）。
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const OUT = 'company/note/profile';
const exe = process.env.PW_EXE || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch(exe ? { executablePath: exe } : { channel: 'chrome' });
const fonts = async (page) => {
  if (!process.env.FONT_DIR) return;
  const css = ['noto-serif-jp/700.css', 'noto-sans-jp/400.css'].map((f) => pathToFileURL(resolve(process.env.FONT_DIR, f)).href);
  await page.addInitScript((hrefs) => { document.addEventListener('DOMContentLoaded', () => hrefs.forEach((h) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = h; document.head.appendChild(l); })); }, css);
};
const shots = [
  { k: 'icon', w: 1024, h: 1024, url: `${pathToFileURL(resolve(OUT, 'profile.html')).href}?k=icon` },
  { k: 'header', w: 2560, h: 1340, url: `${pathToFileURL(resolve(OUT, 'profile.html')).href}?k=header` },
  { k: 'xheader', w: 1500, h: 500, url: `${pathToFileURL(resolve(OUT, 'profile.html')).href}?k=xheader` },
  { k: 'magazine', w: 1280, h: 670, url: `${pathToFileURL(resolve('company/note/manual/header/header.html')).href}?${new URLSearchParams({ p: 'P1', pos: 'center', covers: '1', no: 'orime の説明書', h: 'できることと、/機能を 1 本ずつ', s: '読んだ本と、会話できる読書メモアプリ。' })}` },
];
for (const s of shots) {
  const page = await browser.newPage({ viewport: { width: s.w, height: s.h } });
  await fonts(page);
  await page.goto(s.url, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${s.k}.png` });
  await page.close();
  console.log(`✓ ${OUT}/${s.k}.png`);
}
await browser.close();
