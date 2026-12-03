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

import { mkdirSync, writeFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { REELS, END_LINE, END_STORE, reelTexts, reelDuration } from './reels.mjs';
import { ART } from './art.mjs';
import { SAFE, layoutProblems, glueSpaces, PHRASE_BREAK_CSS } from '../safeZone.mjs';
import { photoFile } from './photos.mjs';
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

const missingPhotos = new Set();
const coverFile = (name) => {
  for (const ext of ['jpg', 'png', 'webp']) {
    const f = resolve('company/appstore-screenshots/covers', `${name}.${ext}`);
    if (existsSync(f)) return f;
  }
  throw new Error(`表紙が見つかりません: company/appstore-screenshots/covers/${name}.jpg`);
};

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
    // ── @plainwalk_app の型（2026-12-01 オーナー「こんな感じの動画いいな」）: 小さな日付・真ん中の大きな 1 文・増えていく点と線・iPhone の枠
    // 🎉 2026-12-02 オーナー「動画に面白みがない」: 落ちの 1 語を大きく弾ませる（stamp）・数が数え上がる（count）
    case 'stamp':
      return `<div class="stamp" data-at="${at}" data-anim="stamp" style="top:${it.y}px;font-size:${it.size || 140}px${it.accent ? ';color:var(--accent)' : ''}">${esc(it.text)}</div>`;
    case 'count':
      return `<div class="stamp" data-at="${at}" data-anim="count" data-from="${it.from}" data-to="${it.to}" data-dur="${it.dur || 1.4}" data-suffix="${esc(it.suffix || '')}" style="top:${it.y}px;font-size:${it.size || 220}px">${it.from}${esc(it.suffix || '')}</div>`;
    // 🐾 オリ（2026-12-03 オーナー「こんなキャラクターどう？」→「SNS の動画から試して」）: ロゴの 2 本の帯から生まれた相棒。
    //   ぽんと弾んで出て、そのあとゆっくり揺れる。絵は scripts/marketing/explainer/ori/<ポーズ>.png（背景は透明）。
    //   「これからは、…」の場面（答えが出る瞬間）はいつも「ひらめいた」（idea）＝どの動画でも同じ決めの絵。
    // 🖼 場面の写真（2026-12-03・photos.mjs）: オーナーが作って置いた写真を敷く。無ければ fallback（今までの絵）か何も出さない。
    //   back＝全面に薄く（紙の色を 7 割重ね、少しぼかす）・bottom＝y から下（上はぼかして紙に溶ける・写真の下のほうを見せる）・top＝上から h まで（下が紙に溶ける）
    //   dark＝全面に暗いまま（夜の場面・字は白に＝その場面だけ data-dark）
    case 'photo': {
      const file = photoFile(it.name);
      if (!file) { missingPhotos.add(it.name); return it.fallback ? itemHtml(it.fallback, i) : ''; }
      const mode = it.mode || 'back';
      const box = mode === 'bottom' ? `top:${it.y ?? 820}px;bottom:0` : mode === 'top' ? `top:0;height:${it.h ?? 900}px` : 'top:0;bottom:0';
      return `<div class="photo ${mode}" data-at="${at}" data-anim="photo" style="${box}"><img src="${pathToFileURL(file).href}" alt=""></div>`;
    }
    case 'ori': {
      const file = resolve('scripts/marketing/explainer/ori', `${it.pose}.png`);
      if (!existsSync(file)) throw new Error(`オリの絵が見つかりません: ${file}`);
      return `<img class="ori" data-at="${at}" data-anim="ori" data-bob="${i % 2}" src="${pathToFileURL(file).href}" alt=""
        style="left:${it.x ?? (1080 - it.w) / 2}px;top:${it.y}px;width:${it.w}px">`;
    }
    // 💬 会話（2026-12-03 オーナー「一行が返ってくるじゃなく、ほんとに会話して答えが見つかる」）: 吹き出しが 1 つずつ出る。
    //   me＝自分（右・栗色）・book＝あなたの本棚（左・ふちどり・出る前に「・・・」を 0.6 秒）。場所は先に取っておく（あとから押し下げない）。
    case 'chat': {
      // 📚 読み終えた本と話す（2026-12-03 オーナー「読了した本と会話している感じに」→「一つの本だけじゃなく、複数の本が考えてくれる感じ」）:
      //   books（表紙の名前の並び・1 冊なら book）を渡すと、上に扇のように並べた表紙・「読んだ本 N 冊と話す」・読了。
      //   本の吹き出しは、その本の小さな表紙と『書名』つき。話している本の表紙が持ち上がる（考えている間＝「・・・」も）。
      //   who: 'books' は「N 冊から」（重ねた表紙）＝何冊もの本から出した答え。
      //   表紙は company/appstore-screenshots/covers/ の本物だけ（全画面にしない・注記「本の著者・出版社とは関係ありません。」を一緒に）。
      const books = it.books || (it.book ? [it.book] : []);
      const many = books.length > 1;
      const src = (name) => pathToFileURL(coverFile(name)).href;
      const win = (name) => it.msgs.filter((m) => (m.who === 'book' && (m.book || books[0]) === name) || m.who === 'books')
        .map((m) => `${m.at - 0.7},${m.at + 0.9}`).join('|');
      const head = books.length ? `<div class="chat-head"><div class="chat-covers">${books.map((b, k) => `<img class="chat-cover" data-at="0" data-anim="cover" data-win="${win(b)}" data-rot="${many ? (k - (books.length - 1) / 2) * 7 : 0}" src="${src(b)}" alt="">`).join('')}</div>`
        + `<div><div class="chat-title">${esc(it.title || (many ? `読んだ本 ${books.length} 冊と話す` : `『${books[0]}』と話す`))}</div><div class="chat-sub"><span class="done-chip">読了</span>${esc(it.sub || '')}</div></div></div>` : '';
      const avatar = (m) => {
        if (m.who === 'books') return `<span class="av-stack">${books.slice(0, 3).map((b) => `<img src="${src(b)}" alt="">`).join('')}</span>`;
        if (m.who === 'book' && books.length) return `<img class="av" src="${src(m.book || books[0])}" alt="">`;
        return '';
      };
      const who = (m) => {
        if (m.who === 'books') return `${books.length} 冊から`;
        if (m.who === 'book' && many) return `『${m.book || books[0]}』`;
        if (m.who === 'book' && !books.length && m.label !== false) return it.label || 'あなたの本棚';
        return '';
      };
      const row = (m) => {
        const side = m.who === 'me' ? 'me' : 'book';
        return `<div class="mrow ${side}" data-at="${m.at}" data-anim="bubble"${side === 'book' ? ' data-typing="1"' : ''}>${avatar(m)}`
          + `<div class="bubble ${side}${m.who === 'books' ? ' all' : ''}">${who(m) ? `<span class="who">${esc(who(m))}</span>` : ''}`
          + `<span class="msg">${esc(m.text)}</span><span class="dots"><i></i><i></i><i></i></span></div></div>`;
      };
      return `<div class="chat" style="top:${it.y}px">${head}${it.msgs.map(row).join('')}</div>`;
    }
    case 'eyebrow':
      return `<div class="eyebrow" data-at="${at}" data-anim="fade" style="top:${it.y}px">${esc(it.text)}</div>`;
    case 'center':
      return `<div class="center" data-at="${at}" data-anim="rise" style="top:${it.y}px;font-size:${it.size || 72}px">${esc(it.text)}</div>`;
    case 'note':
      return `<div class="note" data-at="${at}" data-anim="fade" style="top:${it.y}px${it.size ? `;font-size:${it.size}px;color:var(--text-2);line-height:1.4` : ''}">${esc(it.text)}</div>`;
    case 'net':
      return `<svg class="net" data-at="${at}" data-anim="net" data-count="${it.count}" data-prev="${it.prev || 0}" data-dur="${it.dur || 2}"
        data-zoom="${(it.zoom || [1, 1]).join(',')}" data-label="${esc(it.label || '')}" viewBox="0 0 1080 1000" style="top:${it.y ?? 140}px"></svg>`;
    // 🎥 本物のアプリの動き（2026-12-03・capture-clips.mjs が撮った clips/<名前>.mp4）を iPhone の枠で。
    //   書き出しの前に 1 コマずつ画像にしておき（marketing-out/.clipframes/）、動画の時刻に合わせて差し替える（rate で速さ）。
    case 'clip': {
      const src = resolve('scripts/marketing/explainer/clips', `${it.name}.mp4`);
      if (!existsSync(src)) throw new Error(`アプリの動きの動画が見つかりません: ${src}（capture-clips.mjs で撮る）`);
      const dir = resolve('marketing-out', '.clipframes', it.name); // 動画のフォルダの外に（声・効果音・音楽が動画と間違えない）
      const first = join(dir, '0001.jpg');
      if (!existsSync(first)) {
        mkdirSync(dir, { recursive: true });
        const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-vf', 'fps=30', '-q:v', '3', join(dir, '%04d.jpg')], { encoding: 'utf8' });
        if (r.status !== 0) throw new Error(`アプリの動きを 1 コマずつにできませんでした: ${r.stderr}`);
      }
      const n = readdirSync(dir).filter((f) => f.endsWith('.jpg')).length;
      let taps = [];
      try { taps = JSON.parse(readFileSync(src.replace(/\.mp4$/, '.json'), 'utf8')).taps || []; } catch { /* 印なし */ }
      const rate = it.rate || 1;
      const start = at + (it.delay || 0);
      // 押した所に、指で触れたような丸い波紋（押した時刻・位置は capture-clips.mjs が残した taps）
      const ripples = taps.map((p) => `<span class="tap" data-at="${(start + p.t / rate).toFixed(3)}" data-anim="tap" style="left:${(p.x * 100).toFixed(1)}%;top:${(p.y * 100).toFixed(1)}%"></span>`).join('');
      const img = `<img data-at="${start}" data-anim="clip" data-n="${n}" data-rate="${rate}" data-base="${pathToFileURL(dir).href}/" src="${pathToFileURL(first).href}" alt="">`;
      // frame: 'card'＝切り抜いた所を角丸のカードで大きく（shot と同じ見た目・下に注記）／既定は iPhone の枠
      if (it.frame === 'card') {
        return `<figure class="shot" data-at="${at}" data-anim="rise" style="left:${it.x ?? 64}px;top:${it.y}px;width:${it.w}px">
          <div class="clipwrap">${img}${ripples}</div><figcaption>${esc(it.caption || SAMPLE_NOTE)}</figcaption></figure>`;
      }
      return `<div class="phone" data-at="${at}" data-anim="fade" style="top:${it.y}px;width:${it.w}px;left:${(1080 - it.w) / 2}px">
        ${img}${ripples}<span class="phone-pill"></span></div>`;
    }
    case 'phone': {
      const file = resolve('scripts/marketing/explainer/shots', `${it.name}.png`);
      if (!existsSync(file)) throw new Error(`画面の切り抜きが見つかりません: ${file}（capture-shots.mjs で撮る）`);
      return `<div class="phone" data-at="${at}" data-anim="fade" style="top:${it.y}px;width:${it.w}px;left:${(1080 - it.w) / 2}px">
        <img src="${pathToFileURL(file).href}" alt=""><span class="phone-pill"></span></div>`;
    }
    case 'shot': {
      const file = resolve('scripts/marketing/explainer/shots', `${it.name}.png`);
      if (!existsSync(file)) throw new Error(`画面の切り抜きが見つかりません: ${file}（capture-shots.mjs で撮る）`);
      return `<figure class="shot" data-at="${at}" data-anim="rise" style="left:${it.x ?? 64}px;top:${it.y}px;width:${it.w}px">
        <img src="${pathToFileURL(file).href}" alt=""><figcaption>${esc(it.caption || SAMPLE_NOTE)}</figcaption></figure>`;
    }
    case 'end':
      // 🎞 2026-12-03 オーナー「お金かけてる動画と見られるようにリッチに」: ロゴはぼけから浮かび、光が 1 回通る・文は少し遅れて
      return `<div class="end" data-at="0" data-anim="fade">
        <div class="end-logo-wrap"><img class="end-logo" data-at="0.05" data-anim="logo" src="${pathToFileURL(resolve('public/logo-lockup.png')).href}" alt=""><span class="end-sweep" data-at="0.45" data-anim="sweep"></span></div>
        <div class="end-line" data-at="0.35" data-anim="rise">${esc(END_LINE)}</div>
        <div class="end-store" data-at="0.6" data-anim="fade">${esc(END_STORE)}</div>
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
    for (const el of sc.querySelectorAll('.box, .line, .end-line, .center')) {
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
// 点（残した一行）と線（つながり）。同じ種から決まった並びなので、場面をまたいでも前の点はそのまま（増えていくだけ）。
const NET = (() => {
  let x = 20261201;
  const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  const nodes = [{ x: 540, y: 500 }];
  const edges = [];
  for (let i = 1; i < 160; i++) {
    const p = i < 6 ? i - 1 : Math.floor(rnd() * i);
    const a = rnd() * Math.PI * 2;
    const d = 70 + rnd() * 110 * (i < 20 ? 1 : 1.25);
    let nx = nodes[p].x + Math.cos(a) * d, ny = nodes[p].y + Math.sin(a) * d * 0.85;
    const r = Math.hypot(nx - 540, ny - 500), lim = 140 + i * 6.5;
    if (r > lim) { nx = 540 + (nx - 540) * lim / r; ny = 500 + (ny - 500) * lim / r; }
    nodes.push({ x: nx, y: ny });
    edges.push([p, i]);
    if (i > 8 && rnd() < 0.35) { // 似たメモどうしの線をもう 1 本（近い点へ）
      let best = -1, bd = 1e9;
      for (let j = 0; j < i; j++) { if (j === p) continue; const dd = Math.hypot(nodes[j].x - nx, nodes[j].y - ny); if (dd < bd) { bd = dd; best = j; } }
      if (best >= 0 && bd < 260) edges.push([best, i]);
    }
  }
  return { nodes, edges };
})();
function drawNet(svg, lt, len) {
  const count = +svg.dataset.count, prev = +svg.dataset.prev, dur = +svg.dataset.dur;
  const [z0, z1] = svg.dataset.zoom.split(',').map(Number);
  const zt = settle(clamp(lt / Math.max(0.5, Math.min(dur + 0.6, len - 0.3))));
  const z = z0 + (z1 - z0) * zt;
  // 新しい点は dur 秒のあいだに順に出る（線が伸びてから点）
  const shown = (i) => i < prev ? 1 : clamp((lt - (i - prev) / Math.max(1, count - prev) * dur) / 0.35);
  const T = 'translate(540 500) scale(' + z + ') translate(-540 -500)';
  // うすい罫線（ノートの紙）。引くと間が詰まって見える。字の上（下のほう）では消える
  // 場面ごとに別の名前（隠れている場面の同じ名前を拾うとぼかしが効かない）
  const id = svg.dataset.mid || (svg.dataset.mid = 'n' + [...document.querySelectorAll('svg.net')].indexOf(svg));
  let html = '<defs><linearGradient id="' + id + 'f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.12" stop-color="#fff"/><stop offset="0.62" stop-color="#fff"/><stop offset="0.82" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="' + id + 'm"><rect x="-200" y="0" width="1480" height="1000" fill="url(#' + id + 'f)"/></mask></defs>';
  html += '<g mask="url(#' + id + 'm)"><g transform="' + T + '">';
  for (let k = -40; k <= 60; k++) html += '<line x1="-4000" x2="5080" y1="' + (k * 64) + '" y2="' + (k * 64) + '" stroke="var(--border)" stroke-width="1" vector-effect="non-scaling-stroke" opacity="0.4"/>';
  html += '</g></g><g transform="' + T + '">';
  const dense = count > 40;
  for (const [a, b] of NET.edges) {
    if (b >= count) continue;
    const p = shown(b); if (p <= 0) continue;
    const A = NET.nodes[a], B = NET.nodes[b];
    const ex = A.x + (B.x - A.x) * draw(p), ey = A.y + (B.y - A.y) * draw(p);
    html += '<line x1="' + A.x + '" y1="' + A.y + '" x2="' + ex + '" y2="' + ey + '" stroke="var(--text)" stroke-width="' + (dense ? 2 : 5) + '" stroke-linecap="round" vector-effect="non-scaling-stroke"/>';
  }
  for (let i = 0; i < count; i++) {
    const p = shown(i); if (p <= 0) continue;
    const n = NET.nodes[i], r = (i === 0 ? 11 : dense ? 4.5 : 8) / z * (0.6 + 0.4 * settle(p));
    if (i === 0) html += '<circle cx="' + n.x + '" cy="' + n.y + '" r="' + (34 / z) + '" fill="var(--accent-soft)" opacity="0.9"/>';
    html += '<circle cx="' + n.x + '" cy="' + n.y + '" r="' + r + '" fill="var(--text)"/>';
  }
  if (svg.dataset.label) { const n = NET.nodes[0]; html += '<text x="' + (n.x + 26 / z) + '" y="' + (n.y + 12 / z) + '" font-size="' + (34 / z) + '" font-weight="700" fill="var(--text)">' + svg.dataset.label + '</text>'; }
  svg.innerHTML = html + '</g>';
}
window.seek = (t) => {
  const pending = []; // 差し替えた画像の読み込み（アプリの動き）を待ってから撮る
  // 🎞 紙の粒は動かさない（2026-12-03: 1 コマごとに動かすと圧縮が効かず 80 MB になり、SNS で画が崩れた＝紙の質感として止めて敷く）
  for (const sc of document.querySelectorAll('.scene')) {
    const s = +sc.dataset.start, e = +sc.dataset.end, last = sc.dataset.last === '1', first = s === 0;
    const lt = t - s + (first ? ${PREROLL_SEC} : ${LEAD_SEC});
    const vis = t >= s - 0.001 && (t < e || last);
    sc.style.display = vis ? 'block' : 'none';
    if (!vis) continue;
    const len = e - s;
    // 寄り（場面のあいだに 1.5%）と、変わり目の送り（上へ 48px・上から消える＝空いた上に次の字が入る）
    const lineStyle = document.body.dataset.style === 'line'; // 切り替えは切るだけ・寄りもしない（線が続いて見えるように）
    // 線の型（2026-12-03 リッチに）: ゆっくり寄るカメラ（2%）と、場面の入りに 0.3 秒の「ぼけ → ピント」（最初の場面は 1 コマ目から字が見える）
    // 配置の点検（window.__layoutCheck）は、寄る前・ピントが合った配置で測る（寄りは画面全体の演出で、字の置き場所ではない）
    const calm = !!window.__layoutCheck;
    const push = calm ? 1 : 1 + (lineStyle ? 0.02 : 0.015) * clamp(lt / Math.max(1, len));
    const q = last || lineStyle ? 0 : snap(clamp((t - (e - ${EXIT_SEC})) / ${EXIT_SEC}));
    const enter = lineStyle && !first && !calm ? settle(clamp((t - s) / 0.3)) : 1;
    sc.style.transformOrigin = '50% 38%';
    sc.style.transform = 'translateY(' + (-48 * q) + 'px) scale(' + (push * (1.04 - 0.04 * enter)) + ')';
    sc.style.filter = enter < 1 ? 'blur(' + ((1 - enter) * 10).toFixed(2) + 'px)' : 'none';
    sc.style.opacity = 0.3 + 0.7 * enter;
    sc.style.clipPath = q > 0 ? 'inset(' + (q * 100) + '% 0 0 0)' : 'none';
    for (const el of sc.querySelectorAll('[data-anim]')) {
      const at = +el.dataset.at, anim = el.dataset.anim;
      if (anim === 'none') continue;
      if (anim === 'wipe') {
        const p = snap(clamp((lt - at) / 0.5));
        el.style.clipPath = p >= 1 ? 'none' : 'inset(0 ' + (100 - p * 100) + '% 0 0)'; // 開き終えたら切らない（影が見える）
        el.style.opacity = p > 0 ? 1 : 0;
      } else if (anim === 'rise') {
        // 枠の中から出る: 下へ d だけずらし、ずらした分を下で切る（透けさせない）
        const p = settle(clamp((lt - at) / 0.55));
        const h = el.offsetHeight || 100;
        const d = (1 - p) * h;
        el.style.opacity = p > 0 ? 1 : 0;
        el.style.transform = 'translateY(' + d + 'px)';
        el.style.clipPath = 'inset(-12% -4% ' + (d + 0) + 'px -4%)';
        el.style.filter = p < 1 ? 'blur(' + ((1 - p) * 6).toFixed(2) + 'px)' : 'none';
      } else if (anim === 'fade') {
        const p = settle(clamp((lt - at) / 0.6));
        el.style.opacity = p;
        el.style.transform = 'translateY(' + (1 - p) * 24 + 'px)';
      } else if (anim === 'stamp') {
        // 大きく出て、少し行き過ぎて止まる（押した判子のように・0.35 秒）
        const p = clamp((lt - at) / 0.35);
        const k = p >= 1 ? 1 : 1.35 - 0.35 * (1 - Math.pow(1 - p, 3)) - 0.06 * Math.sin(p * Math.PI);
        el.style.opacity = p > 0 ? 1 : 0;
        el.style.transform = 'scale(' + k + ') rotate(-2deg)';
      } else if (anim === 'ori') {
        // 小さく沈んでから、ぽんと弾んで止まる（0.45 秒）→ そのあと、ゆっくり上下に揺れる
        const p = clamp((lt - at) / 0.45);
        const k = p >= 1 ? 1 : 0.55 + 0.45 * (1 - Math.pow(1 - p, 3)) + 0.12 * Math.sin(p * Math.PI);
        const idle = lt > at + 0.45 ? Math.sin((lt - at - 0.45) * 2.2 + (+el.dataset.bob) * 1.7) * 6 * clamp((lt - at - 0.45) / 0.5) : 0;
        el.style.opacity = p > 0 ? 1 : 0;
        el.style.transform = 'translateY(' + idle + 'px) scale(' + k + ')';
      } else if (anim === 'bubble') {
        // 本棚の吹き出しは、出る 0.6 秒前から「・・・」（考えている）→ 文に替わる
        const typing = el.dataset.typing === '1' && lt >= at - 0.6 && lt < at;
        const r = clamp((lt - at) / 0.42);
        // ばねのように少し大きくなって収まる（0.42 秒）
        const k = r >= 1 ? 1 : 0.86 + 0.14 * (1 - Math.pow(1 - r, 3)) + 0.05 * Math.sin(r * Math.PI);
        el.classList.toggle('typing', typing);
        el.style.opacity = typing ? 1 : settle(clamp((lt - at) / 0.2));
        el.style.transformOrigin = el.classList.contains('me') ? '100% 100%' : '0% 100%';
        el.style.transform = typing ? 'none' : 'translateY(' + (1 - settle(r)) * 14 + 'px) scale(' + k + ')';
        if (typing) el.querySelectorAll('.dots i').forEach((d, n) => { d.style.transform = 'translateY(' + (-9 * Math.max(0, Math.sin((lt - at) * 9 - n * 0.9))).toFixed(1) + 'px)'; });
      } else if (anim === 'cover') {
        // 話している本（考えている「・・・」の間も）の表紙が、少し持ち上がって前に出る
        let k = 0;
        for (const w of (el.dataset.win || '').split('|').filter(Boolean)) {
          const [a, b] = w.split(',').map(Number);
          k = Math.max(k, settle(clamp((lt - a) / 0.25)) * settle(clamp((b - lt) / 0.35)));
        }
        el.style.transform = 'translateY(' + (-22 * k) + 'px) rotate(' + (+el.dataset.rot || 0) * (1 - k) + 'deg) scale(' + (1 + 0.16 * k) + ')';
        el.style.zIndex = k > 0.05 ? 2 : 1;
        el.style.filter = k > 0.05 ? 'drop-shadow(0 12px 18px rgba(0,0,0,' + (0.10 + 0.2 * k) + '))' : 'none';
        el.style.outline = k > 0.05 ? (3 * k).toFixed(1) + 'px solid var(--accent)' : 'none';
        el.style.outlineOffset = '3px';
      } else if (anim === 'clip') {
        const n = +el.dataset.n;
        const k = Math.max(0, Math.min(n - 1, Math.floor((lt - at) * 30 * (+el.dataset.rate || 1))));
        if (el.dataset.cur !== String(k)) {
          el.dataset.cur = String(k);
          el.src = el.dataset.base + String(k + 1).padStart(4, '0') + '.jpg';
          pending.push(el.decode().catch(() => {}));
        }
      } else if (anim === 'tap') {
        // 押す 0.15 秒前に指が触れ、0.6 秒で広がって消える
        const p = clamp((lt - at + 0.15) / 0.6);
        el.style.opacity = p > 0 && p < 1 ? (p < 0.3 ? p / 0.3 : (1 - p) / 0.7) * 0.9 : 0;
        el.style.transform = 'translate(-50%, -50%) scale(' + (0.5 + 1.1 * settle(p)) + ')';
      } else if (anim === 'photo') {
        // ゆっくり寄りながら、少し上へ流れる（ケン・バーンズ）。出るときは 0.5 秒でふわっと
        el.style.opacity = settle(clamp((lt - at) / 0.5));
        const z = clamp((lt - at) / Math.max(1, len));
        const img = el.firstElementChild;
        if (img) img.style.transform = 'scale(' + (1.04 + 0.07 * z) + ') translateY(' + (-1.5 * z) + '%)';
      } else if (anim === 'logo') {
        const p = settle(clamp((lt - at) / 0.7));
        el.style.opacity = p;
        el.style.transform = 'scale(' + (0.9 + 0.1 * p) + ')';
        el.style.filter = p < 1 ? 'blur(' + ((1 - p) * 14).toFixed(2) + 'px)' : 'none';
      } else if (anim === 'sweep') {
        // ロゴの上を、やわらかい光が 1 回だけ左から右へ通る（0.9 秒）
        const p = clamp((lt - at) / 0.9);
        el.style.opacity = p > 0 && p < 1 ? Math.sin(p * Math.PI) : 0;
        el.style.transform = 'translateX(' + (-120 + 240 * draw(p)) + '%) skewX(-18deg)';
      } else if (anim === 'count') {
        const dur = +el.dataset.dur || 1.4;
        const p = clamp((lt - at) / dur);
        const e = 1 - Math.pow(1 - p, 3);
        const from = +el.dataset.from, to = +el.dataset.to;
        // 小さな数の秒読み（3→1）は 1 つずつ同じ間で（はじめに一気に進まない）
        const tick = from > to && from - to <= 5;
        const v = tick ? Math.max(to, from - Math.floor(p * (from - to + 1))) : Math.round(from + (to - from) * e);
        el.textContent = v + (el.dataset.suffix || '');
        el.style.opacity = lt >= at ? 1 : 0;
        el.style.transform = 'scale(' + (p >= 1 ? 1 : 1 + 0.04 * Math.sin(p * Math.PI * 6)) + ')';
      } else if (anim === 'net') {
        drawNet(el, lt - at, len);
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
  return Promise.all(pending);
};
`;

function stageHtml(reel, dark) {
  let start = 0;
  const scenes = reel.scenes.map((s, i) => {
    const dark = s.items.some((it) => it.type === 'photo' && it.mode === 'dark' && photoFile(it.name));
    const html = `<section class="scene"${dark ? ' data-dark' : ''} data-start="${start}" data-end="${start + s.sec}" data-last="${i === reel.scenes.length - 1 ? 1 : 0}">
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
  /* 🎞 2026-12-03 リッチに: 紙のような地（中央が明るく、四隅が少し沈む）・フィルムの粒 */
  body[data-style="line"] { background: radial-gradient(130% 85% at 50% 32%, var(--surface) 0%, var(--surface) 46%, var(--bg) 100%); }
  .vignette { position: absolute; inset: 0; pointer-events: none; z-index: 50;
              background: radial-gradient(120% 90% at 50% 40%, rgba(0,0,0,0) 58%, rgba(60,40,24,0.10) 100%); }
  .grain { position: absolute; inset: 0; pointer-events: none; z-index: 51; opacity: 0.07; mix-blend-mode: multiply;
           background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='256' height='256'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.25  0 0 0 0 0.2  0 0 0 0 0.15  0 0 0 0.9 0'/></filter><rect width='256' height='256' filter='url(%23n)'/></svg>"); }
  .scene { position: absolute; inset: 0; display: none; }
  .tabs { position: absolute; left: 40px; top: 250px; display: flex; gap: 10px; align-items: stretch; }
  .tabs-label { background: var(--text); color: var(--surface); font-size: 50px; line-height: 1; padding: 20px 24px; letter-spacing: 0.02em; }
  .tab { width: 84px; display: grid; place-items: center; font-size: 64px; line-height: 1; color: var(--text-3);
         background: var(--accent-soft); }
  .tab.on { background: var(--accent); color: var(--accent-ink); }
  .tab.done { opacity: 0.55; }
  .box { position: absolute; background: var(--text); color: var(--surface); line-height: 1.15; padding: 18px 32px 22px;
         letter-spacing: 0.02em; white-space: nowrap; transform: rotate(-0.6deg); box-shadow: 0 16px 34px rgba(40,26,16,0.20); }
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
  .eyebrow { position: absolute; left: 70px; right: 130px; text-align: center; font-size: 36px; font-weight: 700; color: var(--text-2); letter-spacing: 0.06em; }
  .center { position: absolute; left: 70px; right: 130px; text-align: center; line-height: 1.32; white-space: pre-line; color: var(--text); ${PHRASE_BREAK_CSS} }
  .chat { position: absolute; left: 70px; right: 130px; display: flex; flex-direction: column; gap: 16px; }
  .chat-head { display: flex; align-items: center; gap: 22px; padding: 6px 0 16px; margin-bottom: 4px; border-bottom: 3px solid var(--separator); }
  .chat-covers { display: flex; flex: none; padding-top: 14px; }
  .chat-cover { position: relative; width: 72px; border-radius: 6px; box-shadow: 0 8px 18px rgba(0,0,0,0.16); transform-origin: 50% 90%; }
  .chat-cover + .chat-cover { margin-left: -20px; }
  .chat-title { font-size: 42px; line-height: 1.25; color: var(--text); ${PHRASE_BREAK_CSS} }
  .chat-sub { margin-top: 8px; font-size: 28px; font-weight: 700; color: var(--text-2); display: flex; align-items: center; gap: 12px; }
  .done-chip { background: var(--accent-soft); color: var(--accent); padding: 4px 14px; border-radius: 999px; }
  .av-stack { display: flex; flex: none; width: 82px; }
  .av-stack img { width: 40px; border-radius: 4px; box-shadow: 0 3px 8px rgba(0,0,0,0.16); }
  .av-stack img + img { margin-left: -19px; }
  .mrow { display: flex; align-items: flex-end; gap: 16px; opacity: 0; max-width: 100%; }
  .mrow.me { align-self: flex-end; }
  .mrow.book { align-self: flex-start; }
  .av { width: 58px; flex: none; border-radius: 6px; box-shadow: 0 4px 10px rgba(0,0,0,0.14); }
  .bubble { max-width: 780px; padding: 18px 28px; border-radius: 36px; font-size: 42px; white-space: pre-line; font-weight: 700; line-height: 1.42; ${PHRASE_BREAK_CSS} }
  .mrow.book .av + .bubble, .mrow.book .av-stack + .bubble { max-width: 700px; }
  .bubble.all { border-color: var(--accent); }
  .bubble.me { background: var(--accent); color: var(--accent-ink); border-bottom-right-radius: 12px; box-shadow: 0 12px 26px rgba(110,58,30,0.22); }
  .bubble.book { background: var(--bg); color: var(--text); border: 3px solid var(--border); border-bottom-left-radius: 12px; box-shadow: 0 10px 24px rgba(60,40,24,0.08); }
  .bubble .who { display: block; font-size: 26px; color: var(--text-2); margin-bottom: 4px; }
  .bubble.all .who { color: var(--accent); }
  .bubble .dots { display: none; gap: 10px; padding: 10px 4px; }
  .bubble .dots i { display: block; width: 16px; height: 16px; border-radius: 50%; background: var(--text-3); }
  .mrow.typing .msg { visibility: hidden; display: block; height: 0; overflow: hidden; }
  .mrow.typing .dots { display: flex; }
  .photo { position: absolute; left: 0; right: 0; overflow: hidden; opacity: 0; pointer-events: none; }
  .photo img { width: 100%; height: 100%; object-fit: cover; display: block; transform-origin: 50% 40%; }
  .photo.back img { filter: blur(3px) saturate(0.9); }
  .photo.bottom img { object-position: 50% 82%; }
  .photo.dark::after { content: ''; position: absolute; inset: 0; background: linear-gradient(to bottom, rgba(16,12,10,0.72) 0%, rgba(16,12,10,0.38) 45%, rgba(16,12,10,0.2) 100%); }
  .scene[data-dark] .line, .scene[data-dark] .center, .scene[data-dark] .eyebrow, .scene[data-dark] .stamp, .scene[data-dark] .note { color: #f7f1e8; text-shadow: 0 2px 18px rgba(0,0,0,0.45); }
  .scene[data-dark] .box { background: #f7f1e8; color: #2b2825; }
  .photo.back::after { content: ''; position: absolute; inset: 0; background: var(--surface); opacity: 0.72; }
  .photo.bottom { -webkit-mask-image: linear-gradient(to bottom, transparent 0%, #000 22%); mask-image: linear-gradient(to bottom, transparent 0%, #000 22%); }
  .photo.top { -webkit-mask-image: linear-gradient(to bottom, #000 70%, transparent 100%); mask-image: linear-gradient(to bottom, #000 70%, transparent 100%); }
  .ori { position: absolute; height: auto; transform-origin: 50% 100%; opacity: 0; filter: drop-shadow(0 22px 16px rgba(60,40,24,0.16)); }
  .stamp { position: absolute; left: 70px; right: 130px; text-align: center; line-height: 1.1; font-weight: 900; color: var(--text); white-space: pre-line; transform-origin: 50% 50%; font-variant-numeric: tabular-nums; text-shadow: 0 10px 28px rgba(60,40,24,0.10); }
  .note { position: absolute; left: 70px; right: 130px; text-align: center; font-size: 26px; font-weight: 700; color: var(--text-3);  ${PHRASE_BREAK_CSS} }
  .net { position: absolute; left: 0; width: 1080px; height: 1000px; overflow: visible; }
  .phone { position: absolute; border-radius: 64px; border: 14px solid #141414; background: #141414; overflow: hidden; box-shadow: 0 30px 80px rgba(0,0,0,0.18); }
  .phone img { display: block; width: 100%; border-radius: 50px; }
  .clipwrap { position: relative; }
  .tap { position: absolute; width: 96px; height: 96px; border-radius: 50%; opacity: 0; pointer-events: none;
         background: rgba(138, 75, 42, 0.18); border: 4px solid rgba(138, 75, 42, 0.55); box-sizing: border-box; }
  .phone-pill { position: absolute; top: 18px; left: 50%; width: 30%; height: 34px; margin-left: -15%; border-radius: 20px; background: #141414; }
  .shot { position: absolute; margin: 0; }
  .shot img { display: block; width: 100%; border-radius: 28px; border: 3px solid var(--border); background: var(--bg); box-shadow: 0 18px 48px rgba(0,0,0,0.10); }
  .shot figcaption { margin: 14px -240px 0; font-size: 26px; font-weight: 700; color: var(--text-2); text-align: center; white-space: nowrap; }
  .end { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center;
         gap: 40px; padding-bottom: 320px; }
  .end-logo-wrap { position: relative; overflow: hidden; padding: 8px 24px; }
  .end-logo { width: 360px; display: block; }
  .end-sweep { position: absolute; top: 0; bottom: 0; left: 0; width: 45%; opacity: 0;
               background: linear-gradient(90deg, rgba(255,255,255,0) 0%, rgba(255,255,255,0.75) 50%, rgba(255,255,255,0) 100%); mix-blend-mode: soft-light; }
  .end-line { font-size: 72px; color: var(--text); }
  .end-store { font-size: 54px; font-weight: 700; color: var(--text); }
</style></head><body data-style="${reel.style || ''}">
${scenes.join('\n')}
${reel.style === 'line' ? '<div class="vignette"></div><div class="grain"></div>' : ''}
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
      await page.evaluate(() => { window.__layoutCheck = true; });
      for (const [i, sc] of reel.scenes.entries()) {
        await page.evaluate((t) => window.seek(t), t0 + sc.sec - EXIT_SEC - 0.05);
        const found = await page.evaluate(layoutProblems, { selector: '.box, .line, .sub, .art, .ori, .chat, .shot, .eyebrow, .center, .note, .stamp, .phone, .end-logo, .end-line, .end-store', safe: SAFE });
        for (const f of found) problems.push(`場面 ${i + 1}: ${f}`);
        t0 += sc.sec;
      }
      await page.evaluate(() => { window.__layoutCheck = false; });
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
if (missingPhotos.size) console.log(`（写真がまだ無いので、今までの絵で書き出しました: ${[...missingPhotos].join('・')}。指示文は npm run mkt:photos）`);
