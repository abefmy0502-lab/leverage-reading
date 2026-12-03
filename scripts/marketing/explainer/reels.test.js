import { describe, it, expect } from 'vitest';
import { REELS, reelTexts, reelDuration } from './reels.mjs';
import { ART } from './art.mjs';
import { checkCopy } from '../weekly-drafts.mjs';
import { SAFE, glueSpaces } from '../safeZone.mjs';
import { SCENARIOS, openingTitle } from '../scenarios.mjs';

describe('動くイラストの動画の台本', () => {
  it('使わない言い方が無い', () => {
    for (const r of REELS) expect(checkCopy(reelTexts(r).join('\n'))).toEqual([]);
  });
  it('長さは 15〜40 秒・最後は終わりのカード', () => {
    for (const r of REELS) {
      expect(reelDuration(r)).toBeGreaterThanOrEqual(15);
      expect(reelDuration(r)).toBeLessThanOrEqual(40);
      expect(r.scenes.at(-1).items[0].type).toBe('end');
    }
  });
  it('絵はある物だけ・大事なものは Instagram の画面の字に重ならない所に', () => {
    for (const r of REELS) for (const s of r.scenes) for (const it of s.items) {
      if (it.type === 'art') {
        expect(ART[it.name]).toBeTruthy();
        expect(it.x).toBeGreaterThanOrEqual(SAFE.left);
        expect(it.x + it.w).toBeLessThanOrEqual(SAFE.right);
        const [, , vw, vh] = ART[it.name].viewBox.split(' ').map(Number);
        expect(it.y + (it.w * vh) / vw).toBeLessThanOrEqual(SAFE.bottom); // 絵の下の端も安全な範囲に
      }
      if (it.y != null && it.type !== 'net') { // net は飾りの点と線の舞台（中身は真ん中より上・はみ出しは書き出しの配置の点検が見る）
        expect(it.y).toBeGreaterThanOrEqual(SAFE.top);
        expect(it.y).toBeLessThan(SAFE.bottom);
      }
    }
  });
});

// 🐾 オリ（2026-12-03）: 絵はある物だけ・全身が安全な範囲に・「これからは」の場面はいつも「ひらめいた」
import { readFileSync, existsSync } from 'node:fs';
const pngSize = (file) => { const b = readFileSync(file); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };
describe('オリ', () => {
  it('絵はある物だけ・全身が Instagram の画面の字に重ならない所に', () => {
    for (const r of REELS) for (const s of r.scenes) for (const it of s.items) {
      if (it.type !== 'ori') continue;
      const file = `scripts/marketing/explainer/ori/${it.pose}.png`;
      expect(existsSync(file)).toBe(true);
      const { w, h } = pngSize(file);
      const x = it.x ?? (1080 - it.w) / 2;
      expect(x).toBeGreaterThanOrEqual(SAFE.left);
      expect(x + it.w).toBeLessThanOrEqual(SAFE.right + 120);
      expect(it.y + (it.w * h) / w).toBeLessThanOrEqual(SAFE.bottom);
    }
  });
  it('線の型の「これからは」の場面には、ひらめいたオリ', () => {
    for (const r of REELS.filter((x) => x.name.startsWith('line-') && x.scenes.some((s) => s.items.some((it) => it.type === 'ori')))) {
      const payoff = r.scenes.find((s) => s.items.some((it) => String(it.text || '').startsWith('これからは')));
      expect(payoff.items.some((it) => it.type === 'ori' && it.pose === 'idea')).toBe(true);
    }
  });
});

describe('冒頭の困っていることと改行', () => {
  it('概念の動画は 1 つめの場面に困っていることの大きな絵', () => {
    for (const r of REELS.filter((x) => x.name.startsWith('concept-') && x.style !== 'line')) { // 線の型は、最初の一行の点が冒頭の絵の代わり
      const art = r.scenes[0].items.find((it) => it.type === 'art');
      expect(art?.name).toMatch(/^problem/);
      expect(art.w).toBeGreaterThanOrEqual(600);
    }
  });
  it('画面の動画の困っていることの絵はある物だけ・冒頭の題は「↓」より前', () => {
    for (const s of SCENARIOS.filter((x) => x.problem)) {
      expect(ART[s.problem]).toBeTruthy();
      expect(openingTitle(s)).not.toContain('↓');
      expect(s.steps.filter((st) => st.intro).every((st) => !st.tap && !st.type && !st.upload)).toBe(true);
    }
  });
  it('数と単位の間の半角の空きでは割らない', () => {
    expect(glueSpaces('1 日 15 分')).toBe('1\u00a0日\u00a015\u00a0分');
  });
});

// 2026-11-22 オーナー「動画は初めてアプリのことを知る人でも内容がわかるように」
import { clarityProblems } from '../clarity.mjs';
import { explainerLines } from './lines.mjs';
describe('初めての人にも分かる順と言葉', () => {
  it('概念の動画: 困っていること → orime とは → 使い方 → これからは → 無料で試せる', () => {
    for (const r of REELS.filter((x) => /^(concept|line)-/.test(x.name))) {
      expect(clarityProblems(explainerLines(r).slice(0, -1), { checkLength: false })).toEqual([]);
    }
  });
  it('画面の動画（冒頭に困っていることの絵がある台本）も同じ決まり', () => {
    for (const s of SCENARIOS.filter((x) => x.problem)) {
      expect(clarityProblems([openingTitle(s), ...s.steps.filter((x) => x.say).map((x) => x.say)])).toEqual([]);
    }
  });
});
