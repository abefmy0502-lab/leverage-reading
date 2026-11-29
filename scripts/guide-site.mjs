#!/usr/bin/env node
// 📘 orime の説明書を、orime のサイト（/guide/）にも載せる（2026-11-29 オーナー「orime のサイトにも載せる」＝AIO で orime を見つけてもらう）。
//   node scripts/guide-site.mjs  → public/guide/index.html（＝はじめに）・public/guide/<名前>.html・public/guide/img/*.webp・public/sitemap.xml
//   中身は note に貼る下書き（company/note/manual/NN-*.md）と同じ。組み方は scripts/noteMd.mjs。
//   ページはスクリプトなし・1 枚の HTML（CSP の script-src 'self' のまま）。構造化データ（Article・BreadcrumbList・FAQPage）は JSON-LD（実行されないので CSP に掛からない）。
//   記事を直したら、このスクリプトを流し直してコミットする（scripts/guideSite.test.js が古いままを見つける）。
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { esc, metaOf, renderBody } from './noteMd.mjs';
import { readNoteLinks } from './llmsTxt.mjs';

const SRC = 'company/note/manual';
const OUT = 'public/guide';
export const SITE = (process.env.VITE_SITE_URL || 'https://orime.vercel.app').replace(/\/+$/, '');
// App Store の入手先（ボタンは LP を挟まず直接・ct で説明書からの入手を数える）
export const STORE = `${(process.env.VITE_APP_STORE_URL || 'https://apps.apple.com/jp/app/id6821277760').replace(/\?.*$/, '')}`;

// 下書きのファイル名 → URL の名前（00 は /guide/ そのもの）
export function slugOf(file) {
  const n = file.slice(0, 2);
  return n === '00' ? '' : file.replace(/^\d\d-/, '').replace(/\.md$/, '');
}
export const pathOf = (slug) => (slug ? `/guide/${slug}` : '/guide/');
export const shortTitle = (title) => title.replace(/｜orime の説明書.*$/, '').trim();

export function articles() {
  return readdirSync(SRC).filter((f) => /^\d\d-.*\.md$/.test(f)).sort().map((file) => {
    const md = readFileSync(`${SRC}/${file}`, 'utf8');
    const { title, tags } = metaOf(md);
    const date = (md.match(/書いた日：(\d{4})年(\d{1,2})月(\d{1,2})日/) || []).slice(1).map(Number);
    const iso = date.length ? `${date[0]}-${String(date[1]).padStart(2, '0')}-${String(date[2]).padStart(2, '0')}` : '2026-11-29';
    const campaign = (md.match(/utm_campaign=([A-Za-z]+)/) || [])[1] || 'home';
    return { file, n: file.slice(0, 2), slug: slugOf(file), md, title, short: shortTitle(title), tags, date: iso, campaign };
  });
}

// 図の alt は図の中の見出しと一行から
function figureAlt(name) {
  const f = `${SRC}/figures/${name.replace(/^fig-/, '').replace(/\.png$/, '')}.html`;
  if (!existsSync(f)) return '';
  const html = readFileSync(f, 'utf8');
  const text = (cls) => ((html.match(new RegExp(`class="${cls}"[^>]*>([\\s\\S]*?)</p>`)) || [])[1] || '').replace(/<br\s*\/?>/g, '').replace(/<[^>]+>/g, '').trim();
  return [text('h'), text('s')].filter(Boolean).join(' ');
}
function altOf(file, h2, title) {
  if (file.startsWith('fig-')) return `図：${figureAlt(file) || h2}`;
  if (/-header\./.test(file)) return `見出しの画像：${title}`;
  if (/^pv-|tour/.test(file)) return `orime の画面の見本（${h2 || title}）`;
  return `orime の画面の見本：${h2 || title}`;
}

