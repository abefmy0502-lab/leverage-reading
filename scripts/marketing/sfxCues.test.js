import { describe, it, expect } from 'vitest';
import { explainerCues, thinCues, placeCues, screenCues } from './sfxCues.js';

const reel = { scenes: [
  { sec: 4, items: [{ type: 'text', at: 0.1 }, { type: 'box', at: 0.4 }, { type: 'art', at: 0.8, dur: 1.8 }] },
  { sec: 3, items: [{ type: 'box', at: 0.1 }] },
  { sec: 3, items: [{ type: 'end' }] },
] };

describe('効果音の置き場所', () => {
  it('箱・絵・最後のカードにだけ置く（最初の場面は 0.5 秒・次からは 0.3 秒先から）', () => {
    expect(explainerCues(reel)).toEqual([
      { t: 0.12, role: 'whoosh.short' },
      { t: 2.1, role: 'land.light' },
      { t: 4.02, role: 'whoosh.short' },
      { t: 7.15, role: 'hit' },
    ]);
  });
  it('同じ役が近すぎたら後ろを落とす', () => {
    expect(thinCues([{ t: 1, role: 'a' }, { t: 1.2, role: 'a' }, { t: 1.2, role: 'b' }])).toEqual([{ t: 1, role: 'a' }, { t: 1.2, role: 'b' }]);
  });
  it('take を順に使い、揃え位置ぶん前から鳴らす', () => {
    const lock = { roles: {
      'whoosh.short': { align: 'peak', level_db: -9, takes: [{ file: 'w1.wav', peak_s: 0.13, onset_s: 0.09 }, { file: 'w2.wav', peak_s: 0.13 }] },
      hit: { align: 'onset', level_db: -3, takes: [{ file: 'h.wav', onset_s: 0 }] },
    } };
    expect(placeCues([{ t: 1, role: 'whoosh.short' }, { t: 2, role: 'whoosh.short' }, { t: 3, role: 'hit' }, { t: 4, role: 'nope' }], lock)).toEqual([
      { file: 'w1.wav', startMs: 870, gainDb: -13 },
      { file: 'w2.wav', startMs: 1870, gainDb: -13 },
      { file: 'h.wav', startMs: 3000, gainDb: -7 },
    ]);
  });
  it('画面の動画: 押した所にカチッ・最後に鐘', () => {
    expect(screenCues({ taps: [1, 1.1, 3, 40], endAt: 20, duration: 25 })).toEqual([
      { t: 1, role: 'click' }, { t: 3, role: 'click' }, { t: 20.15, role: 'hit' },
    ]);
  });
});
