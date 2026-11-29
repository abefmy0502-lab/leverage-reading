// 📘 note の説明書の下書き（company/note/manual/NN-*.md）を HTML に組む（2026-11-29）。
//   note に貼るページ（scripts/note-export.mjs）と、orime のサイトの説明書（scripts/guide-site.mjs・/guide/）が同じ組み方を使う。
//   下書きの頭の「> …」の注記・題（案）・ハッシュタグ（案）は本文に入れない（本文は 2 つめの「---」の後から）。

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function metaOf(md) {
  const lines = md.split('\n');
  const pick = (label) => {
    const l = lines.find((x) => x.startsWith(`**${label}**`));
    return l ? l.replace(new RegExp(`^\\*\\*${label}\\*\\*[:：]\\s*`), '').trim() : '';
  };
  return { title: pick('題（案）'), tags: pick('ハッシュタグ（案）') };
}

export function bodyLines(md) {
  const lines = md.split('\n');
  let i = 0, rules = 0;
  for (; i < lines.length; i++) { if (lines[i].trim() === '---') { rules++; if (rules === 2) { i++; break; } } }
  return lines.slice(i);
}

// opts.image(files, ctx) → 画像の行の HTML（files は images/ の名前）・opts.link(url) → a の href（null＝リンクにしない）
// opts.skipLine(line) → true の行は出さない・opts.olItem(index, text, ctx) → li の中身（目次のリンクなど）
export function renderBody(md, opts = {}) {
  const out = [];
  const images = [];
  const sections = []; // { h2, text[] }＝よくある質問の構造化データ用
  let list = null, olIndex = 0, h2 = '';
  // 同じ段落の行は 1 つの <p> に <br> でつなぐ（空行のところだけ段落を分ける＝note でも行ごとに大きな空きが入らない・2026-11-29 オーナー「普通の文章の改行の間が大きすぎない？」）
  let para = [];
  const flushPara = () => { if (para.length) { out.push(`<p>${para.join('<br>')}</p>`); para = []; } };
  const close = () => { flushPara(); if (list) { out.push(`</${list}>`); list = null; } };
  const linkHtml = (url) => {
    const href = opts.link ? opts.link(url) : url;
    return href ? `<a href="${esc(href)}">${esc(opts.linkText ? opts.linkText(url) : url)}</a>` : esc(url);
  };
  const inline = (s) => {
    let t = esc(s);
    t = t.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    t = t.replace(/(https:\/\/[^\s）)<]+)/g, (u) => linkHtml(u.replace(/&amp;/g, '&')));
    t = t.replace(/【([^】]*)】/g, '<mark class="todo">【$1】</mark>');
    return t;
  };
  const addText = (s) => { if (sections.length) sections[sections.length - 1].text.push(s.replace(/\*\*/g, '')); };
  for (const raw of bodyLines(md)) {
    const l = raw.trimEnd();
    if (!l.trim()) { close(); continue; }
    if (opts.skipLine && opts.skipLine(l)) continue;
    if (l.trim() === '---') { close(); out.push('<hr>'); continue; }
    const img = l.match(/^【(?:画像|画面)：(.+)】$/);
    if (img) {
      close();
      const files = [...img[1].matchAll(/images\/([\w.-]+\.(?:png|jpg))/g)].map((m) => m[1]);
      files.forEach((f) => images.push(f));
      out.push(opts.image ? opts.image(files, { h2 }) : `<p class="img">📷 ここに画像：${files.length ? files.join('・') : esc(img[1])}</p>`);
      continue;
    }
    let m;
    if ((m = l.match(/^###\s+(.*)/))) { close(); out.push(`<h3>${inline(m[1])}</h3>`); addText(m[1]); continue; }
    if ((m = l.match(/^##\s+(.*)/))) { close(); h2 = m[1]; olIndex = 0; sections.push({ h2: m[1], text: [] }); out.push(`<h2>${inline(m[1])}</h2>`); continue; }
    if ((m = l.match(/^[-*]\s+(.*)/))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); addText(m[1]); continue; }
    if ((m = l.match(/^\d+\.\s+(.*)/))) {
      if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; olIndex = 0; }
      olIndex += 1;
      out.push(`<li>${opts.olItem ? opts.olItem(olIndex, m[1], { h2 }, inline) : inline(m[1])}</li>`);
      addText(m[1]);
      continue;
    }
    if (list) { out.push(`</${list}>`); list = null; }
    if (opts.paragraph) {
      const p = opts.paragraph(l, { h2 }, inline);
      if (p != null) { flushPara(); out.push(p); continue; }
    }
    para.push(inline(l));
    addText(l);
  }
  close();
  return { html: out.join('\n'), images: [...new Set(images)], sections };
}

// note に貼る形（今までと同じ）
export function toNote(md) {
  const { title, tags } = metaOf(md);
  const { html, images } = renderBody(md);
  return { title, tags, html, images };
}
