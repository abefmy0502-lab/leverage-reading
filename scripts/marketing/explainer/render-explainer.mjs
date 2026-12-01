#!/usr/bin/env node
// 🎬 動くイラストの縦の動画（explainer）を書き出す。アプリの画面は映さない回（新しい読書のあり方を伝える）。
//
// 使い方（お試しモードのサーバーは要らない）:
//   npm run mkt:explainer                       → 台本（reels.mjs）を全部
//   npm run mkt:explainer -- read-change-3      → 名前で絞る
//   npm run mkt:explainer -- --check            → 文だけ確かめる（使わない言い方）
//   npm run mkt:explainer -- --still 2.5        → その秒の 1 枚だけ（still-2.5.png・見た目の確認用）
//   npm run mkt:explainer -- --dark             → 暗い地で
//   環境変数: PW_EXE（ui-shots.mjs と同じ）・MKT_OUT（出力先）・UI_SHOTS_PROXY=1（書体を中継経由で読む・クラウドの作業環境用）
//
// 仕組み: 1080×1920 の舞台のページを作り、1/30 秒ずつ時刻を進めて撮った絵を ffmpeg に流す（録画ではないので、
//   どの端末で書き出しても同じ動き・途中で詰まらない）。色は src/styles/tokens.css のトークン、書体は Noto Sans JP の 900
//   （読めなければ端末の書体）。線の絵は art.mjs、動きは下の STAGE_JS。
// 出力: marketing-out/videos/<日付>/<名前>/ に final.mp4（H.264・30fps・無音の音声つき）・cover.jpg・post.txt（説明欄の下書き）。

import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { REELS, END_LINE, END_STORE, reelTexts, reelDuration } from './reels.mjs';
import { ART } from './art.mjs';
import { SAFE, layoutProblems, glueSpaces, PHRASE_BREAK_CSS } from '../safeZone.mjs';
import { checkCopy } from '../weekly-drafts.mjs';
import { sceneLine, paceReel } from './lines.mjs';
import { findFfmpeg } from '../finish-video.mjs';
import { SAMPLE_NOTE } from '../notes.mjs';
import { explainerCues, PREROLL_SEC, LEAD_SEC } from '../sfxCues.js';

const W = 1080;
const H = 1920;
const FPS = 30;

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const optValues = new Set(['--still', '--out'].map((n) => opt(n)).filter(Boolean));
const names = args.filter((a) => !a.startsWith('--') && !optValues.has(a));
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
const outRoot = opt('--out') || process.env.MKT_OUT || join('marketing-out', 'videos', today);
const targets = names.length ? REELS.filter((r) => names.includes(r.name)) : REELS;
if (!targets.length) {
  console.error(`台本が見つかりません。使える名前: ${REELS.map((r) => r.name).join(', ')}`);
  process.exit(1);
}

// 文を確かめる（書き出しの前にも必ず）
let bad = 0;
for (const r of targets) {
  for (const hit of checkCopy(reelTexts(r).join('\n'))) {
    bad += 1;
    console.error(`  ✗ ${r.name}: 「${hit.word}」— ${hit.why}`);
  }
}
if (bad) process.exit(1);
if (args.includes('--check')) { console.log(`  ✓ ${targets.length} 本の文に、使わない言い方はありませんでした`); process.exit(0); }

// 画面に出る字（書体を先に読み込む用）
const document_text = (reel) => [...reelTexts(reel), END_LINE, END_STORE, ...Object.values(ART).map((a) => a.svg.replace(/<[^>]+>/g, ''))].join('') + '0123456789';

