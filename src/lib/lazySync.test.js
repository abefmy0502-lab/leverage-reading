import { describe, it, expect } from 'vitest';
import { preloadPart, isPartLoaded } from './lazySync';

describe('preloadPart', () => {
  it('同じ読み込み関数は 1 回だけ読み、覚える', async () => {
    let n = 0;
    const load = () => { n += 1; return Promise.resolve({ default: 'X' }); };
    expect(isPartLoaded(load)).toBe(false);
    const [a, b] = await Promise.all([preloadPart(load), preloadPart(load)]);
    expect(a).toBe(b);
    expect(n).toBe(1);
    expect(isPartLoaded(load)).toBe(true);
    await preloadPart(load);
    expect(n).toBe(1);
  });
  it('失敗したら次に読み直せる', async () => {
    let n = 0;
    const load = () => { n += 1; return n === 1 ? Promise.reject(new Error('x')) : Promise.resolve({ default: 'Y' }); };
    await expect(preloadPart(load)).rejects.toThrow('x');
    await expect(preloadPart(load)).resolves.toEqual({ default: 'Y' });
  });
});
