// 📘 サイトの説明書（/guide/・scripts/guide-site.mjs）が、note の下書きと食い違っていないか（2026-11-29）。
//   下書きを直したら `node scripts/guide-site.mjs` を流してコミットする。
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { articles, pathOf } from './guide-site.mjs';
import { renderBody } from './noteMd.mjs';
import { buildLlmsTxt } from './llmsTxt.mjs';

const fileOf = (slug) => `public/guide/${slug || 'index'}.html`;

describe('サイトの説明書', () => {
  const all = articles();
  it('11 本すべてのページがある', () => {
    expect(all.length).toBe(11);
    for (const a of all) expect(existsSync(fileOf(a.slug)), a.file).toBe(true);
  });
  it('見出しと画像が下書きと同じ（書き出し直し忘れ）', () => {
    for (const a of all) {
      const html = readFileSync(fileOf(a.slug), 'utf8');
      const { sections, images } = renderBody(a.md);
      for (const s of sections) expect(html, `${a.file}: ${s.h2}`).toContain(s.h2.replace(/\*\*/g, ''));
      for (const f of images) expect(html, `${a.file}: ${f}`).toContain(`/guide/img/${f.replace(/\.(png|jpg)$/, '.webp')}`);
    }
  });
  it('ページの画像はすべてある・スクリプトを置かない（CSP）・題と正規の URL', () => {
    for (const a of all) {
      const html = readFileSync(fileOf(a.slug), 'utf8');
      for (const m of html.matchAll(/src="\/guide\/img\/([\w.-]+)"/g)) expect(existsSync(`public/guide/img/${m[1]}`), m[1]).toBe(true);
      expect(html.replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')).not.toMatch(/<script/);
      expect(html).toContain(`<link rel="canonical" href="https://orime.vercel.app${pathOf(a.slug)}">`);
      expect(html).not.toMatch(/【(?!画像|画面)/);
    }
  });
  it('llms.txt に説明書が並ぶ', () => {
    const guide = JSON.parse(readFileSync('public/guide/guide.json', 'utf8'));
    const txt = buildLlmsTxt({ site: 'https://orime.vercel.app', note: null, guide });
    expect(txt).toContain('https://orime.vercel.app/guide/soudan');
    expect(txt).toContain('[使い方の説明書](https://orime.vercel.app/guide/)');
  });
});