const esc = (s) => glueSpaces(String(s)).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function itemHtml(it, i) {
  const at = it.at ?? 0;
  const pos = (x, y) => `left:${x ?? 64}px;top:${y}px;`;
  switch (it.type) {
    case 'tabs':
      return `<div class="tabs" data-at="0" data-anim="none">
        <span class="tabs-label">${esc(it.label)}</span>
        ${[1, 2, 3].map((n) => `<span class="tab${n === it.active ? ' on' : n < it.active ? ' done' : ''}">${n}</span>`).join('')}
      </div>`;
    case 'box':
      return `<div class="box" data-at="${at}" data-anim="wipe" style="${pos(it.x, it.y)}font-size:${it.size || 104}px">${esc(it.text)}</div>`;
    case 'text':
      return `<div class="line" data-at="${at}" data-anim="rise" style="${pos(it.x, it.y)}font-size:${it.size || 84}px">${esc(it.text)}</div>`;
    case 'sub':
      return `<div class="sub" data-at="${at}" data-anim="rise" style="top:${it.y}px">${esc(it.text)}</div>`;
    case 'art': {
      const a = ART[it.name];
      if (!a) throw new Error(`絵が見つかりません: ${it.name}`);
      // 線の太さは、どの大きさの絵でも画面で 7px（viewBox の単位に直す）
      const sw = (7 * Number(a.viewBox.split(' ')[2]) / it.w).toFixed(2);
      return `<svg class="art" data-at="${at}" data-dur="${it.dur || 1}" data-anim="draw" data-bob="${i % 2}" viewBox="${a.viewBox}"
        style="left:${it.x}px;top:${it.y}px;width:${it.w}px;--sw:${sw}">${a.svg}</svg>`;
    }
    case 'shot': {
      const file = resolve('scripts/marketing/explainer/shots', `${it.name}.png`);
      if (!existsSync(file)) throw new Error(`画面の切り抜きが見つかりません: ${file}（capture-shots.mjs で撮る）`);
      return `<figure class="shot" data-at="${at}" data-anim="rise" style="left:${it.x ?? 64}px;top:${it.y}px;width:${it.w}px">
        <img src="${pathToFileURL(file).href}" alt=""><figcaption>${esc(SAMPLE_NOTE)}</figcaption></figure>`;
    }
    case 'end':
      return `<div class="end" data-at="0" data-anim="fade">
        <img class="end-logo" src="${pathToFileURL(resolve('public/logo-lockup.png')).href}" alt="">
        <div class="end-line">${esc(END_LINE)}</div>
        <div class="end-store">${esc(END_STORE)}</div>
      </div>`;
    default:
      throw new Error(`知らない種類: ${it.type}`);
  }
}

