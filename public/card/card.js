// 🖼 アプリなしで作れる 1 枚（/card）の画面と、画像を描く部分。計算は cardCore.js。
import { LIMITS, TEMPLATES, clean, cleanTitle, wrapText, shareText, missing, fileName } from './cardCore.js';

const W = 1080;
const H = 1350;
const C = { bg: '#f7f5f1', text: '#2b2825', text2: '#5f5a53', accent: '#8a4b2a', line: '#dcd7ce' };
const SERIF = '"Zen Old Mincho", "Hiragino Mincho ProN", "Yu Mincho", serif';
const SANS = '"Noto Sans JP", "Hiragino Sans", sans-serif';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
let template = TEMPLATES.includes(params.get('t')) ? params.get('t') : 'year';
let logo = null;
let lastBlob = null;

function data() {
  if (template === 'five') return { titles: [1, 2, 3, 4, 5].map((i) => $(`f${i}`).value) };
  return { title: $('title').value, author: $('author').value, line: $('line').value };
}

function loadLogo() {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = '/logo-lockup.png';
  });
}

async function fontsReady(text) {
  if (!document.fonts || !document.fonts.load) return;
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load(`700 80px "Zen Old Mincho"`, text),
        document.fonts.load(`400 40px "Zen Old Mincho"`, text),
        document.fonts.load(`500 30px "Noto Sans JP"`, text),
      ]),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
  } catch { /* 端末の書体で描く */ }
}

function drawLogo(ctx) {
  // ロゴは必ず入れる（右下・小さく）。画像に URL は入れない（アプリの写真で共有と同じ決まり）。
  if (!logo) return;
  const h = 120;
  const w = (logo.width / logo.height) * h;
  ctx.drawImage(logo, W - 96 - w, H - 96 - h, w, h);
}

function drawYear(ctx, d) {
  const now = new Date();
  const title = cleanTitle(d.title);
  const author = clean(d.author, LIMITS.author);
  const line = clean(d.line, LIMITS.line);
  const left = 96;
  const maxW = W - left * 2;
  let y = 150;
  ctx.fillStyle = C.accent;
  ctx.font = `500 34px ${SANS}`;
  ctx.fillText(`${now.getFullYear()} 年の一冊`, left, y);
  y += 40;
  ctx.fillStyle = C.line;
  ctx.fillRect(left, y, 72, 3);
  y += 110;
  ctx.fillStyle = C.text;
  ctx.font = `700 84px ${SERIF}`;
  const tLines = wrapText(`『${title}』`, maxW, (t) => ctx.measureText(t).width, 4);
  for (const l of tLines) { ctx.fillText(l, left - 20, y); y += 112; }
  if (author) {
    ctx.fillStyle = C.text2;
    ctx.font = `400 36px ${SANS}`;
    ctx.fillText(author, left, y - 30);
    y += 50;
  }
  if (line) {
    y += 70;
    ctx.fillStyle = C.accent;
    ctx.fillRect(left, y - 46, 4, 1);
    ctx.font = `400 50px ${SERIF}`;
    const lLines = wrapText(`「${line}」`, maxW - 36, (t) => ctx.measureText(t).width, 5);
    const top = y - 48;
    ctx.fillStyle = C.text;
    for (const l of lLines) { ctx.fillText(l, left + 32, y); y += 80; }
    ctx.fillStyle = C.accent;
    ctx.fillRect(left, top, 4, y - top - 50);
  }
  ctx.fillStyle = C.text2;
  ctx.font = `500 30px ${SANS}`;
  ctx.fillText('今年の一冊と、その一行', left, H - 130);
}

function drawFive(ctx, d) {
  const titles = (d.titles || []).map(cleanTitle).filter(Boolean).slice(0, 5);
  const left = 96;
  const maxW = W - left * 2 - 80;
  let y = 170;
  ctx.fillStyle = C.text;
  ctx.font = `700 76px ${SERIF}`;
  ctx.fillText('名刺代わりの', left, y);
  y += 100;
  ctx.fillText('ビジネス書 5 選', left, y);
  y += 60;
  ctx.fillStyle = C.line;
  ctx.fillRect(left, y, 72, 3);
  y += 110;
  titles.forEach((t, i) => {
    ctx.fillStyle = C.accent;
    ctx.font = `500 40px ${SANS}`;
    ctx.fillText(String(i + 1), left, y);
    ctx.fillStyle = C.text;
    ctx.font = `400 48px ${SERIF}`;
    const ls = wrapText(`『${t}』`, maxW, (s) => ctx.measureText(s).width, 2);
    ls.forEach((l, j) => ctx.fillText(l, left + 60 - (j === 0 ? 16 : 0), y + j * 64));
    y += 64 * ls.length + 56;
  });
}

async function render() {
  const d = data();
  const err = missing(template, d);
  $('err').textContent = err;
  $('share').disabled = !!err;
  $('save').disabled = !!err;
  const canvas = $('canvas');
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  if (!err) {
    await fontsReady(JSON.stringify(d));
    ctx.textBaseline = 'alphabetic';
    if (template === 'five') drawFive(ctx, d); else drawYear(ctx, d);
  }
  drawLogo(ctx);
  lastBlob = null;
}

function toBlob() {
  return new Promise((res) => $('canvas').toBlob((b) => res(b), 'image/png'));
}

async function save() {
  const blob = lastBlob || (lastBlob = await toBlob());
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName(template);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

async function share() {
  const blob = lastBlob || (lastBlob = await toBlob());
  const text = shareText(template, data());
  const file = new File([blob], fileName(template), { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], text }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  // 共有できない端末（パソコンなど）は、画像を保存して文をコピーする
  await save();
  try { await navigator.clipboard.writeText(text); $('err').textContent = '画像を保存し、投稿の文をコピーしました。'; } catch { $('err').textContent = '画像を保存しました。'; }
}

function setTemplate(t) {
  template = t;
  for (const b of document.querySelectorAll('[data-t]')) b.setAttribute('aria-pressed', String(b.dataset.t === t));
  $('form-year').hidden = t !== 'year';
  $('form-five').hidden = t !== 'five';
  history.replaceState(null, '', `?t=${t}`);
  render();
}

let timer = 0;
function scheduleRender() { clearTimeout(timer); timer = setTimeout(render, 150); }

(async () => {
  logo = await loadLogo();
  for (const b of document.querySelectorAll('[data-t]')) b.addEventListener('click', () => setTemplate(b.dataset.t));
  for (const el of document.querySelectorAll('input, textarea')) el.addEventListener('input', scheduleRender);
  $('share').addEventListener('click', share);
  $('save').addEventListener('click', save);
  setTemplate(template);
})();
