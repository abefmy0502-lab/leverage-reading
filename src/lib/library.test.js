import { describe, it, expect } from 'vitest';
import { summarizeSystem, shortLibraryName, checkLibraries, readLibraries } from './library';

describe('近くの図書館（カーリル）', () => {
  it('図書館の答えを 1 行に', () => {
    expect(summarizeSystem({ status: 'ok', libs: [{ name: '中央', state: '貸出可' }, { name: '経堂', state: '蔵書あり' }, { name: '梅丘', state: '貸出中' }] }))
      .toEqual({ tone: 'ok', label: '借りられます（2 館）', libs: ['中央', '経堂'] });
    expect(summarizeSystem({ status: 'ok', libs: [{ name: '中央', state: '館内のみ' }, { name: '経堂', state: '貸出中' }] }).tone).toBe('inside');
    expect(summarizeSystem({ status: 'ok', libs: [{ name: '中央', state: '予約中' }] }).label).toBe('いまは貸出中です');
    expect(summarizeSystem({ status: 'ok', libs: [] }).label).toBe('この図書館にはありません');
    expect(summarizeSystem({ status: 'ok', libs: [{ name: '中央', state: '蔵書なし' }] }).tone).toBe('none');
    expect(summarizeSystem({ status: 'running' }).tone).toBe('running');
    expect(summarizeSystem({ status: 'error' }).label).toBe('図書館の返事が届きませんでした');
  });
  it('図書館の名前を短く', () => {
    expect(shortLibraryName('東京都世田谷区')).toBe('世田谷区の図書館');
    expect(shortLibraryName('神奈川県横浜市')).toBe('横浜市の図書館');
    expect(shortLibraryName('東京都立図書館')).toBe('東京都立図書館');
    expect(shortLibraryName('北海道札幌市')).toBe('札幌市の図書館');
  });
  it('調べ終わるまで session で聞き直す（途中の答えも渡す）', async () => {
    const asked = [];
    const answers = [
      { done: false, session: 's1', systems: [{ systemid: 'A', status: 'running', libs: [] }] },
      { done: true, session: 's1', systems: [{ systemid: 'A', status: 'ok', libs: [{ name: '本館', state: '貸出可' }] }] },
    ];
    const fetchImpl = async (url) => { asked.push(url); return { ok: true, json: async () => answers[asked.length - 1] }; };
    const updates = [];
    const out = await checkLibraries({ isbn: '9784862760852', systems: [{ systemid: 'A' }] }, { fetchImpl, pollMs: 1, onUpdate: (s) => updates.push(s[0].status) });
    expect(asked[0]).toContain('library=check');
    expect(asked[0]).not.toContain('session=');
    expect(asked[1]).toContain('session=s1');
    expect(updates).toEqual(['running', 'ok']);
    expect(out[0].status).toBe('ok');
  });
  it('聞き直しは決まった回数まで', async () => {
    let n = 0;
    const fetchImpl = async () => { n += 1; return { ok: true, json: async () => ({ done: false, session: 's', systems: [{ systemid: 'A', status: 'running' }] }) }; };
    const out = await checkLibraries({ isbn: 'x', systems: ['A'] }, { fetchImpl, pollMs: 1, max: 3 });
    expect(n).toBe(3);
    expect(out[0].status).toBe('running');
  });
  it('アカウントの選んだ図書館を先に使う（形の崩れたものは捨てる・3 つまで）', () => {
    const user = { id: 'u', user_metadata: { app_libraries: [{ systemid: 'A', name: 'a' }, { systemid: 'bad id' }, { systemid: 'B' }, { systemid: 'C' }, { systemid: 'D' }] } };
    expect(readLibraries(user).map((x) => x.systemid)).toEqual(['A', 'B', 'C']);
  });
});
