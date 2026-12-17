import { describe, it, expect, beforeEach } from 'vitest';
import { parseLookup, fetchAppStoreVersion, _resetAppStoreVersionCache } from './_appStoreVersion.js';

const ok = (json) => async () => ({ ok: true, json: async () => json });

describe('App Store の版（lookup）', () => {
  beforeEach(() => _resetAppStoreVersionCache());
  it('版・id・URL だけを取り出す（URL の追跡の印は外す）', () => {
    expect(parseLookup({ results: [{ version: '1.0.3', trackId: 6740000000, trackViewUrl: 'https://apps.apple.com/jp/app/orime/id6740000000?uo=4' }] }))
      .toEqual({ version: '1.0.3', trackId: 6740000000, url: 'https://apps.apple.com/jp/app/orime/id6740000000' });
  });
  it('まだ配信されていない・形が違うときは null', () => {
    expect(parseLookup({ resultCount: 0, results: [] })).toBeNull();
    expect(parseLookup({ results: [{ version: 'beta', trackId: 1 }] })).toBeNull();
    expect(parseLookup(null)).toBeNull();
  });
  it('App Store 以外の URL は使わない', () => {
    expect(parseLookup({ results: [{ version: '1.0.3', trackId: 5, trackViewUrl: 'https://evil.example/x' }] }).url).toBe('https://apps.apple.com/jp/app/id5');
  });
  it('1 時間は覚えて、Apple に聞き直さない・読めなければ null', async () => {
    let n = 0;
    const f = async () => { n += 1; return { ok: true, json: async () => ({ results: [{ version: '1.0.3', trackId: 7 }] }) }; };
    await fetchAppStoreVersion({ fetchImpl: f, now: 1000 });
    await fetchAppStoreVersion({ fetchImpl: f, now: 1000 + 30 * 60 * 1000 });
    expect(n).toBe(1);
    _resetAppStoreVersionCache();
    expect(await fetchAppStoreVersion({ fetchImpl: async () => ({ ok: false }) })).toBeNull();
    expect(await fetchAppStoreVersion({ fetchImpl: async () => { throw new Error('x'); } })).toBeNull();
    expect(await fetchAppStoreVersion({ fetchImpl: ok({ results: [{ version: '2.0', trackId: 9 }] }) })).toMatchObject({ version: '2.0' });
  });
});
