#!/usr/bin/env node
// 🌍 LP の写真を、App Store のプレビュー（1.0.2）と同じ世界で書き出す（2026-11-29 オーナー「全体的にプレビューの際に統一した世界線に合わせにいきたい」）。
//   FONT_DIR=<@fontsource の置き場> node scripts/lp-world.mjs [名前…]  → public/lp/world-<名前>-<480|960|1440>.webp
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
export const LP_WORLD = [
  // 1 枚目と同じ: 机の上の『嫌われる勇気』『イシューからはじめよ』と、自分 → 2 冊 → 自分 の会話。
  { name: 'hero', src: '1b.html', clip: { x: 40, y: 700, w: 1240, h: 1640 }, outW: 1240 },
  // たとえば、こんな相談。: 会話の相手の『考え方』が机に。
  { name: 'scene', w: 1440, h: 1800, p: 'P1', pos: 'center 30%', books: '考え方.jpg@430,520,560,-6' },
  // 答えのもとは、あなたのメモ。: 付箋と鉛筆の線の入った、開いた本（プレビューの 4 枚目）。
  { name: 'basis', w: 1440, h: 1080, p: 'P4', pos: 'center 20%' },
  // メモがゼロでも、今日から。: 家の本棚（プレビューの 2 枚目）。
  { name: 'zero', w: 1440, h: 1080, p: 'P2', pos: 'center 35%' },
  // 薦めたい本は、リンク 1 つで。: 2 人の机（プレビューの 8 枚目）に、薦めたい本。
  { name: 'social', w: 1440, h: 1080, p: 'P8', pos: 'center', books: '考え方.jpg@560,330,300,8' },
  // 最後: 窓ぎわの席の本とカップ（プレビューの 7 枚目）。
  { name: 'final', w: 1440, h: 810, p: 'P7', pos: 'center 70%' },
];

const only = process.argv.slice(2);
const exe = process.env.PW_EXE || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined);
const browser = await chromium.launch(exe ? { executablePath: exe } : { channel: 'chrome' });
const tmp = mkdtempSync(path.join(tmpdir(), 'lp-world-'));
try {
  for (const x of LP_WORLD) {
    if (only.length && !only.includes(x.name)) continue;
    let page, clip, outW;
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
    for (const w of [480, 960, 1440]) {
      if (w > outW && w !== 480) continue;
      execFileSync('convert', [png, '-resize', `${w}x`, '-quality', '80', '-define', 'webp:method=6', path.resolve(`public/lp/world-${x.name}-${w}.webp`)]);
    }
    console.log(`✓ world-${x.name} ${clip.width}×${clip.height}`);
  }
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
