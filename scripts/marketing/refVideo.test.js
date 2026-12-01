import { describe, it, expect } from 'vitest';
import { frameStep, parseCuts, shots, fmtTime, transcriptLines } from './refVideo.js';

describe('refVideo', () => {
  it('短い動画は 0.5 秒ごと・長い動画は 80 枚ほどに', () => {
    expect(frameStep(30)).toBe(0.5);
    expect(frameStep(90)).toBe(1.2);
    expect(frameStep(0)).toBe(0.5);
  });
  it('切り替えの時刻を拾い、近すぎるものはまとめる', () => {
    const err = 'n:0 pts:1 pts_time:1.2 x\nn:1 pts:2 pts_time:1.25 x\nn:2 pts_time:3.04 x';
    expect(parseCuts(err)).toEqual([1.2, 3.04]);
  });
  it('場面ごとの長さ', () => {
    expect(shots([1.5, 4], 6)).toEqual([
      { from: 0, to: 1.5, sec: 1.5 }, { from: 1.5, to: 4, sec: 2.5 }, { from: 4, to: 6, sec: 2 },
    ]);
  });
  it('時刻の形と書き起こしの行', () => {
    expect(fmtTime(3.5)).toBe('0:03.5');
    expect(fmtTime(65)).toBe('1:05.0');
    expect(transcriptLines([{ start: 0, end: 1.2, text: ' こんにちは ' }, { start: 2, end: 3, text: '' }])).toEqual(['0:00.0–0:01.2  こんにちは']);
  });
});
