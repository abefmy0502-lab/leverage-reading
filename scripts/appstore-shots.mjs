#!/usr/bin/env node
// 🏪 App Store のスクリーンショット（基本の 6 枚＋カスタムプロダクトページ 3 種×3 枚）を作る（2026-10-08）。
//
// 1. 撮る: お試しモード（サンプルのメモ入り・Supabase/AI 不要）でいまの画面を iPhone 6.9 インチ相当（440×902pt @3x・
//    上の 54pt は生成器が時計の行を描く）で撮り、ui-shots/appstore-raw/<名前>.png に置く（git 管理外）。
// 2. 重ねる: company/appstore-screenshots/index.html（背景・見出し・端末の枠）に流し込み、
//    6.9 インチ（1320×2868）と 6.5 インチ（1284×2778）の PNG を company/launch-2026-11/screenshots/ に書き出す。
//
// 使い方:
//   1. 別ターミナルで  npm run demo                        （http://localhost:5173）
//   2. node scripts/appstore-shots.mjs                      → 撮る＋重ねる（全部）
//      node scripts/appstore-shots.mjs raw answer sources   → 撮るだけ（名前で絞る）
//      node scripts/appstore-shots.mjs compose              → 重ねるだけ（撮った画面を使い回す）
//      node scripts/appstore-shots.mjs ipad                 → iPad 13 インチの 6 枚（2064×2752）を撮って書き出す
//   URL を変えるときは UI_SHOTS_URL=http://localhost:5198
//
// 撮り方の決まり: どの URL にも &lpshot=1 を付ける（「部下が報告をくれない」の相談に、根拠が自分の学び＋2 冊の本の
//   答えを返す＝相手の名前が「2 冊の本と自分の学び」になり、実在の著者が話し手に見えない）。
//   お試しモードの注記（「お試しモードの応答です」）は写さない。価格はどの画像にも入れない。

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const BASE = process.env.UI_SHOTS_URL || 'http://localhost:5173';
const [mode0 = 'all'] = process.argv.slice(2);
// iPad 13 インチ（2026-11-15・iPad 対応のまま出すため）: node scripts/appstore-shots.mjs ipad
//   → iPad の大きさ（1032×1376pt・@2x）で基本の 6 枚の画面を撮り、2064×2752 の PNG を書き出す（…-ipad13-2064x2752.png）。
const IPAD = mode0 === 'ipad';
const IPAD_SHOTS = ['voice', 'shelf-scan', 'dialogue', 'sources', 'action', 'map'];
const RAW = IPAD ? 'ui-shots/appstore-raw-ipad' : 'ui-shots/appstore-raw';
const OUT = 'company/launch-2026-11/screenshots';
const GEN = 'company/appstore-screenshots/index.html';
const [mode = 'all', ...only] = process.argv.slice(2);
const COVERS_DIR = 'company/appstore-screenshots/covers';
// アプリは表紙を https の URL のときだけ使う（本棚の写真から追加など）ので、決まった https の URL を渡し、撮るブラウザが手元のファイルで答える。
const COVER_HOST = 'https://thumbnail.image.rakuten.co.jp/orime-demo-covers/'; // 配信元の許可リストにある所（他人に見せる表紙は許可リストだけ＝lib/social.js）。実際には取りに行かず、撮るブラウザが答える
const COVER_FILES = existsSync(COVERS_DIR) ? readdirSync(COVERS_DIR).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)) : [];
const DEMO_COVERS = Object.fromEntries(COVER_FILES.map((f) => [f.replace(/\.[^.]+$/, ''), `${COVER_HOST}${encodeURIComponent(f)}`]));
const nav = (n) => `nav button[aria-label="${n}"]`;
const Q = '部下が報告をくれなくて困っています';
// 1 冊の本に相談（本の語り口の答え・LP のヒーローと同じ・2026-10-29）。名前の行の著者名は隠す（実在の著者が話しているように見せない）。
const VOICE_BOOK = '嫌われる勇気';
const VOICE_Q = '相手が自分をどう思うかが気になって、意見が言えません';
// 画面ごとの URL（無ければ /?lpshot=1）。集中モードはお試しの入口から。
const SHOT_URL = { follow: '/?lpshot=1&social=1', focus: '/?lpshot=1&focus=timer', 'focus-until': '/?lpshot=1&focus=until', 'goal-plan': '/?lpshot=1&goals=on&plan=set', goal: '/?lpshot=1&goals=on&plan=set' };

