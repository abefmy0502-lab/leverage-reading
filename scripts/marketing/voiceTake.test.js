import { describe, it, expect } from 'vitest';
import { takeInput, speechWeight, parseSilences, splitTake } from './voiceTake.js';

describe('1 本を 1 回で読んだ声の切り分け', () => {
  it('文の終わりに句点を付け、文の間を空ける', () => {
    expect(takeInput(['読んだ本、閉じたら終わってない？', '一行だけ残す', 'メモから、'])).toBe('読んだ本、閉じたら終わってない？\n\n一行だけ残す。\n\nメモから。');
  });
  it('漢字は仮名より重く数える・記号は数えない', () => {
    expect(speechWeight('本')).toBeGreaterThan(speechWeight('ほ'));
    expect(speechWeight('ほん、。')).toBe(2);
  });
  it('silencedetect の表示を読む（終わりの無い最後の無音は最後まで）', () => {
    const err = '[silencedetect] silence_start: 0\n[silencedetect] silence_end: 0.21 | silence_duration: 0.21\n[silencedetect] silence_start: 2.5\n[silencedetect] silence_end: 3.1 | silence_duration: 0.6\n[silencedetect] silence_start: 5.8';
    expect(parseSilences(err, 6)).toEqual([
      { start: 0, end: 0.21, dur: 0.21 },
      { start: 2.5, end: 3.1, dur: 3.1 - 2.5 },
      { start: 5.8, end: 6, dur: 6 - 5.8 },
    ]);
  });
  it('文の長さの見込みに近い、長い無音で切る（文の中の短い間では切らない）', () => {
    // 3 文: 0.2〜2.4（中に 1.2 の短い間）・3.0〜5.0・5.6〜6.8
    const silences = [
      { start: 0, end: 0.2, dur: 0.2 },
      { start: 1.15, end: 1.3, dur: 0.15 },
      { start: 2.4, end: 3.0, dur: 0.6 },
      { start: 4.0, end: 4.13, dur: 0.13 },
      { start: 5.0, end: 5.6, dur: 0.6 },
      { start: 6.8, end: 7.2, dur: 0.4 },
    ];
    const segs = splitTake({ silences, total: 7.2, weights: [22, 20, 12] });
    expect(segs).toEqual([
      { start: 0.14, end: 2.62 },
      { start: 2.94, end: 5.22 },
      { start: 5.54, end: 7.02 },
    ]);
  });
  it('切れ目が足りない・長さが見込みと大きく違うときは切らない（読み直す）', () => {
    expect(splitTake({ silences: [{ start: 0, end: 0.2, dur: 0.2 }], total: 5, weights: [10, 10] })).toBeNull();
    // 2 文目がほとんど無い（読み飛ばし）
    const silences = [{ start: 4.6, end: 4.9, dur: 0.3 }];
    expect(splitTake({ silences, total: 5, weights: [10, 10] })).toBeNull();
  });
  it('1 文だけなら前後の無音を詰めるだけ', () => {
    expect(splitTake({ silences: [{ start: 0, end: 0.3, dur: 0.3 }, { start: 2, end: 2.5, dur: 0.5 }], total: 2.5, weights: [10] })).toEqual([{ start: 0.24, end: 2.22 }]);
  });
});
