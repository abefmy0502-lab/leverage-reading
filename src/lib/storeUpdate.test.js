import { describe, it, expect } from 'vitest';
import { compareVersions, shouldShowStoreUpdate } from './storeUpdate';

describe('compareVersions', () => {
  it('数として比べる（1.0.10 は 1.0.9 より新しい）', () => {
    expect(compareVersions('1.0.10', '1.0.9')).toBe(1);
    expect(compareVersions('1.0.2', '1.0.3')).toBe(-1);
    expect(compareVersions('1.1', '1.1.0')).toBe(0);
    expect(compareVersions('2.0', '1.9.9')).toBe(1);
  });
  it('形が違えば 0（知らせない）', () => {
    expect(compareVersions('beta', '1.0')).toBe(0);
    expect(compareVersions('', '1.0')).toBe(0);
  });
});

describe('shouldShowStoreUpdate', () => {
  const store = { version: '1.0.3', trackId: 1 };
  it('App Store のほうが新しいときだけ', () => {
    expect(shouldShowStoreUpdate({ installed: '1.0.2', store })).toBe(true);
    expect(shouldShowStoreUpdate({ installed: '1.0.3', store })).toBe(false);
    expect(shouldShowStoreUpdate({ installed: '1.0.4', store })).toBe(false);
  });
  it('「あとで」にした版は出さない（次の版はまた出す）', () => {
    expect(shouldShowStoreUpdate({ installed: '1.0.2', store, dismissed: '1.0.3' })).toBe(false);
    expect(shouldShowStoreUpdate({ installed: '1.0.2', store: { version: '1.0.4', trackId: 1 }, dismissed: '1.0.3' })).toBe(true);
  });
  it('どちらかが分からなければ出さない', () => {
    expect(shouldShowStoreUpdate({ installed: null, store })).toBe(false);
    expect(shouldShowStoreUpdate({ installed: '1.0.2', store: null })).toBe(false);
  });
});
