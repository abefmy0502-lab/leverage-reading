// ⚡ 端末に保存されたログインから先に描く（storedAuthUser・2026-11-29）。
import { describe, it, expect, vi } from 'vitest';

vi.mock('../lib/supabase', () => ({ supabase: null, isSupabaseConfigured: true, setHoldAnonDataRequests: vi.fn() }));
vi.mock('../lib/push', () => ({ unsubscribeFromPush: vi.fn() }));
vi.mock('../lib/iap', () => ({ isNative: false }));
vi.mock('../lib/nativePush', () => ({ unsubscribeNativePush: vi.fn() }));
vi.mock('../lib/firstDay', () => ({ clearFirstDayDeviceData: vi.fn() }));

import { storedAuthUser } from './useAuth';

const KEY = 'sb-test-auth-token';
const client = { auth: { storageKey: KEY } };
const envWith = (value, { search = '', hash = '' } = {}) => ({
  location: { search, hash },
  localStorage: { getItem: (k) => (k === KEY ? value : null) },
});
const saved = (over = {}) => JSON.stringify({
  access_token: 'a', refresh_token: 'r', expires_at: 1, user: { id: 'u1', email: 'x@example.com' }, ...over,
});

describe('storedAuthUser', () => {
  it('保存されたログインの利用者を返す（印が切れていても＝取り直しは裏で）', () => {
    expect(storedAuthUser(envWith(saved()), client)).toEqual({ id: 'u1', email: 'x@example.com' });
  });

  it('保存が無い・壊れている・取り直しの印が無い・利用者が無いときは null（今までどおり確かめるまで待つ）', () => {
    expect(storedAuthUser(envWith(null), client)).toBeNull();
    expect(storedAuthUser(envWith('{not json'), client)).toBeNull();
    expect(storedAuthUser(envWith(saved({ refresh_token: '' })), client)).toBeNull();
    expect(storedAuthUser(envWith(saved({ user: null })), client)).toBeNull();
    expect(storedAuthUser(envWith(saved({ user: { __isUserNotAvailableProxy: true, id: 'u1' } })), client)).toBeNull();
  });

  it('URL にログインの印があるとき（メールのリンク・Apple から戻った）は使わない', () => {
    expect(storedAuthUser(envWith(saved(), { hash: '#access_token=abc&type=recovery' }), client)).toBeNull();
    expect(storedAuthUser(envWith(saved(), { search: '?code=xyz' }), client)).toBeNull();
    expect(storedAuthUser(envWith(saved(), { search: '?error_description=bad' }), client)).toBeNull();
    expect(storedAuthUser(envWith(saved(), { search: '?tab=review&sub=action' }), client)).toEqual({ id: 'u1', email: 'x@example.com' });
  });

  it('クライアントや保存の場所が無ければ null', () => {
    expect(storedAuthUser(envWith(saved()), null)).toBeNull();
    expect(storedAuthUser(envWith(saved()), { auth: {} })).toBeNull();
    expect(storedAuthUser({ location: {} }, client)).toBeNull();
    expect(storedAuthUser(null, client)).toBeNull();
  });
});
