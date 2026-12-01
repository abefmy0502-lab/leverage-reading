// 📚 近くの図書館にあるか（2026-12-01 オーナー「本を買うためにお金を使うのはやめよう」→ 合法な道として「図書館で借りる」）。
//   カーリル（calil.jp）の図書館 API を、サーバーで中継する（鍵 CALIL_APP_KEY は端末に出さない・新しい関数を増やさないため api/cover.js から呼ぶ）。
//   送るのは都道府県・図書館の ID・ISBN だけ（利用者の情報は送らない）。鍵が無ければ configured: false（画面は出さない）。
//   - /api/cover?library=status                         → { configured }
//   - /api/cover?libraries=東京都                         → { configured, systems: [{ systemid, name, city, libs }] }（公共の図書館だけ）
//   - /api/cover?library=check&isbn=…&systems=A,B[&session=…] → { configured, done, session, systems: [{ systemid, status, reserveUrl, libs: [{ name, state }] }] }
//     カーリルは調べ終わるまで continue=1 を返すので、端末が 2 秒あけて session つきで聞き直す（lib/library.js）。
//   仕様: https://calil.jp/doc/api_ref.html（利用規約 https://calil.jp/doc/api_license.html・画面に「カーリル」のクレジットとリンク）。

export const CALIL_BASE = 'https://api.calil.jp';
export const MAX_SYSTEMS = 3;

export const PREFS = ['北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県',
  '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県',
  '鳥取県', '島根県', '岡山県', '広島県', '山口県', '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県'];

export const calilKey = () => String(process.env.CALIL_APP_KEY || '').trim();

export function cleanPref(raw) {
  const p = String(raw || '').normalize('NFKC').trim();
  return PREFS.includes(p) ? p : '';
}
export function cleanSystems(raw) {
  const list = String(raw || '').split(',').map((s) => s.trim()).filter((s) => /^[A-Za-z0-9_.-]{1,64}$/.test(s));
  return [...new Set(list)].slice(0, MAX_SYSTEMS);
}
export function cleanLibIsbn(raw) {
  const d = String(raw || '').replace(/[-\s]/g, '').toUpperCase();
  return /^(97[89]\d{10}|\d{9}[\dX])$/.test(d) ? d : '';
}
export const cleanSession = (raw) => (/^[A-Za-z0-9_-]{1,128}$/.test(String(raw || '')) ? String(raw) : '');

/** カーリルの答え（JSON か、callback(…) / (…) で包んだ JSONP）→ 値。読めなければ null。 */
export function parseCalil(text) {
  let s = String(text || '').trim();
  const m = s.match(/^[\w$.]*\(([\s\S]*)\);?\s*$/);
  if (m) s = m[1];
  try { return JSON.parse(s); } catch { return null; }
}

// 公共の図書館だけ（大学・専門の図書館は入れない＝だれでも借りられる所）
const PUBLIC_CATEGORY = new Set(['SMALL', 'MEDIUM', 'LARGE', 'BM']);

/** /library の答え（館の並び）→ 図書館の仕組み（systemid）ごとにまとめる。都道府県立が先頭・あとはカーリルの並び（市区町村のコードの順）。
 *  漢字の文字の順に並べ替えると読みの順にならない（「世田谷区」が「足立区」より前）ので並べ替えない。 */
export function groupSystems(libs, pref = '') {
  const map = new Map();
  for (const l of Array.isArray(libs) ? libs : []) {
    if (!l || !l.systemid || (l.category && !PUBLIC_CATEGORY.has(l.category))) continue;
    const id = String(l.systemid);
    const cur = map.get(id) || { systemid: id, name: String(l.systemname || l.city || id), city: String(l.city || ''), libs: 0 };
    cur.libs += 1;
    map.set(id, cur);
  }
  const prefWide = (s) => (pref && (s.name.startsWith(pref.replace(/[都道府県]$/, '')) && /[都道府県]立/.test(s.name)) ? 0 : 1);
  return [...map.values()].map((x, i) => [x, i]).sort((a, b) => prefWide(a[0]) - prefWide(b[0]) || a[1] - b[1]).map(([x]) => x);
}