const hideDemoNote = (p) => p.evaluate(() => {
  document.querySelectorAll('p,div,span').forEach((el) => {
    if (!/お試しモード/.test(el.textContent)) return;
    if ([...el.children].some((c) => /お試しモード/.test(c.textContent))) return;
    el.style.display = 'none';
  });
});
const ask = async (p) => {
  await p.locator(nav('相談')).click(); await p.waitForTimeout(800);
  await p.locator('textarea[aria-label="相談したいこと"]').fill(Q);
  await p.locator('button[aria-label="送信"]').click();
  // 指で使う端末は、入力欄にカーソルがある間は返事の候補の行を隠す（キーボードを閉じた形で撮る）
  await p.waitForTimeout(300);
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await p.waitForTimeout(6700);
  await hideDemoNote(p);
};
const scrollToText = (p, re, offset = 0) => p.evaluate(({ src, offset }) => {
  const rx = new RegExp(src);
  const el = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && rx.test(e.textContent.trim()));
  if (!el) return;
  el.scrollIntoView({ block: 'start' });
  const sc = [...document.querySelectorAll('*')].find((e) => e.scrollHeight > e.clientHeight + 10 && e.contains(el) && getComputedStyle(e).overflowY !== 'visible');
  if (sc) sc.scrollTop -= offset;
}, { src: re.source, offset });
const askBook = async (p) => {
  await openBook(p, VOICE_BOOK);
  await p.locator('button:has-text("この本に相談する")').first().click(); await p.waitForTimeout(1500);
  await p.locator('textarea[aria-label="相談したいこと"]').fill(VOICE_Q);
  await p.locator('button[aria-label="送信"]').click();
  await p.waitForTimeout(8000);
  await hideDemoNote(p);
};
const hideAuthorName = (p) => p.evaluate(() => {
  document.querySelectorAll('span').forEach((el) => {
    if (el.textContent.trim() !== '（本の語り口で・AI）') return;
    const name = el.previousElementSibling;
    if (name) name.style.display = 'none';
  });
});
const scrollToTextAny = (p, text, gap) => p.evaluate(({ text, gap }) => {
  const el = [...document.querySelectorAll('*')].reverse().find((e) => e.textContent.includes(text) && e.children.length < 3);
  if (!el) return;
  let sc = el.parentElement;
  while (sc && !(sc.scrollHeight > sc.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
  if (sc) sc.scrollTop += el.getBoundingClientRect().top - sc.getBoundingClientRect().top - gap;
  else window.scrollBy(0, el.getBoundingClientRect().top - gap);
}, { text, gap });
const openBook = async (p, title) => {
  await p.locator('button:has-text("すべての本")').first().click(); await p.waitForTimeout(800);
  await p.locator(`.lvg-page button:has-text("${title}")`).first().click(); await p.waitForTimeout(1000);
};
const openImport = async (p) => {
  await p.locator('button[aria-label="設定を開く"]').click(); await p.waitForTimeout(600);
  await p.locator('button:has-text("ほかのアプリから取り込む")').click(); await p.waitForTimeout(600);
  await p.locator('[role=dialog] input[type=file]').first().setInputFiles('scripts/fixtures/booklog-store.csv'); await p.waitForTimeout(1500);
};
const openOcr = async (p) => {
  await openBook(p, '1兆ドルコーチ');
  await p.locator('button:has-text("メモを書く")').first().click(); await p.waitForTimeout(800);
  await p.locator('button:has-text("ページ・写真")').click(); await p.waitForTimeout(700);
};

// 撮る画面（名前 → 手順）。基本の 6 枚とカスタムプロダクトページで使う。
const SHOTS = {
  // 相談の答え（悩み → 結論。上に自分の相談）
  answer: async (p) => { await ask(p); await scrollToText(p, new RegExp(`^${Q}$`), 12); },
  // 根拠を見る（本とページ・参照したメモ）
  sources: async (p) => {
    await ask(p);
    await p.locator('summary:has-text("根拠を見る")').first().click(); await p.waitForTimeout(600);
    await hideDemoNote(p);
    await scrollToText(p, /^根拠を見る$/, 16);
  },
  // 話しながら行動を 1 つ決める（「行動に追加」まで）
  action: async (p) => {
    await ask(p);
    await p.locator('[aria-label="続けて聞く"] button >> nth=0').click();
    await p.locator('[aria-label="続けて聞く"] button:has-text("ここで答えと行動を")').waitFor({ timeout: 15000 });
    await p.locator('[aria-label="続けて聞く"] button:has-text("ここで答えと行動を")').click();
    await p.locator('[aria-label="相談への答え"]:not([aria-busy]) button:has-text("行動に追加")').waitFor({ timeout: 15000 });
    await p.waitForTimeout(800);
    await hideDemoNote(p);
  },
  // 振り返り › 行動（今日・今週の期限）
  'action-list': async (p) => {
    await p.locator(nav('振り返り')).click(); await p.waitForTimeout(800);
    await p.locator('button[role=tab]:has-text("行動")').click(); await p.waitForTimeout(600);
  },
  // ほかのアプリから取り込む（はじめの画面＝どのアプリから選べるか）
  'import-pick': async (p) => {
    await p.locator('button[aria-label="設定を開く"]').click(); await p.waitForTimeout(600);
    await p.locator('button:has-text("ほかのアプリから取り込む")').click(); await p.waitForTimeout(900);
  },
  // ほかのアプリから取り込む（確かめる画面・見本のブクログの書き出し＝scripts/fixtures/booklog-store.csv）
  import: async (p) => { await openImport(p); },
  // 取り込みが終わったところ
  'import-done': async (p) => {
    await openImport(p);
    await p.locator('[role=dialog] button:has-text("取り込む")').last().click(); await p.waitForTimeout(3500);
  },
  // メモを書くシート（「写真から書き起こす」のボタン）
  ocr: async (p) => { await openOcr(p); },
  // ページを撮って書き起こしたところ（本文に文字が入る）
  'ocr-done': async (p) => {
    await openOcr(p);
    await p.locator('input[data-ocr-input]').setInputFiles('scripts/fixtures/share-photo.jpg'); await p.waitForTimeout(3500);
  },
  // 写真で共有（撮った写真に書名・日付・メモの数・一文）
  share: async (p) => {
    await p.locator('h1').first().click().catch(() => {});
    await p.locator('input[data-share-camera]').setInputFiles('scripts/fixtures/share-photo.jpg'); await p.waitForTimeout(2800);
  },
  // 相談のはじめ（「あなたのメモ N 件から答えます」と相談の例）
  'consult-start': async (p) => { await p.locator(nav('相談')).click(); await p.waitForTimeout(1200); },
  // ── 2026-10-11 の作り直し（aso-store-listing §8・§8-2）──
  // 1 冊の本に相談し、本の語り口で答えているところ（名前の行「（本の語り口で・AI）」を上に）
  voice: async (p) => {
    // 1 枚目（company/appstore-screenshots/first）と同じ表紙を相手のアイコンに（お試しモードの表紙は描いた絵なので差し替える・2026-11-29）
    const coverFile = 'company/appstore-screenshots/first/cover-1.jpg';
    await askBook(p);
    await hideAuthorName(p);
    if (existsSync(coverFile)) {
      const data = `data:image/jpeg;base64,${readFileSync(coverFile).toString('base64')}`;
      await p.evaluate((src) => {
        const label = [...document.querySelectorAll('span')].find((el) => el.textContent.trim() === '（本の語り口で・AI）');
        let row = label, imgs = [];
        for (let k = 0; k < 5 && row && imgs.length === 0; k += 1) {
          row = row.parentElement;
          imgs = row ? [...row.querySelectorAll('img')].filter((im) => im.getBoundingClientRect().width < 60) : [];
        }
        imgs.forEach((im) => { im.src = src; });
      }, data);
      await p.waitForTimeout(300);
    }
    await scrollToTextAny(p, '（本の語り口で・AI）', 16);
    await p.waitForTimeout(400);
  },
  // 🔍 AI 選書の本のカード（2026-11-29・プレビューの 5 枚目）
  advisor: async (p) => {
    await p.locator(nav('相談')).click(); await p.waitForTimeout(800);
    await p.locator('button[role=tab]:has-text("AI 選書")').click(); await p.waitForTimeout(600);
    await p.locator('textarea[aria-label="AI 選書への相談内容"]').fill('仕事が回らず、いつも時間が足りません');
    await p.locator('button[aria-label="本を探す"]').click(); await p.waitForTimeout(3000);
    for (const [chip, more] of [['大事なことほど後回しになる', '大事なことほど後回しになる。メールと会議で一日が終わってしまう'], ['夕方に自分の仕事を進めたい', '']]) {
      await p.locator(`[aria-label^="答えの候補"] button:has-text("${chip}")`).click();
      if (more) await p.locator('textarea[aria-label="自分の言葉で答える"]').fill(more);
      await p.locator('button[aria-label="答える"]').click(); await p.waitForTimeout(2500);
    }
    await p.locator('button:has-text("合っている")').click(); await p.waitForTimeout(8000);
    await p.evaluate(() => document.activeElement && document.activeElement.blur());
    await hideDemoNote(p);
    await scrollToTextAny(p, '受け取った悩み', 16);
    await p.waitForTimeout(400);
  },
  // 👥 フォローした人の本棚（2026-11-29・プレビューの 8 枚目）
  follow: async (p) => {
    await p.locator('button[aria-label="プロフィールを開く"]').click(); await p.waitForTimeout(800);
    await p.locator('span:text-is("ID・QR コードでフォロー")').click(); await p.waitForTimeout(800);
    await p.locator('button:has-text("さくら") >> nth=-1').click(); await p.waitForTimeout(1500);
  },
  // 集中モード（タイマー・暗い地）
  focus: async (p) => { await p.waitForTimeout(1500); },
  // 始める前のシート（「時刻まで」）
  'focus-until': async (p) => { await p.waitForTimeout(1200); },
  // 写真で共有の「雑誌」（読了の本から・写真を敷く）
  magazine: async (p) => {
    await openBook(p, 'イシューからはじめよ');
    await p.locator('.lvg-page button:has-text("写真で共有")').first().click(); await p.waitForTimeout(1200);
    await p.locator('[role=dialog] input[type=file]').first().setInputFiles('scripts/fixtures/share-photo.jpg'); await p.waitForTimeout(1500);
    await p.locator('[role=dialog] [role=radiogroup][aria-label="見せ方"] [role=radio]:has-text("雑誌")').click(); await p.waitForTimeout(1800);
  },
  // 振り返り › 記録の「分野」（まだ本がない分野のチップが見える）
  fields: async (p) => {
    await p.locator(nav('振り返り')).click(); await p.waitForTimeout(800);
    await p.locator('button[role=tab]:has-text("記録")').click();
    await p.locator('#book-fields-record-title').waitFor({ timeout: 20000 }); await p.waitForTimeout(800);
    await p.evaluate(() => {
      const h = document.getElementById('book-fields-record-title');
      if (!h) return;
      h.scrollIntoView({ block: 'start' });
      const sc = [...document.querySelectorAll('*')].find((e) => e.contains(h) && e.scrollHeight > e.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(e).overflowY));
      if (sc) sc.scrollTop -= 88; else window.scrollBy(0, -170);
    });
  },
  // 🧭 目標 → ロードマップ（2026-11-17・いまの 3 か月が最初の画面に）
  goal: async (p) => {
    await p.locator(nav('振り返り')).click(); await p.waitForTimeout(800);
    await p.locator('button[role=tab]:has-text("行動")').click(); await p.waitForTimeout(500);
    await p.locator('button.goal-entry').click(); await p.waitForTimeout(1200);
  },
  // 🧭 読書計画のカレンダー（目標から決めた本を日付に）
  'goal-plan': async (p) => {
    await p.locator(nav('振り返り')).click(); await p.waitForTimeout(800);
    await p.locator('button[role=tab]:has-text("行動")').click(); await p.waitForTimeout(500);
    await p.locator('button.goal-entry').click(); await p.waitForTimeout(1000);
    await p.locator('button:has-text("読書計画をカレンダーにする")').first().click(); await p.waitForTimeout(1200);
  },
  // 📚 本棚の写真から追加（2026-11-23・読み取って確かめた本の一覧＝「N 冊を本棚に入れる」の手前）
  'shelf-scan': async (p) => {
    await p.locator('button:has-text("本を追加")').first().click(); await p.waitForTimeout(900);
    await p.locator('button:has-text("本棚の写真から追加")').click(); await p.waitForTimeout(900);
    await p.locator('[role=dialog] input[type=file]').first().setInputFiles('scripts/fixtures/share-photo.jpg');
    await p.locator('button:has-text("冊を本棚に入れる")').waitFor({ timeout: 40000 }); await p.waitForTimeout(1200);
    await hideDemoNote(p);
  },
  // 🌐 相談の最初の画面の「本と話す」（2026-11-29 無料会員を増やすための作り直し）。表紙の列と「2 冊を選んで、考えをぶつける」を上に。
  //   「著者と話す」の行は実在の著者名が話し相手に見えるので、画面の下に外す（写さない＝見出しの文で伝える）。
  dialogue: async (p) => {
    await p.locator(nav('相談')).click(); await p.waitForTimeout(1500);
    await p.evaluate(() => {
      const h = document.getElementById('dw-rediscover-h') || document.getElementById('dw-books-h');
      if (!h) return;
      let sc = h.parentElement;
      while (sc && !(sc.scrollHeight > sc.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
      if (sc) sc.scrollTop += h.getBoundingClientRect().top - sc.getBoundingClientRect().top - 16;
    });
    await p.waitForTimeout(500);
  },
  // 🗺 振り返り › 記録の「知識の地図」（本の表紙を点・似たメモを線に）
  map: async (p) => {
    await p.locator(nav('振り返り')).click(); await p.waitForTimeout(800);
    await p.locator('button[role=tab]:has-text("記録")').click();
    await p.locator('[data-knowledge-map]').waitFor({ timeout: 20000 }); await p.waitForTimeout(2500);
    await p.evaluate(() => {
      const el = document.querySelector('[data-knowledge-map]');
      if (!el) return;
      el.scrollIntoView({ block: 'start' });
      const sc = [...document.querySelectorAll('*')].find((e) => e.contains(el) && e.scrollHeight > e.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(e).overflowY));
      const bars = [...document.querySelectorAll('.sub-tabs')].map((b) => b.getBoundingClientRect().bottom);
      const top = Math.max(0, ...bars);
      if (sc) sc.scrollTop -= top + 12; else window.scrollBy(0, -(top + 12));
    });
  },
  // 振り返り › 記録の「読書の時間」
  readtime: async (p) => {
    await p.locator(nav('振り返り')).click(); await p.waitForTimeout(800);
    await p.locator('button[role=tab]:has-text("記録")').click(); await p.waitForTimeout(800);
    await p.evaluate(() => {
      const el = document.querySelector('[data-reading-time]');
      if (!el) return;
      el.scrollIntoView({ block: 'start' });
      const sc = [...document.querySelectorAll('*')].find((e) => e.contains(el) && e.scrollHeight > e.clientHeight + 10 && /auto|scroll/.test(getComputedStyle(e).overflowY));
      const bars = [...document.querySelectorAll('.sub-tabs')].map((b) => b.getBoundingClientRect().bottom);
      const top = Math.max(0, ...bars);
      if (sc) sc.scrollTop -= top + 12; else window.scrollBy(0, -(top + 12));
    });
  },
};

function browserOptions() {
  if (process.env.PW_EXE) return { executablePath: process.env.PW_EXE };
  if (existsSync('/opt/pw-browsers/chromium')) return { executablePath: '/opt/pw-browsers/chromium' };
  return { channel: 'chrome' };
}

// 画面のいちばん上の色（生成器が時計の行をこの色で描く）。
const topColor = (p) => p.evaluate(() => {
  let el = document.elementFromPoint(220, 2);
  while (el) {
    const c = getComputedStyle(el).backgroundColor;
    if (c && c !== 'transparent' && !/rgba\(.*,\s*0\)$/.test(c)) return c;
    el = el.parentElement;
  }
  return getComputedStyle(document.body).backgroundColor || '#faf7f2';
});

async function shoot(browser) {
  mkdirSync(RAW, { recursive: true });
  const barsFile = `${RAW}/bars.json`;
  const bars = existsSync(barsFile) ? JSON.parse(readFileSync(barsFile, 'utf8')) : {};
  let failed = 0;
  for (const [name, steps] of Object.entries(SHOTS)) {
    if (only.length && !only.includes(name)) continue;
    if (IPAD && !IPAD_SHOTS.includes(name)) continue;
    const ctx = await browser.newContext({
      viewport: IPAD ? { width: 1032, height: 1376 } : { width: 440, height: 902 }, deviceScaleFactor: IPAD ? 2 : 3, isMobile: true, hasTouch: true,
      locale: 'ja-JP', colorScheme: 'light',
    });
    // 本物の表紙（company/appstore-screenshots/covers/<書名>.jpg）をお試しモードに渡す（src/demo/seed.js の realDemoCover・2026-11-29）
    await ctx.addInitScript((m) => { window.__ORIME_DEMO_COVERS = m; }, DEMO_COVERS);
    await ctx.route(`${COVER_HOST}**`, (r) => {
      const f = decodeURIComponent(r.request().url().slice(COVER_HOST.length).split('?')[0]);
      const type = /png$/i.test(f) ? 'image/png' : /webp$/i.test(f) ? 'image/webp' : 'image/jpeg';
      return COVER_FILES.includes(f) ? r.fulfill({ contentType: type, body: readFileSync(`${COVERS_DIR}/${f}`) }) : r.fulfill({ status: 404, body: '' });
    });
    // 字（2026-11-29）: Linux で撮ると和文の字が無く、英数字だけ別の字（明朝）になる（「1on1」）。FONT_DIR（@fontsource の
    //   node_modules/@fontsource）があれば Noto Sans JP / Noto Serif JP を読み込む（アプリの字の並びにある名前＝iPhone の見え方に近い）。
    if (process.env.FONT_DIR) {
      const FONT_HOST = 'https://fonts.orime-shot.invalid/';
      await ctx.route(`${FONT_HOST}**`, (r) => {
        const rel = decodeURIComponent(r.request().url().slice(FONT_HOST.length).split('?')[0]);
        const file = resolve(process.env.FONT_DIR, rel);
        if (!file.startsWith(resolve(process.env.FONT_DIR)) || !existsSync(file)) return r.fulfill({ status: 404, body: '' });
        const type = file.endsWith('.css') ? 'text/css' : file.endsWith('.woff2') ? 'font/woff2' : 'application/octet-stream';
        return r.fulfill({ contentType: type, body: readFileSync(file), headers: { 'Access-Control-Allow-Origin': '*' } });
      });
      await ctx.addInitScript((host) => {
        const add = () => ['noto-sans-jp/400.css', 'noto-sans-jp/600.css', 'noto-sans-jp/700.css', 'noto-serif-jp/400.css', 'noto-serif-jp/700.css']
          .forEach((f) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = host + f; document.head.appendChild(l); });
        if (document.head) add(); else document.addEventListener('DOMContentLoaded', add);
      }, FONT_HOST);
    }
    const page = await ctx.newPage();
    try {
      await page.goto(`${BASE}${SHOT_URL[name] || '/?lpshot=1'}`, { waitUntil: 'networkidle' });
      await page.waitForTimeout(1200);
      await steps(page);
      await page.waitForTimeout(700);
      await hideDemoNote(page);
      await page.screenshot({ path: `${RAW}/${name}.png` });
      bars[name] = await topColor(page);
      console.log(`✓ raw ${name}`);
    } catch (e) {
      failed += 1;
      console.error(`✗ raw ${name}: ${e.message.split('\n')[0]}`);
    } finally {
      await ctx.close();
    }
  }
  writeFileSync(barsFile, JSON.stringify(bars, null, 2));
  return failed;
}

// 生成器の SETS（index.html）を、2 つの大きさで書き出す。
const SIZES = IPAD ? [{ key: 'ipad', w: 2064, h: 2752 }] : [{ key: '69', w: 1320, h: 2868 }, { key: '65', w: 1284, h: 2778 }];
const SIZE_SUFFIX = { '69': '6.9in-1320x2868', '65': '6.5in-1284x2778', ipad: 'ipad13-2064x2752' };
async function compose(browser) {
  mkdirSync(OUT, { recursive: true });
  const ctx = await browser.newContext({ viewport: IPAD ? { width: 2200, height: 2900 } : { width: 1400, height: 3000 }, deviceScaleFactor: 1, locale: 'ja-JP' });
  const page = await ctx.newPage();
  await page.route(/cdnjs\.cloudflare\.com/, (r) => r.abort());
  // 時計の行の色（撮った画面のいちばん上の色）を生成器に渡す。
  const barsFile = `${RAW}/bars.json`;
  const bars = existsSync(barsFile) ? JSON.parse(readFileSync(barsFile, 'utf8')) : {};
  await page.addInitScript((b) => { window.__BARS = b; }, bars);
  const shotsDir = pathToFileURL(resolve(RAW)).href + '/';
  let failed = 0;
  for (const size of SIZES) {
    const url = `${pathToFileURL(resolve(GEN)).href}?render=1&set=${IPAD ? 'base' : 'all'}&size=${size.key}&shots=${encodeURIComponent(shotsDir)}`;
    await page.goto(url, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(800);
    const frames = await page.locator('.frame').evaluateAll((els) => els.map((e) => e.dataset.out));
    for (let i = 0; i < frames.length; i++) {
      const name = frames[i];
      if (only.length && !only.some((o) => name.includes(o))) continue;
      const missing = await page.locator('.frame').nth(i).locator('.shot-empty').count();
      if (missing) { failed += 1; console.error(`✗ ${name}: 撮った画面がありません`); continue; }
      const file = `${OUT}/${name}-${SIZE_SUFFIX[size.key]}.png`;
      await page.locator('.frame').nth(i).screenshot({ path: file });
      console.log(`✓ ${file}`);
    }
  }
  await ctx.close();
  return failed;
}

const browser = await chromium.launch(browserOptions());
let failed = 0;
if (mode === 'all' || mode === 'raw' || mode === 'ipad') failed += await shoot(browser);
if (mode === 'all' || mode === 'compose' || mode === 'ipad') failed += await compose(browser);
await browser.close();
if (failed) process.exit(1);
