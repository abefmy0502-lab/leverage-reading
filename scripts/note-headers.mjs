#!/usr/bin/env node
// 📘 note の説明書の見出し画像（1280×670）を 11 枚書き出す（2026-11-29）。
//   FONT_DIR=<@fontsource の置き場> node scripts/note-headers.mjs [番号…]
//   型は company/note/manual/header/header.html・写真は App Store のプレビューと同じ company/appstore-screenshots/photos/P<n>.webp。
//   見出しの言葉は、プレビューと同じ言い方にそろえる（2026-11-29 オーナー「今回のプレビューでの情報を参考に」）。
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

export const NOTE_HEADERS = [
  { n: '00', p: 'P1', pos: 'center', covers: 1, no: 'orime の説明書｜はじめに', h: '読んだ本と、/会話できる。', s: '今日の一行が、いつかのあなたの答えになる。' },
  { n: '01', p: 'P4', pos: 'center 30%', no: 'orime の説明書 1｜相談', h: '答えのもとは、/あなたのメモ', s: '迷ったとき、読んだ本に聞ける。' },
  { n: '02', p: 'P4', pos: 'center 75%', no: 'orime の説明書 2｜メモの書き方', h: 'メモは、/一行でいい', s: '心に残った一文が、相談相手を育てる。' },
  { n: '03', p: 'P2', pos: 'center 30%', no: 'orime の説明書 3｜本を入れる', h: '本棚を撮るだけで、/まとめて登録', s: '検索・バーコード・ほかのアプリからも。' },
  { n: '04', p: 'P3', pos: 'center', no: 'orime の説明書 4｜行動', h: '話しながら、/明日の一歩を決める', s: '相談の答えが、明日の行動につながる。' },
  { n: '05', p: 'P8', pos: 'center', no: 'orime の説明書 5｜振り返り', h: '忘れた頃に、/戻ってくる', s: '思い出しカードと、読書の記録。' },
  { n: '06', p: 'P5', pos: 'center', no: 'orime の説明書 6｜AI 選書', h: '次に読む 1 冊も、/AI と探す', s: 'あなたに合う本を、読む順番まで。' },
  { n: '07', p: 'P6', pos: 'center 30%', no: 'orime の説明書 7｜積読と読書計画シート', h: '読む前に、/得たいことを書く', s: '積読を、読む理由のある 1 冊に。' },
  { n: '08', p: 'P3', pos: 'center 100%', no: 'orime の説明書 8｜読書中', h: '時間を決めて、/読む', s: '集中モードと、読書の時間。' },
  { n: '09', p: 'P7', pos: 'center', no: 'orime の説明書 9｜読了', h: '心に残った一文を、/1 枚の写真に', s: '読み終えて、3 つの問いと答え合わせ。' },
  { n: '10', p: 'P1', pos: 'center 0%', no: 'orime の説明書 10｜無料プランとプラン', h: '無料プランで、/どこまで使える？', s: '無料プラン・プラン・トークンのこと。' },
];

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
