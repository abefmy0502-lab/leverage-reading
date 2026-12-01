#!/usr/bin/env node
// 📸 説明の動画に入れる「本物のアプリの画面」の切り抜きを、お試しモードから撮る（2026-12-01・金魚の読み手の指摘
//   「答えてくれる場面に実際の画面が無い＝本当にできるのか分からない」）。
//   npm run demo（別のターミナル）→ node scripts/marketing/explainer/capture-shots.mjs
//   → scripts/marketing/explainer/shots/<名前>.png（リポジトリに入れる＝Mac で書き出すときにお試しモードを起こさなくてよい）
//   画面はサンプルのデータ。動画では「画面は見本です。…」の注記を一緒に出す（reels.mjs の shot）。
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { useRealCovers } from '../demoCovers.mjs';

const BASE = process.env.BASE || 'http://localhost:5173';
const OUT = join('scripts', 'marketing', 'explainer', 'shots');
mkdirSync(OUT, { recursive: true });
const exe = process.env.PW_EXE || '/opt/pw-browsers/chromium';
const browser = await chromium.launch({ executablePath: exe }).catch(() => chromium.launch({ channel: 'chrome' }));
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, locale: 'ja-JP', colorScheme: 'light' });
await useRealCovers(ctx); // 本物の表紙（covers/・2026-12-01）
// お試しモードだけの注記（「（お試しモードの応答です。…）」）は宣伝の画面に写さない
const hideDemoNote = (page) => page.evaluate(() => {
  // 文節ごとに分けて描いているので、その文をまるごと持ついちばん内側の要素を隠す
  const has = (el) => (el.textContent || '').includes('お試しモードの応答');
  for (const el of document.querySelectorAll('body *')) {
    if (has(el) && ![...el.children].some(has)) el.style.display = 'none';
  }
});

async function consultAnswer() {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?seen=all`);
  await page.locator('nav button[aria-label="相談"]').click();
  await page.locator('textarea[aria-label="相談したいこと"]').fill('部下の報告がいつも遅くて、困っています');
  await page.locator('button[aria-label="送信"]').click();
  await page.locator('textarea[aria-label="相談したいこと"]').evaluate((el) => el.blur());
  await page.locator('button:has-text("ここで答えと行動を") >> nth=-1').click({ timeout: 30000 });
  const ans = page.locator('[aria-label="相談への答え"]:not([aria-busy])').last();
  await ans.locator('button:has-text("行動に追加")').first().waitFor({ timeout: 40000 });
  await page.waitForTimeout(600);
  // 答えの頭（名前の行・結論・明日からできる一歩・「あなたのメモ N 件から答えました」・根拠を見る）まで。お試しモードの注記は入れない
  await ans.scrollIntoViewIfNeeded();
  const b = await ans.boundingBox();
  const s = await ans.locator('summary:has-text("根拠を見る")').last().boundingBox();
  const h = Math.round((s ? s.y + s.height - b.y : Math.min(b.height, 420)) + 8);
  await page.screenshot({ path: join(OUT, 'consult-answer.png'), clip: { x: b.x, y: b.y, width: b.width, height: h } });
  console.log(`✓ ${join(OUT, 'consult-answer.png')}（${Math.round(b.width)}×${h}pt）`);
  await page.close();
}

// iPhone の枠に入れる画面まるごと（phone の部品・2026-12-01 @plainwalk_app の型「最後に本物の画面を iPhone の枠で」）
async function consultScreen() {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?seen=all`);
  await page.locator('nav button[aria-label="相談"]').click();
  await page.locator('textarea[aria-label="相談したいこと"]').fill('部下の報告がいつも遅くて、困っています');
  await page.locator('button[aria-label="送信"]').click();
  await page.locator('textarea[aria-label="相談したいこと"]').evaluate((el) => el.blur());
  await page.locator('button:has-text("ここで答えと行動を") >> nth=-1').click({ timeout: 30000 });
  const ans = page.locator('[aria-label="相談への答え"]:not([aria-busy])').last();
  await ans.locator('button:has-text("行動に追加")').first().waitFor({ timeout: 40000 });
  await page.waitForTimeout(500);
  await hideDemoNote(page);
  // 答えの頭が画面の上の方に来るように（自分の相談の吹き出しも少し見える）
  await ans.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => { const sc = [...document.querySelectorAll('*')].find((e) => e.scrollTop > 0 && e.scrollHeight > e.clientHeight + 10); if (sc) sc.scrollTop -= 90; });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(OUT, 'consult-screen.png') });
  console.log(`✓ ${join(OUT, 'consult-screen.png')}`);
  await page.close();
}

async function knowledgeMapScreen() {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?seen=all`);
  await page.locator('nav button[aria-label="振り返り"]').click();
  await page.locator('button[role=tab]:has-text("記録")').click();
  const map = page.locator('[data-knowledge-map]');
  await map.waitFor({ timeout: 20000 });
  await page.waitForTimeout(1500);
  await map.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, 'knowledge-map-screen.png') });
  console.log(`✓ ${join(OUT, 'knowledge-map-screen.png')}`);
  await page.close();
}

await consultAnswer();
await consultScreen();
await knowledgeMapScreen();
await browser.close();
