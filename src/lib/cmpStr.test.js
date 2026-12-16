import { describe, it, expect } from 'vitest';
import { cmpStr, cmpJa } from './cmpStr';

describe('cmpStr', () => {
  it('ISO の日付を localeCompare と同じ順に並べる', () => {
    const xs = ['2026-12-16T09:00:00.000Z', '', '2026-01-02T00:00:00Z', '2025-12-31T23:59:59Z', '2026-12-16T08:59:59.999Z', '2026-12', '2026-11'];
    expect([...xs].sort(cmpStr)).toEqual([...xs].sort((a, b) => a.localeCompare(b)));
  });
  it('空や null は先に', () => {
    expect(cmpStr(null, '2026')).toBe(-1);
    expect(cmpStr('a', 'a')).toBe(0);
    expect(cmpStr(undefined, '')).toBe(0);
  });
});

describe('cmpJa', () => {
  it("localeCompare(…, 'ja') と同じ順", () => {
    const xs = ['会社の課題図書', 'あとで読む', 'Kindle', '漢字', 'カタカナ', 'ひらがな', '', '2026年'];
    expect([...xs].sort(cmpJa)).toEqual([...xs].sort((a, b) => a.localeCompare(b, 'ja')));
  });
});