// 時刻 t（秒）の絵にする。
// 2026-12-01 動きの作り直し（オーナー「参考の動画のように質を上げたい」・mg-styles-15 / lemo-opuscar / ClaudeAnimationBase の考え方・MIT）:
//   - 緩急は 3 つだけ: 箱は「スナップ」cubic-bezier(.7,0,.2,1)・字は「すっと止まる」quart・線は「角でゆるむ」cubic-bezier(.65,0,.35,1)
//   - 字は枠の中から下→上に出る（ふわっと透けない）。場面の変わり目は溶かさず、上へ送りながら上から消し、次の場面の字はもう出かかっている（白い間をつくらない）
//   - 1 コマ目から字が出ている（最初の場面だけ 0.5 秒先から始める・頭の白い間をつくらない）
//   - 止まった画面をつくらない: 場面のあいだ、ごくわずかに寄る（1.5%）
const EXIT_SEC = 0.28;
// PREROLL_SEC（最初の場面は 0.5 秒先から）・LEAD_SEC（2 つ目からは 0.3 秒先から＝白い間をつくらない）は効果音の置き場所と同じ値（sfxCues.js）
const STAGE_JS = `
// 横に収まらない字は、安全な範囲の右端に収まるまで小さくする（書き出しの前に 1 回・2026-11-22）
window.fitAll = (right) => {
  for (const sc of document.querySelectorAll('.scene')) {
    const was = sc.style.display;
    sc.style.display = 'block';
    for (const el of sc.querySelectorAll('.box, .line, .end-line')) {
      let fs = parseFloat(getComputedStyle(el).fontSize);
      while (el.getBoundingClientRect().right > right && fs > 40) { fs -= 2; el.style.fontSize = fs + 'px'; }
    }
    sc.style.display = was;
  }
};
const clamp = (v) => Math.max(0, Math.min(1, v));
// cubic-bezier(x1,y1,x2,y2) を時刻 p（0〜1）で解く（ニュートン法＋二分法）
const bez = (x1, y1, x2, y2) => (p) => {
  if (p <= 0) return 0; if (p >= 1) return 1;
  const cx = (t) => 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t * t * (1 - t) + t ** 3;
  const cy = (t) => 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3;
  let lo = 0, hi = 1, t = p;
  for (let i = 0; i < 24; i++) { const x = cx(t); if (Math.abs(x - p) < 1e-5) break; if (x < p) lo = t; else hi = t; t = (lo + hi) / 2; }
  return cy(t);
};
const snap = bez(0.7, 0, 0.2, 1);
const draw = bez(0.65, 0, 0.35, 1);
const settle = (p) => 1 - Math.pow(1 - p, 4);
window.seek = (t) => {
  for (const sc of document.querySelectorAll('.scene')) {
    const s = +sc.dataset.start, e = +sc.dataset.end, last = sc.dataset.last === '1', first = s === 0;
    const lt = t - s + (first ? ${PREROLL_SEC} : ${LEAD_SEC});
    const vis = t >= s - 0.001 && (t < e || last);
    sc.style.display = vis ? 'block' : 'none';
    if (!vis) continue;
    const len = e - s;
    // 寄り（場面のあいだに 1.5%）と、変わり目の送り（上へ 48px・上から消える＝空いた上に次の字が入る）
    const push = 1 + 0.015 * clamp(lt / Math.max(1, len));
    const q = last ? 0 : snap(clamp((t - (e - ${EXIT_SEC})) / ${EXIT_SEC}));
    sc.style.transformOrigin = '50% 38%';
    sc.style.transform = 'translateY(' + (-48 * q) + 'px) scale(' + push + ')';
    sc.style.clipPath = q > 0 ? 'inset(' + (q * 100) + '% 0 0 0)' : 'none';
    for (const el of sc.querySelectorAll('[data-anim]')) {
      const at = +el.dataset.at, anim = el.dataset.anim;
      if (anim === 'none') continue;
      if (anim === 'wipe') {
        const p = snap(clamp((lt - at) / 0.5));
        el.style.clipPath = 'inset(0 ' + (100 - p * 100) + '% 0 0)';
        el.style.opacity = p > 0 ? 1 : 0;
      } else if (anim === 'rise') {
        // 枠の中から出る: 下へ d だけずらし、ずらした分を下で切る（透けさせない）
        const p = settle(clamp((lt - at) / 0.55));
        const h = el.offsetHeight || 100;
        const d = (1 - p) * h;
        el.style.opacity = p > 0 ? 1 : 0;
        el.style.transform = 'translateY(' + d + 'px)';
        el.style.clipPath = 'inset(-12% -4% ' + (d + 0) + 'px -4%)';
      } else if (anim === 'fade') {
        const p = settle(clamp((lt - at) / 0.6));
        el.style.opacity = p;
        el.style.transform = 'translateY(' + (1 - p) * 24 + 'px)';
      } else if (anim === 'draw') {
        const dur = +el.dataset.dur;
        const lines = [...el.querySelectorAll('.d')];
        const each = dur / Math.max(1, lines.length) * 1.6;
        lines.forEach((ln, i) => {
          const st = at + (dur - each) * (lines.length > 1 ? i / (lines.length - 1) : 0);
          ln.style.strokeDashoffset = 1 - draw(clamp((lt - st) / each));
        });
        const after = clamp((lt - at - dur * 0.8) / 0.4);
        for (const f of el.querySelectorAll('.f, .t')) f.style.opacity = settle(after);
        // 描き終えたら、ゆっくり上下に揺れる（止まった絵にしない）
        const bob = lt > at + dur ? Math.sin((lt - at - dur) * 2.4 + (+el.dataset.bob) * 1.7) * 4 * clamp((lt - at - dur) / 0.5) : 0;
        el.style.transform = 'translateY(' + bob + 'px)';
        el.style.opacity = lt >= at ? 1 : 0;
      }
    }
  }
};
`;