function sizeOf(path) {
  const [w, h] = execFileSync('identify', ['-format', '%w %h', path]).toString().trim().split(' ').map(Number);
  return { w, h };
}
const webpName = (file) => file.replace(/\.(png|jpg)$/, '.webp');
function writeImage(file, sizes) {
  const out = `${OUT}/img/${webpName(file)}`;
  if (!existsSync(out)) execFileSync('convert', [`${SRC}/images/${file}`, '-resize', '1280x>', '-quality', '80', '-define', 'webp:method=6', out]);
  sizes[file] = sizeOf(out);
}

const CSS = `
:root{--bg:#f7f3ec;--surface:#fffdf9;--text:#2f2a23;--text-2:#5d5446;--text-3:#7a705f;--line:#e2d9c7;--accent:#8a4b2a;--accent-ink:#fffdf9;--fill:#efe8dc;
--serif:"Hiragino Mincho ProN","Noto Serif JP","Yu Mincho",serif;--sans:-apple-system,"Hiragino Sans","Noto Sans JP","Yu Gothic",sans-serif;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#1f1c19;--surface:#2a2622;--text:#f1ebe2;--text-2:#cfc5b6;--text-3:#a89e8e;--line:#3d3730;--accent:#d9a27c;--accent-ink:#1f1c19;--fill:#2f2a25}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font-family:var(--sans);font-size:17px;line-height:1.9;word-break:auto-phrase;line-break:strict;overflow-wrap:anywhere}
a{color:var(--accent);text-underline-offset:3px}
.bar{max-width:760px;margin:0 auto;padding:16px;display:flex;align-items:center;justify-content:space-between;gap:16px}
.bar a.logo{display:inline-flex;min-height:44px;align-items:center}.bar img{height:24px;width:auto;display:block}
.bar .get{display:inline-flex;align-items:center;min-height:44px;padding:0 16px;border:1px solid var(--line);border-radius:12px;color:var(--text);text-decoration:none;font-size:15px;font-weight:600}
main{max-width:760px;margin:0 auto;padding:0 16px 48px}
.crumb{margin:8px 0 16px;font-size:13px;color:var(--text-3)}.crumb a{color:var(--text-3)}
h1{font-family:var(--serif);font-weight:700;font-size:28px;line-height:1.5;margin:0 0 8px;text-wrap:balance}
.meta{margin:0 0 24px;font-size:13px;color:var(--text-3)}
h2{font-family:var(--serif);font-weight:700;font-size:22px;line-height:1.55;margin:48px 0 12px;padding-top:16px;border-top:1px solid var(--line);text-wrap:balance}
h3{font-size:18px;line-height:1.6;margin:32px 0 8px}
p{margin:0 0 12px}ul,ol{margin:0 0 16px;padding-left:1.4em}li{margin:4px 0}
strong{font-weight:700}
figure{margin:24px 0}figure img{display:block;width:100%;height:auto;border-radius:12px;border:1px solid var(--line);background:var(--fill)}
.hero{margin:0 0 24px}
.note{font-size:13px;color:var(--text-3);margin:-12px 0 24px}
hr{border:0;border-top:1px solid var(--line);margin:32px 0}
.cta{margin:32px 0 8px}.cta a{display:flex;align-items:center;justify-content:center;min-height:48px;padding:0 24px;border-radius:12px;background:var(--accent);color:var(--accent-ink);font-weight:700;text-decoration:none}
.closing{font-family:var(--serif);font-size:20px;line-height:1.7;margin:32px 0 0}
.toc{margin:48px 0 0;padding:24px;background:var(--surface);border:1px solid var(--line);border-radius:12px}
.toc h2{margin:0 0 8px;padding:0;border:0;font-size:18px}.toc ol{margin:0;padding-left:1.6em}.toc li{margin:8px 0;line-height:1.6}
.toc [aria-current]{font-weight:700;color:var(--text);text-decoration:none}
.pager{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:24px 0 0}
.pager a{display:block;padding:12px 16px;min-height:44px;border:1px solid var(--line);border-radius:12px;text-decoration:none;color:var(--text);font-size:15px;line-height:1.6}
.pager span{display:block;font-size:12px;color:var(--text-3)}.pager .next{text-align:right;grid-column:2}
footer{max-width:760px;margin:0 auto;padding:24px 16px 48px;font-size:13px;color:var(--text-3);border-top:1px solid var(--line)}
footer a{color:var(--text-3);display:inline-block;min-height:44px;line-height:44px;margin-right:16px}
@media (min-width:768px){h1{font-size:34px}main,.bar,footer{padding-left:32px;padding-right:32px}}
`.replace(/\n/g, '');

