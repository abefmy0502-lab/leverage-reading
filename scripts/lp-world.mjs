#!/usr/bin/env node
// 🌍 LP の写真を、App Store のプレビュー（1.0.2）と同じ世界で書き出す（2026-11-29 オーナー「全体的にプレビューの際に統一した世界線に合わせにいきたい」）。
//   FONT_DIR=<@fontsource の置き場> node scripts/lp-world.mjs [名前…]  → public/lp/world-<名前>-<480|960>.webp
//   hero はプレビューの 1 枚目（company/appstore-screenshots/v2/1b.html）の写真の所だけ（本 2 冊と会話）。
//   ほかは company/appstore-screenshots/v2/world.html（本物の写真＋本物の表紙・文字なし）。
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path, { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const V2 = resolve('company/appstore-screenshots/v2');
// w×h は書き出す元の大きさ（1440 幅で書き出せるよう、元は 1440 以上）。
// 元の写真は約 1024 幅なので、引き伸ばさない大きさ（幅 1024 まで）で書き出す（2026-11-29 ui-critic「引き伸ばしたぼけ」）。
export const LP_WORLD = [
  // たとえば、こんな相談。: 会話の相手の『考え方』が机に（広い画面の左の列・420 幅）。
  { name: 'scene', w: 1024, h: 1280, p: 'P1', pos: 'center 30%', books: '考え方.jpg@300,360,400,-6' },
  // 答えのもとは、あなたのメモ。: プレビューの 4 枚目そのもの（開いた本の上に「根拠を見る」）から写真の所を切る（ui-critic「ぼけた頁だけでは何も語らない」）。
  { name: 'basis', crop: { file: 'company/launch-2026-11/screenshots-1.0.2/4-6.9in-1320x2868.png', x: 0, y: 760, w: 1320, h: 1840 } },
  // 最後: 窓ぎわの席の本とカップ（プレビューの 7 枚目）。16:9。
  { name: 'final', w: 1024, h: 576, p: 'P7', pos: 'center 72%' },
];

const only = process.argv.slice(2);
const exe = process.env.PW_EXE || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch(exe ? { executablePath: exe } : { channel: 'chrome' });
const tmp = mkdtempSync(path.join(tmpdir(), 'lp-world-'));
try {
  for (const x of LP_WORLD) {
    if (only.length && !only.includes(x.name)) continue;
    let page, clip, outW;
    if (x.crop) {
      const c = x.crop;
      const png = path.join(tmp, `${x.name}.png`);
      execFileSync('convert', [resolve(c.file), '-crop', `${c.w}x${c.h}+${c.x}+${c.y}`, '+repage', png]);
      for (const w of [480, 960]) execFileSync('convert', [png, '-resize', `${w}x`, '-quality', '82', '-define', 'webp:method=6', path.resolve(`public/lp/world-${x.name}-${w}.webp`)]);
      console.log(`✓ world-${x.name} ${c.w}×${c.h}（プレビューから）`);
      continue;
    }
    if (x.src) {
      page = await browser.newPage({ viewport: { width: 1320, height: 2868 } });
      if (process.env.FONT_DIR) {
        const css = ['noto-serif-jp/600.css', 'noto-serif-jp/700.css', 'noto-sans-jp/400.css'].map((f) => pathToFileURL(resolve(process.env.FONT_DIR, f)).href);
        await page.addInitScript((hrefs) => { document.addEventListener('DOMContentLoaded', () => hrefs.forEach((h) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = h; document.head.appendChild(l); })); }, css);
      }
      await page.goto(pathToFileURL(path.join(V2, x.src)).href, { waitUntil: 'load' });
      // 見出しの帯は LP の HTML が受け持つので隠す（写真の所だけ）
      await page.addStyleTag({ content: '.band,.cap{display:none!important}' });
      clip = { x: x.clip.x, y: x.clip.y, width: x.clip.w, height: x.clip.h };
      outW = x.outW;
    } else {
      page = await browser.newPage({ viewport: { width: x.w, height: x.h } });
      const qs = new URLSearchParams({ w: String(x.w), h: String(x.h), p: x.p, pos: x.pos || 'center', books: x.books || '' });
      await page.goto(`${pathToFileURL(path.join(V2, 'world.html')).href}?${qs}`, { waitUntil: 'load' });
      clip = { x: 0, y: 0, width: x.w, height: x.h };
      outW = x.w;
    }
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    const png = path.join(tmp, `${x.name}.png`);
    await page.screenshot({ path: png, clip });
    await page.close();
    for (const w of [480, 960]) {
      execFileSync('convert', [png, '-resize', `${w}x`, '-quality', '80', '-define', 'webp:method=6', path.resolve(`public/lp/world-${x.name}-${w}.webp`)]);
    }
    console.log(`✓ world-${x.name} ${clip.width}×${clip.height}`);
  }
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
