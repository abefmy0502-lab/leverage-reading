import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { cleanPref, cleanSystems, cleanLibIsbn, cleanSession, parseCalil, groupSystems, shapeCheck, checkUrl, libraryListUrl, handleLibraryRequest } from './_library.js';

const mockRes = () => {
  const r = { headers: {}, code: 0, body: null };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
};

describe('図書館（カーリル）の中継', () => {
  it('入力を確かめる（都道府県は 47 の名前だけ・図書館は 3 つまで・ISBN の形）', () => {
    expect(cleanPref('東京都')).toBe('東京都');
    expect(cleanPref('東京')).toBe('');
    expect(cleanSystems('Tokyo_Setagaya, Tokyo_Pref,bad id,Tokyo_Setagaya,A,B')).toEqual(['Tokyo_Setagaya', 'Tokyo_Pref', 'A']);
    expect(cleanLibIsbn('978-4-86276-085-2')).toBe('9784862760852');
    expect(cleanLibIsbn('12345')).toBe('');
    expect(cleanSession('abc-1_2')).toBe('abc-1_2');
    expect(cleanSession('a b')).toBe('');
  });
  it('JSON も JSONP も読む', () => {
    expect(parseCalil('{"a":1}')).toEqual({ a: 1 });
    expect(parseCalil('callback({"a":1});')).toEqual({ a: 1 });
    expect(parseCalil('({"a":1})')).toEqual({ a: 1 });
    expect(parseCalil('<html>')).toBeNull();
  });
  it('館を図書館の仕組みごとにまとめる（大学は入れない・都道府県立が先）', () => {
    const libs = [
      { systemid: 'Tokyo_Setagaya', systemname: '東京都世田谷区', city: '世田谷区', category: 'MEDIUM' },
      { systemid: 'Tokyo_Setagaya', systemname: '東京都世田谷区', city: '世田谷区', category: 'SMALL' },
      { systemid: 'Tokyo_Pref', systemname: '東京都立図書館', city: '港区', category: 'LARGE' },
      { systemid: 'Univ_X', systemname: '某大学', city: '新宿区', category: 'UNIV' },
      { systemid: 'Tokyo_Adachi', systemname: '東京都足立区', city: '足立区', category: 'MEDIUM' },
    ];
    expect(groupSystems(libs, '東京都')).toEqual([
      { systemid: 'Tokyo_Pref', name: '東京都立図書館', city: '港区', libs: 1 },
      { systemid: 'Tokyo_Setagaya', name: '東京都世田谷区', city: '世田谷区', libs: 2 },
      { systemid: 'Tokyo_Adachi', name: '東京都足立区', city: '足立区', libs: 1 },
    ]);
  });
  it('蔵書の答えを頼んだ図書館の順に整える（調べ終わったか・予約の URL）', () => {
    const raw = { session: 's1', continue: 0, books: { '9784862760852': {
      Tokyo_Setagaya: { status: 'OK', reserveurl: 'https://example.jp/r', libkey: { 中央: '貸出可', 経堂: '貸出中' } },
      Tokyo_Pref: { status: 'Error', reserveurl: 'javascript:alert(1)', libkey: {} },
    } } };
    expect(shapeCheck(raw, '9784862760852', ['Tokyo_Setagaya', 'Tokyo_Pref'])).toEqual({
      done: true, session: 's1',
      systems: [
        { systemid: 'Tokyo_Setagaya', status: 'ok', reserveUrl: 'https://example.jp/r', libs: [{ name: '中央', state: '貸出可' }, { name: '経堂', state: '貸出中' }] },
        { systemid: 'Tokyo_Pref', status: 'error', reserveUrl: '', libs: [] },
      ],
    });
    expect(shapeCheck({ session: 's', continue: 1, books: { x: { A: { status: 'Running' } } } }, 'x', ['A']).done).toBe(false);
  });
  it('カーリルの URL（https・2 回目からは session だけ）', () => {
    expect(libraryListUrl('東京都', 'K')).toMatch(/^https:\/\/api\.calil\.jp\/library\?appkey=K&pref=/);
    expect(checkUrl({ isbn: '9784862760852', systems: ['A', 'B'] }, 'K')).toBe('https://api.calil.jp/check?appkey=K&isbn=9784862760852&systemid=A%2CB&format=json&callback=no');
    expect(checkUrl({ session: 's1' }, 'K')).toBe('https://api.calil.jp/check?appkey=K&session=s1&format=json&callback=no');
  });

  describe('受け口', () => {
    let saved;
    beforeEach(() => { saved = process.env.CALIL_APP_KEY; });
    afterEach(() => { if (saved === undefined) delete process.env.CALIL_APP_KEY; else process.env.CALIL_APP_KEY = saved; });

    it('関係のない問いは扱わない', async () => {
      expect(await handleLibraryRequest({ query: { title: 'x' } }, mockRes())).toBe(false);
    });
    it('鍵が無ければ configured: false', async () => {
      delete process.env.CALIL_APP_KEY;
      const res = mockRes();
      expect(await handleLibraryRequest({ query: { library: 'status' } }, res)).toBe(true);
      expect(res.body).toEqual({ configured: false });
    });
    it('蔵書を調べる（鍵は答えに出さない）', async () => {
      process.env.CALIL_APP_KEY = 'SECRET';
      let asked = '';
      const fetchImpl = async (url) => { asked = url; return { ok: true, text: async () => JSON.stringify({ session: 's', continue: 0, books: { '9784862760852': { A: { status: 'Cache', libkey: { 本館: '蔵書あり' } } } } }) }; };
      const res = mockRes();
      await handleLibraryRequest({ query: { library: 'check', isbn: '9784862760852', systems: 'A' } }, res, { fetchImpl });
      expect(asked).toContain('appkey=SECRET');
      expect(res.code).toBe(200);
      expect(JSON.stringify(res.body)).not.toContain('SECRET');
      expect(res.body.systems[0].libs).toEqual([{ name: '本館', state: '蔵書あり' }]);
      expect(res.headers['Cache-Control']).toMatch(/s-maxage=600/);
    });
    it('カーリルが答えなければ 502', async () => {
      process.env.CALIL_APP_KEY = 'K';
      const res = mockRes();
      await handleLibraryRequest({ query: { libraries: '東京都' } }, res, { fetchImpl: async () => ({ ok: false }) });
      expect(res.code).toBe(502);
    });
  });
});
