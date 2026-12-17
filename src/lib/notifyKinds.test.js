import { describe, it, expect } from 'vitest';
import { kindsOf, frequencyFor, FREQ_BOTH, FREQ_RECALL, FREQ_DEADLINE, FREQ_OFF } from './notifyKinds';

describe('通知の種類（frequency に覚える）', () => {
  it('前からの値 weekly・twice_weekly・空は両方', () => {
    expect(kindsOf('weekly')).toEqual({ recall: true, deadline: true });
    expect(kindsOf('twice_weekly')).toEqual({ recall: true, deadline: true });
    expect(kindsOf(undefined)).toEqual({ recall: true, deadline: true });
  });
  it('片方だけ・どちらも送らない', () => {
    expect(kindsOf(FREQ_RECALL)).toEqual({ recall: true, deadline: false });
    expect(kindsOf(FREQ_DEADLINE)).toEqual({ recall: false, deadline: true });
    expect(kindsOf(FREQ_OFF)).toEqual({ recall: false, deadline: false });
  });
  it('選んだ種類から値を作り、読み戻すと同じ', () => {
    for (const k of [{ recall: true, deadline: true }, { recall: true, deadline: false }, { recall: false, deadline: true }, { recall: false, deadline: false }]) {
      expect(kindsOf(frequencyFor(k))).toEqual(k);
    }
    expect(frequencyFor({ recall: true, deadline: true })).toBe(FREQ_BOTH);
  });
});
