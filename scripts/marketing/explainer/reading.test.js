import { describe, it, expect } from 'vitest';
import { needSec, readingWarnings } from './reading.mjs';

describe('読める長さ', () => {
  it('短い字は最低 1.5 秒・長い字は 7 字/秒＋1 秒', () => {
    expect(needSec('一行')).toBe(1.5);
    expect(needSec('心に残った一文を、本ごとに残しておく。')).toBeCloseTo(19 / 7 + 1, 5);
  });
  it('遅れて出る字が、すぐ送られるなら知らせる', () => {
    const reel = { scenes: [
      { sec: 5, items: [{ type: 'box', text: '一行でいい', at: 0.4 }, { type: 'sub', text: '心に残った一文を、本ごとに残しておく。', at: 3.0 }] },
      { sec: 3, items: [{ type: 'end' }] },
    ] };
    const w = readingWarnings(reel);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatch(/^場面 1「心に残った一文を/);
  });
});
