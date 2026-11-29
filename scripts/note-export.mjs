#!/usr/bin/env node
// 📘 note の説明書の下書き（company/note/manual/NN-*.md）を、note の編集画面にそのまま貼れるページに書き出す（2026-11-29）。
//   node scripts/note-export.mjs   → company/note/manual/publish/NN.html と index.html
//   使い方: ブラウザで NN.html を開く →「題」をコピーして note の題へ → 本文の枠の中を全部選んでコピー → note の本文へ貼る
//   （見出しは「大見出し」、箇条書き・太字・リンクのまま入る）。黄色の「ここに画像」の所に、横に出ている画像をドラッグする。
//   下書きの頭の「> …」の注記と【】の書き込み欄は、本文に入れない（【】は赤で残して気づけるようにする）。
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const DIR = 'company/note/manual';
const OUT = `${DIR}/publish`;
mkdirSync(OUT, { recursive: true });

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function inline(s) {
  let t = esc(s);
  t = t.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/(https:\/\/[^\s）)]+)/g, '<a href="$1">$1</a>');
  t = t.replace(/【([^】]*)】/g, '<mark class="todo">【$1】</mark>');
  return t;
}

export function toNote(md) {
  const lines = md.split('\n');
  let title = '';
  const tagLine = lines.find((l) => l.startsWith('**ハッシュタグ（案）**'));
  const tags = tagLine ? tagLine.replace(/^\*\*ハッシュタグ（案）\*\*[:：]\s*/, '').trim() : '';
  const tl = lines.find((l) => l.startsWith('**題（案）**'));
  if (tl) title = tl.replace(/^\*\*題（案）\*\*[:：]\s*/, '').trim();
  // 本文は 2 つめの「---」の後から
  let i = 0, rules = 0;
  for (; i < lines.length; i++) { if (lines[i].trim() === '---') { rules++; if (rules === 2) { i++; break; } } }
  const body = lines.slice(i);
  const out = [];
  const images = [];
  let list = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of body) {
    const l = raw.trimEnd();
    if (!l.trim()) { close(); continue; }
    if (l.trim() === '---') { close(); out.push('<hr>'); continue; }
    const img = l.match(/^【(?:画像|画面)：(.+)】$/);
    if (img) {
      close();
      const files = [...img[1].matchAll(/images\/([\w.-]+\.(?:png|jpg))/g)].map((m) => m[1]);
      files.forEach((f) => images.push(f));
      out.push(`<p class="img">📷 ここに画像：${files.length ? files.join('・') : esc(img[1])}</p>`);
      continue;
    }
    const md = l.match(/^!\[[^\]]*\]\(images\/([\w.-]+\.(?:png|jpg))\)$/);
    if (md) { close(); images.push(md[1]); out.push(`<p class="img">📷 ここに画像：${md[1]}</p>`); continue; }
    let m;
    if ((m = l.match(/^###\s+(.*)/))) { close(); out.push(`<h3>${inline(m[1])}</h3>`); continue; }
    if ((m = l.match(/^##\s+(.*)/))) { close(); out.push(`<h2>${inline(m[1])}</h2>`); continue; }
    if ((m = l.match(/^[-*]\s+(.*)/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    if ((m = l.match(/^\d+\.\s+(.*)/))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); continue; }
    close();
    out.push(`<p>${inline(l)}</p>`);
  }
  close();
  return { title, tags, html: out.join('\n'), images: [...new Set(images)] };
}

const files = readdirSync(DIR).filter((f) => /^\d\d-.*\.md$/.test(f)).sort();
const index = [];
for (const f of files) {
  const n = f.slice(0, 2);
  const { title, tags, html, images } = toNote(readFileSync(`${DIR}/${f}`, 'utf8'));
  index.push({ n, title });
  const page = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
body{margin:0;font-family:"Hiragino Sans","Noto Sans JP",sans-serif;background:#f4f1ea;color:#2f2a23}
.wrap{display:grid;grid-template-columns:minmax(0,720px) 300px;gap:32px;max-width:1080px;margin:0 auto;padding:32px 16px}
.box{background:#fff;border-radius:12px;padding:24px 32px}
.label{font-size:13px;color:#7a705f;margin:0 0 8px}
.title{font-size:24px;font-weight:700;margin:0 0 24px;user-select:all}
.body{line-height:1.9;font-size:16px}
.body h2{font-size:22px;margin:32px 0 8px}
.body h3{font-size:18px;margin:24px 0 8px}
.img{background:#fff3c4;border-radius:8px;padding:8px 12px;font-size:14px}
mark.todo{background:#ffd6d6}
aside img{width:100%;border-radius:8px;margin:0 0 4px;display:block}
aside p{font-size:12px;margin:0 0 16px;color:#5d5446}
.steps{font-size:13px;line-height:1.7;color:#5d5446;background:#fff;border-radius:12px;padding:12px 16px;margin:0 0 16px}
</style></head><body><div class="wrap"><main>
<div class="box"><p class="label">題（クリックで全部選べます → コピー → note の題へ）</p><p class="title">${esc(title)}</p>
${tags ? `<p class="label">ハッシュタグ（公開の設定で入れる）</p><p class="title" style="font-size:16px;font-weight:400">${esc(tags)}</p>` : ''}
<p class="label">本文（この枠の中を全部選んでコピー → note の本文へ貼る）</p>
<div class="body" id="body">
${html}
</div></div></main>
<aside><div class="steps">① 見出し画像（いちばん上）を note の「見出し画像」に入れる<br>② 題をコピーして貼る<br>③ 本文を全部選んでコピーして貼る<br>④ 黄色の「ここに画像」の行を消して、その場所に下の画像をドラッグ<br>⑤ 赤い【】が残っていれば埋める</div>
<img src="../images/${n}-header.png" alt=""><p>見出し画像 ${n}-header.png</p>
${images.map((im) => `<img src="../images/${im}" alt=""><p>${im}</p>`).join('\n')}
</aside></div></body></html>`;
  writeFileSync(`${OUT}/${n}.html`, page);
  console.log(`✓ ${OUT}/${n}.html  ${title}`);
}
writeFileSync(`${OUT}/index.html`, `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>note の説明書</title></head><body style="font-family:sans-serif;padding:24px;line-height:2">
<h1 style="font-size:20px">note の説明書（貼る用）</h1><ol start="0">${index.map((x) => `<li><a href="${x.n}.html">${esc(x.title)}</a></li>`).join('')}</ol></body></html>`);
