// ⚡ 保存されたログインで先に描いている間、本人の印の無いデータの通信を止める（lib/supabase.js・2026-11-29）。
import { describe, it, expect, vi, afterEach } from 'vitest';
import { isAnonDataRequest, guardedFetch, setHoldAnonDataRequests } from './supabase';

const URL_REST = 'https://x.supabase.co/rest/v1/books?select=*';
const withAuth = (v) => ({ headers: { Authorization: v } });

describe('isAnonDataRequest', () => {
  it('データ（rest・storage・functions）を公開の鍵だけ・印なしで送るときだけ true', () => {
    expect(isAnonDataRequest(URL_REST, withAuth('Bearer anon'), 'anon')).toBe(true);
    expect(isAnonDataRequest(URL_REST, {}, 'anon')).toBe(true);
    expect(isAnonDataRequest('https://x.supabase.co/storage/v1/object/a', withAuth('Bearer anon'), 'anon')).toBe(true);
    expect(isAnonDataRequest(URL_REST, withAuth('Bearer user-jwt'), 'anon')).toBe(false);
    expect(isAnonDataRequest('https://x.supabase.co/auth/v1/token?grant_type=refresh_token', withAuth('Bearer anon'), 'anon')).toBe(false);
    expect(isAnonDataRequest('https://orime.vercel.app/api/cover?search=a', {}, 'anon')).toBe(false);
  });
});

describe('guardedFetch', () => {
  afterEach(() => { setHoldAnonDataRequests(false); vi.unstubAllGlobals(); });

  it('止めている間は、印の無いデータの通信を送らずに失敗させる（ログインの通信と本人の通信は通す）', async () => {
    const fetchSpy = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal('fetch', fetchSpy);
    setHoldAnonDataRequests(true);
    await expect(guardedFetch(URL_REST, {})).rejects.toThrow(/Failed to fetch/);
    await guardedFetch(URL_REST, withAuth('Bearer user-jwt'));
    await guardedFetch('https://x.supabase.co/auth/v1/token', {});
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('止めていなければ、そのまま送る', async () => {
    const fetchSpy = vi.fn(async () => ({ ok: true }));
    vi.stubGlobal('fetch', fetchSpy);
    await guardedFetch(URL_REST, {});
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