function ldJson(obj) { return `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`; }

export function buildPage(a, all, sizes, note) {
  const idx = all.indexOf(a);
  const url = `${SITE}${pathOf(a.slug)}`;
  const header = `${a.n}-header.png`;
  const lp = `/lp?utm_source=guide&utm_medium=manual&utm_campaign=${encodeURIComponent(a.campaign)}`;
  const store = `${STORE}?ct=guide_${encodeURIComponent(a.campaign)}`;
  const img = (file, alt, cls = '', eager = false) => {
    const s = sizes[file];
    return `<figure${cls ? ` class="${cls}"` : ''}><img src="/guide/img/${webpName(file)}" width="${s.w}" height="${s.h}" alt="${esc(alt)}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async"></figure>`;
  };
  const { html, sections } = renderBody(a.md, {
    image: (files, ctx) => files.map((f) => img(f, altOf(f, ctx.h2, a.short))).join('\n'),
    // サイトの中の目次は、各ページの下に置く（note のトップへのリンクと「説明書の目次 →」の行は出さない）
    skipLine: (l) => /^説明書の目次\s*→/.test(l) || /note\.com\/orime_app/.test(l),
    link: (u) => (u.startsWith(`${SITE}/lp`) || u.startsWith('https://orime.vercel.app/lp') ? lp : u),
    olItem: (i, text, ctx, inline) => {
      if (a.n === '00' && /目次/.test(ctx.h2) && all[i]) return `<a href="${pathOf(all[i].slug)}">${inline(text)}</a>`;
      return inline(text);
    },
    paragraph: (l, _ctx, inline) => {
      if (/^（画面は見本です/.test(l)) return `<p class="note">${inline(l.replace(/^（|）$/g, ''))}</p>`;
      if (/^orime を入れる\s*→/.test(l)) return `<p class="cta"><a href="${esc(store)}">App Store で orime を入手</a></p>`;
      if (/^書いた日：/.test(l)) return `<p class="meta">${inline(l)}</p>`;
      if (/^今日の一行が、/.test(l)) return `<p class="closing">${inline(l)}</p>`;
      return null;
    },
  });
  const firstPara = (a.md.split('\n---\n').slice(2).join('\n').trim().split('\n\n')[0] || '').replace(/\n/g, '').replace(/\*\*/g, '');
  const description = firstPara.length > 120 ? `${firstPara.slice(0, 119)}…` : firstPara;
  const faq = sections.filter((s) => /？$/.test(s.h2) && s.text.length).slice(0, 12).map((s) => ({
    '@type': 'Question', name: s.h2, acceptedAnswer: { '@type': 'Answer', text: s.text.join('\n').slice(0, 1200) },
  }));
  const noteUrl = a.n === '00' ? note.home : '';
  const prev = idx > 0 ? all[idx - 1] : null;
  const next = idx < all.length - 1 ? all[idx + 1] : null;
  const toc = `<nav class="toc" aria-label="orime の説明書の目次"><h2>orime の説明書</h2><ol start="0">${all.map((x) => `<li>${x === a ? `<a aria-current="page">${esc(x.short)}</a>` : `<a href="${pathOf(x.slug)}">${esc(x.short)}</a>`}</li>`).join('')}</ol></nav>`;
  const pager = `<nav class="pager" aria-label="前後の記事">${prev ? `<a class="prev" href="${pathOf(prev.slug)}"><span>前の記事</span>${esc(prev.short)}</a>` : ''}${next ? `<a class="next" href="${pathOf(next.slug)}"><span>次の記事</span>${esc(next.short)}</a>` : ''}</nav>`;
  const ld = [
    { '@context': 'https://schema.org', '@type': 'Article', headline: a.short, description, image: `${SITE}/guide/img/${webpName(header)}`, datePublished: a.date, dateModified: a.date, inLanguage: 'ja', mainEntityOfPage: url,
      author: { '@type': 'Organization', name: 'orime', url: `${SITE}/lp` }, publisher: { '@type': 'Organization', name: 'orime', logo: { '@type': 'ImageObject', url: `${SITE}/logo-lockup.png` } },
      about: { '@type': 'SoftwareApplication', name: 'orime', applicationCategory: 'LifestyleApplication', operatingSystem: 'iOS' } },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'orime', item: `${SITE}/lp` },
      { '@type': 'ListItem', position: 2, name: 'orime の説明書', item: `${SITE}/guide/` },
      ...(a.slug ? [{ '@type': 'ListItem', position: 3, name: a.short, item: url }] : []),
    ] },
    ...(faq.length ? [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq }] : []),
  ];
  return `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(a.title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="article"><meta property="og:site_name" content="orime"><meta property="og:title" content="${esc(a.title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${url}"><meta property="og:image" content="${SITE}/guide/img/${webpName(header)}"><meta property="og:locale" content="ja_JP"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#f7f3ec" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#1f1c19" media="(prefers-color-scheme: dark)">
<link rel="icon" href="/favicon-32.png" sizes="32x32"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<style>${CSS}</style>
${ld.map(ldJson).join('\n')}
</head><body>
<header class="bar"><a class="logo" href="/lp?utm_source=guide&amp;utm_medium=manual&amp;utm_campaign=logo" aria-label="orime のトップ"><picture><source srcset="/brand/orime-lockup-dark.svg" media="(prefers-color-scheme: dark)"><img src="/brand/orime-lockup.svg" alt="orime" width="96" height="24"></picture></a><a class="get" href="${esc(store)}">App Store で入手</a></header>
<main>
<p class="crumb"><a href="/lp">orime</a> › ${a.slug ? `<a href="/guide/">説明書</a> › ${esc(a.short)}` : '説明書'}</p>
<article>
<h1>${esc(a.short)}</h1>
<p class="meta">orime の説明書 ${Number(a.n) ? `${Number(a.n)}` : 'はじめに'}</p>
${img(header, altOf(header, '', a.short), 'hero', true)}
${html}
${noteUrl ? `<p class="meta">この説明書は <a href="${esc(noteUrl)}">note</a> でも読めます。</p>` : ''}
</article>
${pager}
${toc}
</main>
<footer><a href="/lp">orime</a><a href="/legal/terms">利用規約</a><a href="/legal/privacy">プライバシーポリシー</a></footer>
</body></html>
`;
}