function stageHtml(reel, dark) {
  let start = 0;
  const scenes = reel.scenes.map((s, i) => {
    const html = `<section class="scene" data-start="${start}" data-end="${start + s.sec}" data-last="${i === reel.scenes.length - 1 ? 1 : 0}">
      ${s.items.map(itemHtml).join('\n')}</section>`;
    start += s.sec;
    return html;
  });
  return `<!doctype html><html lang="ja"${dark ? ' data-theme="dark" data-dark-ready' : ''}><head><meta charset="utf-8">
<link rel="stylesheet" href="${pathToFileURL(resolve('src/styles/tokens.css')).href}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Sans+JP:wght@700;900&display=block">
<style>
  html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; background: var(--surface); color: var(--text);
               font-family: "Noto Sans JP", var(--font-ui); font-weight: 900; }
  .scene { position: absolute; inset: 0; display: none; }
  .tabs { position: absolute; left: 40px; top: 250px; display: flex; gap: 10px; align-items: stretch; }
  .tabs-label { background: var(--text); color: var(--surface); font-size: 50px; line-height: 1; padding: 20px 24px; letter-spacing: 0.02em; }
  .tab { width: 84px; display: grid; place-items: center; font-size: 64px; line-height: 1; color: var(--text-3);
         background: var(--accent-soft); }
  .tab.on { background: var(--accent); color: var(--accent-ink); }
  .tab.done { opacity: 0.55; }
  .box { position: absolute; background: var(--text); color: var(--surface); line-height: 1.15; padding: 18px 32px 22px;
         letter-spacing: 0.02em; white-space: nowrap; transform: rotate(-0.6deg); }
  .line { position: absolute; line-height: 1.2; white-space: nowrap; letter-spacing: 0.01em; }
  .sub { position: absolute; left: 64px; right: ${1080 - SAFE.right}px; font-size: 58px; line-height: 1.45; white-space: pre-line; color: var(--accent); font-weight: 700; ${PHRASE_BREAK_CSS} }
  .end-line, .end-store { ${PHRASE_BREAK_CSS} text-align: center; }
  .art { position: absolute; overflow: visible; }
  .art .d { fill: none; stroke: var(--text); stroke-width: var(--sw); stroke-linecap: round; stroke-linejoin: round;
            stroke-dasharray: 1 1; stroke-dashoffset: 1; }
  .art .d.card { fill: var(--surface); }
  .art .d.dash { stroke: var(--text-3); }
  .art .d.faded { stroke: var(--text-3); }
  .art .f, .art .t { opacity: 0; }
  .art .t { fill: var(--text); font-family: "Noto Sans JP", var(--font-ui); font-weight: 900; }
  .shot { position: absolute; margin: 0; }
  .shot img { display: block; width: 100%; border-radius: 28px; border: 3px solid var(--border); background: var(--bg); box-shadow: 0 18px 48px rgba(0,0,0,0.10); }
  .shot figcaption { margin-top: 14px; font-size: 26px; font-weight: 700; color: var(--text-2); text-align: center; white-space: nowrap; }
  .end { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
         gap: 40px; padding-bottom: 320px; }
  .end-logo { width: 360px; }
  .end-line { font-size: 72px; color: var(--text); }
  .end-store { font-size: 54px; font-weight: 700; color: var(--text); }
</style></head><body>
${scenes.join('\n')}
<script>${STAGE_JS}</script>
</body></html>`;
}

function proxyOptions() {
  if (!process.env.UI_SHOTS_PROXY || !process.env.HTTPS_PROXY) return {};
  const u = new URL(process.env.HTTPS_PROXY);
  return { proxy: { server: `${u.protocol}//${u.host}`, username: decodeURIComponent(u.username), password: decodeURIComponent(u.password) } };
}
function browserOptions() {
  if (process.env.PW_EXE) return { executablePath: process.env.PW_EXE, ...proxyOptions() };
  if (existsSync('/opt/pw-browsers/chromium')) return { executablePath: '/opt/pw-browsers/chromium', ...proxyOptions() };
  return { channel: 'chrome', ...proxyOptions() };
}

// 読める長さの知らせ（純粋な計算は reading.mjs）
import { readingWarnings } from './reading.mjs';