/** /check の答え → { done, session, systems: [...] }（頼んだ図書館の順） */
export function shapeCheck(raw, isbn, systems) {
  const books = raw?.books?.[isbn] || (raw?.books ? Object.values(raw.books)[0] : null) || {};
  const out = systems.map((systemid) => {
    const b = Object.hasOwn(books, systemid) ? books[systemid] : null; // __proto__ などを引かない
    if (!b) return { systemid, status: 'running', reserveUrl: '', libs: [] };
    const st = String(b.status || '');
    const status = st === 'OK' || st === 'Cache' ? 'ok' : st === 'Running' ? 'running' : 'error';
    const libs = Object.entries(b.libkey || {}).map(([name, state]) => ({ name: String(name), state: String(state) }));
    const reserveUrl = /^https?:\/\//.test(String(b.reserveurl || '')) ? String(b.reserveurl) : '';
    return { systemid, status, reserveUrl, libs };
  });
  const done = Number(raw?.continue) !== 1 || out.every((s) => s.status !== 'running');
  return { done, session: String(raw?.session || ''), systems: out };
}

export function libraryListUrl(pref, key = calilKey()) {
  const q = new URLSearchParams({ appkey: key, pref, format: 'json', callback: '', limit: '2000' });
  return `${CALIL_BASE}/library?${q}`;
}
export function checkUrl({ isbn, systems, session }, key = calilKey()) {
  const q = session
    ? new URLSearchParams({ appkey: key, session, format: 'json', callback: 'no' })
    : new URLSearchParams({ appkey: key, isbn, systemid: systems.join(','), format: 'json', callback: 'no' });
  return `${CALIL_BASE}/check?${q}`;
}

async function getCalil(url, fetchImpl = fetch) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetchImpl(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (!r.ok) return null;
    return parseCalil(await r.text());
  } catch { return null; } finally { clearTimeout(t); }
}

const listCache = new Map(); // 都道府県 → { at, systems }（1 日）
const LIST_TTL = 24 * 60 * 60 * 1000;

/** /api/cover の library・libraries を受ける。扱ったら true。 */
export async function handleLibraryRequest(req, res, { fetchImpl = fetch } = {}) {
  const q = req.query || {};
  if (q.library === undefined && q.libraries === undefined) return false;
  const key = calilKey();
  if (!key) {
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600');
    res.status(200).json({ configured: false });
    return true;
  }
  if (q.library === 'status') {
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=3600');
    res.status(200).json({ configured: true });
    return true;
  }
  if (q.libraries !== undefined) {
    const pref = cleanPref(q.libraries);
    if (!pref) { res.status(400).json({ error: 'pref required' }); return true; }
    const hit = listCache.get(pref);
    if (hit && Date.now() - hit.at < LIST_TTL) {
      res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
      res.status(200).json({ configured: true, systems: hit.systems });
      return true;
    }
    const raw = await getCalil(libraryListUrl(pref, key), fetchImpl);
    if (!Array.isArray(raw)) { res.setHeader('Cache-Control', 'no-store'); res.status(502).json({ error: 'unavailable', systems: [] }); return true; }
    const systems = groupSystems(raw, pref);
    listCache.set(pref, { at: Date.now(), systems });
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
    res.status(200).json({ configured: true, systems });
    return true;
  }
  if (q.library === 'check') {
    const isbn = cleanLibIsbn(q.isbn);
    const systems = cleanSystems(q.systems);
    const session = cleanSession(q.session);
    if (!isbn || !systems.length) { res.status(400).json({ error: 'isbn and systems required' }); return true; }
    const raw = await getCalil(checkUrl({ isbn, systems, session }, key), fetchImpl);
    if (!raw || typeof raw !== 'object') { res.setHeader('Cache-Control', 'no-store'); res.status(502).json({ error: 'unavailable' }); return true; }
    const shaped = shapeCheck(raw, isbn, systems);
    // 調べ終わった答えは 10 分だけ CDN に（同じ本・同じ図書館を何人が開いても、カーリルへは 1 回）
    res.setHeader('Cache-Control', shaped.done && !session ? 'public, max-age=60, s-maxage=600' : 'no-store');
    res.status(200).json({ configured: true, ...shaped });
    return true;
  }
  res.status(400).json({ error: 'unknown library request' });
  return true;
}