export function buildSitemap(all) {
  const urls = [`${SITE}/lp`, ...all.map((a) => `${SITE}${pathOf(a.slug)}`), `${SITE}/legal/terms`, `${SITE}/legal/privacy`];
  const last = all.map((a) => a.date).sort().pop();
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${u}</loc>${u.includes('/guide/') ? `<lastmod>${last}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const all = articles();
  if (existsSync(OUT)) rmSync(OUT, { recursive: true, force: true });
  mkdirSync(`${OUT}/img`, { recursive: true });
  const note = readNoteLinks(JSON.parse(readFileSync('public/note-links.json', 'utf8')));
  const sizes = {};
  for (const a of all) {
    const { images } = renderBody(a.md);
    for (const f of [`${a.n}-header.png`, ...images]) writeImage(f, sizes);
  }
  for (const a of all) {
    writeFileSync(`${OUT}/${a.slug || 'index'}.html`, buildPage(a, all, sizes, note));
    console.log(`✓ ${pathOf(a.slug)}  ${a.short}`);
  }
  writeFileSync(`${OUT}/guide.json`, `${JSON.stringify(all.map((a) => ({ path: pathOf(a.slug), title: a.short })), null, 1)}\n`);
  writeFileSync('public/sitemap.xml', buildSitemap(all));
  console.log('✓ public/sitemap.xml');
}
