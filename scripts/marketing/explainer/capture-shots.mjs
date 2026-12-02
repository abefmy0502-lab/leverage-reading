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
  // 線の型の動画用: 「明日からできる一歩」と「あなたのメモ N 件から答えました」だけを大きく読ませる（2026-12-02 金魚の読み手「普通の AI チャットに見える」）
  const step = await ans.locator('text=明日からできる一歩').first().boundingBox();
  const ev = await ans.locator('text=から答えました').first().boundingBox();
  await page.screenshot({ path: join(OUT, 'consult-step.png'), clip: { x: b.x, y: step.y - 20, width: b.width, height: ev.y + ev.height + 40 - (step.y - 20) } });
  console.log(`✓ ${join(OUT, 'consult-step.png')}`);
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

// ── 2026-12-02 今週の動画を「線の型」で作り直すための画面（オーナー「根本的にもっといい感じに」）。
// 切り抜き（shot）は読ませる所を大きく・画面まるごと（phone）は場面の手がかりに。
// いちばん近い「カードらしい」親（枠か面の色と角丸がある・高さ 80 以上）の四角を返す。
const cardBox = (loc) => loc.evaluate((el) => {
  for (let p = el; p && p !== document.body; p = p.parentElement) {
    const cs = getComputedStyle(p); const r = p.getBoundingClientRect();
    const hasFace = parseFloat(cs.borderTopWidth) > 0 || (cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)');
    if (hasFace && parseFloat(cs.borderTopLeftRadius) > 0 && r.height > 80 && r.width > 300) return { x: r.left, y: r.top, width: r.width, height: r.height };
  }
  const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height };
});
const pad = (b, p = 8) => ({ x: Math.max(0, b.x - p), y: Math.max(0, b.y - p), width: Math.min(390, b.width + p * 2), height: b.height + p * 2 });
const save = async (page, name, clip) => {
  await page.screenshot({ path: join(OUT, `${name}.png`), ...(clip ? { clip } : {}) });
  console.log(`✓ ${join(OUT, `${name}.png`)}`);
};

async function actionShots() {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?seen=all`);
  await page.locator('nav button[aria-label="振り返り"]').click();
  await page.locator('button[role=tab]:has-text("行動")').click();
  await page.waitForTimeout(1200);
  await save(page, 'actions-screen');
  // 明日・今週のやること（一覧の上の部分）を大きく読ませる
  const tomorrow = await page.locator('text=明日').first().boundingBox();
  await save(page, 'actions-list', { x: 0, y: Math.max(0, tomorrow.y - 12), width: 390, height: 296 });
  await page.close();
}

async function recallShots() {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?seen=all`);
  await page.locator('nav button[aria-label="振り返り"]').click();
  await page.locator('button[role=tab]:has-text("メモ")').click();
  const cue = page.locator('[data-recall-cue]').first();
  await cue.waitFor({ timeout: 20000 });
  await cue.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(500);
  await save(page, 'recall-screen');
  const top = await cue.boundingBox();
  await save(page, 'recall-cue', pad(top));
  await page.locator('button:has-text("メモを見る")').first().click();
  await page.waitForTimeout(900);
  const done = page.locator('button:has-text("覚えた")').first();
  await done.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  // めくったカードの上端（カードの位置は問いのときと同じ）から「覚えた」の下端まで＝思い出したメモ全体
  const d = await done.boundingBox();
  const c = { y: Math.max(0, top.y) };
  await save(page, 'recall-reveal', pad({ x: 16, y: c.y, width: 358, height: d.y + d.height - c.y }, 12));
  await save(page, 'recall-reveal-screen');
  await page.close();
}

async function advisorShots() {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?seen=all`);
  await page.locator('nav button[aria-label="相談"]').click();
  await page.locator('button[role=tab]:has-text("AI 選書")').click();
  await page.locator('textarea[aria-label="AI 選書への相談内容"]').fill('仕事が回らず、いつも時間が足りません');
  await page.locator('button[aria-label="本を探す"]').click();
  const chips = page.locator('[aria-label^="答えの候補"]').first();
  await chips.waitFor({ timeout: 30000 });
  await page.waitForTimeout(600);
  await save(page, 'advisor-question-screen');
  await save(page, 'advisor-question', pad(await cardBox(chips)));
  await page.locator('[aria-label^="答えの候補"] button:has-text("大事なことほど後回しになる")').click();
  await page.locator('button[aria-label="答える"]').click();
  await page.locator('[aria-label^="答えの候補"] button:has-text("夕方に自分の仕事を進めたい")').click({ timeout: 30000 });
  await page.locator('button[aria-label="答える"]').click();
  await page.locator('button:has-text("合っている")').click({ timeout: 30000 });
  const add = page.locator('button:has-text("読みたいに追加")').first();
  await add.waitFor({ timeout: 40000 });
  await page.waitForTimeout(800);
  await hideDemoNote(page);
  await add.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(400);
  await save(page, 'advisor-rec-screen');
  // 本のカードの上（表紙・書名・なぜあなたに）を大きく読ませる
  const recCard = await cardBox(add);
  await add.evaluate((el) => { let p = el; for (let i = 0; i < 12 && p; i++) p = p.parentElement; });
  await page.evaluate((y) => window.scrollBy(0, 0), 0);
  const why = page.locator('text=この本の核心').first();
  await page.locator('text=なぜあなたに').first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(400);
  const w = await page.locator('text=なぜあなたに').first().boundingBox();
  const k = await why.boundingBox();
  await save(page, 'advisor-rec', pad({ x: 16, y: Math.max(0, w.y - 112), width: 358, height: k.y + k.height + 40 - Math.max(0, w.y - 112) }, 4));
  void recCard;
  await page.close();
}

async function goalShots() {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?seen=all&goals=on`);
  await page.locator('nav button[aria-label="振り返り"]').click();
  await page.locator('button[role=tab]:has-text("行動")').click();
  await page.locator('button.goal-entry').click();
  const road = page.locator('#rm-road');
  await road.waitFor({ timeout: 30000 });
  await road.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.evaluate(() => { const sc = [...document.querySelectorAll('*')].find((e) => e.scrollTop > 0 && e.scrollHeight > e.clientHeight + 10); if (sc) sc.scrollTop -= 16; });
  await page.waitForTimeout(500);
  await save(page, 'goal-road-screen');
  const b = await road.boundingBox();
  await save(page, 'goal-road', { x: 0, y: Math.max(0, b.y - 12), width: 390, height: Math.min(256, 844 - b.y) });
  await page.close();
}

async function focusShots() {
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?seen=all&focus=fresh`);
  await page.waitForTimeout(2500);
  await save(page, 'focus-screen');
  await page.goto(`${BASE}/?seen=all&focus=summary`);
  const sum = page.locator('[role="status"][aria-label^="今日"]').first();
  await sum.waitFor({ timeout: 20000 });
  await page.waitForTimeout(800);
  await save(page, 'focus-done-screen');
  await page.close();
}

const only = process.argv.slice(2);
const want = (n) => !only.length || only.includes(n);
if (want('consult')) { await consultAnswer(); await consultScreen(); }
if (want('map')) await knowledgeMapScreen();
if (want('action')) await actionShots();
if (want('recall')) await recallShots();
if (want('advisor')) await advisorShots();
if (want('goal')) await goalShots();
if (want('focus')) await focusShots();
await browser.close();