// 場面ごとの読み上げの文（SRT・声の仕組みが使う）
export function explainerSrt(reel) {
  const ts = (sec) => { const ms = Math.round(sec * 1000); const h = Math.floor(ms / 3600000); const m = Math.floor(ms / 60000) % 60; const s = Math.floor(ms / 1000) % 60; return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`; };
  let t = 0; let n = 0; const out = [];
  for (const sc of reel.scenes) {
    const line = sceneLine(sc);
    if (line) { n += 1; out.push(`${n}\n${ts(t + 0.3)} --> ${ts(t + sc.sec - 0.1)}\n${line}\n`); }
    t += sc.sec;
  }
  return out.join('\n');
}

const ffmpeg = await findFfmpeg();
const still = opt('--still');
if (!ffmpeg && still == null) {
  console.error('ffmpeg が見つかりません（mac は brew install ffmpeg）。--still で 1 枚だけなら書き出せます。');
  process.exit(1);
}

const browser = await chromium.launch(browserOptions());
const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, ignoreHTTPSErrors: !!process.env.UI_SHOTS_PROXY });
try {
  for (const reel0 of targets) {
    const reel = paceReel(reel0); // 声の作り置きがあれば、声の長さに場面を合わせる
    const dir = join(outRoot, reel.name);
    mkdirSync(dir, { recursive: true });
    const htmlPath = resolve(dir, 'stage.html');
    writeFileSync(htmlPath, stageHtml(reel, args.includes('--dark')));
    const page = await context.newPage();
    await page.goto(pathToFileURL(htmlPath).href);
    // 場面は隠してあるので、書体は使う字を先に読み込んでおく（途中の場面から書体が変わらないように）
    const fontOk = await page.evaluate(async (text) => {
      try {
        const got = await Promise.all(['700', '900'].map((w) => document.fonts.load(`${w} 40px "Noto Sans JP"`, text)));
        return got.every((faces) => faces.length > 0);
      } catch { return false; }
    }, [...new Set(document_text(reel))].join(''));
    if (!fontOk) console.warn('  ⚠ Noto Sans JP を読めませんでした（端末の書体で書き出します）');
    await page.evaluate((right) => window.fitAll(right), SAFE.right);

    // 字と絵が安全な範囲に収まり、重なっていないかを、場面ごとに動きが落ち着いた所で確かめる（だめなら書き出さない）
    {
      const problems = [];
      let t0 = 0;
      for (const [i, sc] of reel.scenes.entries()) {
        await page.evaluate((t) => window.seek(t), t0 + sc.sec - EXIT_SEC - 0.05);
        const found = await page.evaluate(layoutProblems, { selector: '.box, .line, .sub, .art, .shot, .end-logo, .end-line, .end-store', safe: SAFE });
        for (const f of found) problems.push(`場面 ${i + 1}: ${f}`);
        t0 += sc.sec;
      }
      if (problems.length) {
        console.error(`  ✗ ${reel.name}: 配置を直してください（安全な範囲 上 ${SAFE.top}・下 ${SAFE.bottom}・左 ${SAFE.left}・右 ${SAFE.right}）\n    ${problems.join('\n    ')}`);
        process.exitCode = 1;
        await page.close();
        continue;
      }
    }

    // 読める長さか（2026-12-01・lemo-opuscar の readcheck の考え方）: 場面の字が出そろってから送るまでに、
    //   字ごとに 字数 ÷ 7 字/秒 ＋ 1 秒 は止まっているか（reading.mjs）。足りなければ知らせる（書き出しは止めない）。
    for (const w of readingWarnings(reel)) console.warn(`  ⚠ ${reel.name}: ${w}`);

    if (still != null) {
      await page.evaluate((t) => window.seek(t), Number(still));
      await page.screenshot({ path: join(dir, `still-${still}.png`) });
      console.log(`  ✓ ${join(dir, `still-${still}.png`)}`);
      await page.close();
      continue;
    }

    const total = reelDuration(reel);
    const frames = Math.round(total * FPS);
    const out = join(dir, 'final.mp4');
    const ff = spawn(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error',
      '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
      '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
      '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '17', '-preset', 'slow',
      '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((ok, ng) => ff.on('close', (c) => (c === 0 ? ok() : ng(new Error(`ffmpeg が失敗しました（${c}）`)))));
    for (let i = 0; i < frames; i += 1) {
      await page.evaluate((t) => window.seek(t), i / FPS);
      const buf = await page.screenshot({ type: 'jpeg', quality: 97 });
      if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
      if (i === Math.round(2.4 * FPS)) writeFileSync(join(dir, 'cover.jpg'), buf);
    }
    ff.stdin.end();
    await done;
    writeFileSync(join(dir, 'post.txt'), `${reel.caption}\n\n${reel.hashtags.join(' ')}\n`);
    // 声（npm run mkt:voice）が読む文: 場面ごとに、出る文をつないだ 1 つ（終わりのカードは決まりの 2 行）。
    writeFileSync(join(dir, 'captions.srt'), explainerSrt(reel));
    // 効果音の置き場所（npm run mkt:sfx が Earshot の音で sfx.wav にする・声を重ねるときに一緒に混ぜる）
    writeFileSync(join(dir, 'sfx.json'), JSON.stringify({ duration: total, cues: explainerCues(reel) }, null, 2));
    console.log(`  ✓ ${out}（${total.toFixed(1)} 秒）`);
    await page.close();
  }
} finally {
  await browser.close();
}
