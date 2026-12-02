import { describe, it, expect } from 'vitest';
import { pyVersionOk } from './sfx.mjs';

describe('Earshot に使う Python の版', () => {
  it('3.10 以上だけ使う（Mac の最初の 3.9 では入らない）', () => {
    expect(pyVersionOk('Python 3.9.6')).toBe(false);
    expect(pyVersionOk('Python 3.10.0')).toBe(true);
    expect(pyVersionOk('Python 3.12.1')).toBe(true);
    expect(pyVersionOk('')).toBe(false);
  });
});
