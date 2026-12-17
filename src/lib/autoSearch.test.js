import { describe, it, expect } from 'vitest';
import { shouldAutoSearch } from './autoSearch';

describe('shouldAutoSearch', () => {
  it('2 文字から探す・空や 1 文字は探さない', () => {
    expect(shouldAutoSearch('')).toBe(false);
    expect(shouldAutoSearch('  ')).toBe(false);
    expect(shouldAutoSearch('嫌')).toBe(false);
    expect(shouldAutoSearch('嫌わ')).toBe(true);
    expect(shouldAutoSearch('考え方 稲盛')).toBe(true);
  });
  it('数字だけは ISBN の桁がそろってから', () => {
    expect(shouldAutoSearch('978486')).toBe(false);
    expect(shouldAutoSearch('9784862760852')).toBe(true);
    expect(shouldAutoSearch('978-4-86276-085-2')).toBe(true);
    expect(shouldAutoSearch('486276085X')).toBe(true);
  });
  it('いまの結果と同じ言葉なら探し直さない（全角・空白の違いも同じとみなす）', () => {
    expect(shouldAutoSearch('考え方', '考え方')).toBe(false);
    expect(shouldAutoSearch('考え方 ', ' 考え方')).toBe(false);
    expect(shouldAutoSearch('ＡＩ時代', 'AI時代')).toBe(false);
    expect(shouldAutoSearch('考え方 稲盛', '考え方')).toBe(true);
  });
});
