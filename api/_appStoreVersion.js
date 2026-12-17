// 📱 App Store で配信中の orime の版（2026-12-17 オーナー「アップデートしたらボタンを出して、押したらアプリのアップデートの画面へ」）。
//   Apple の公開の検索（iTunes Search API の lookup・鍵なし）から、日本の App Store の版・アプリの id を読む。
//   /api/cover?appversion=1 で返す（新しい関数を増やさない）。1 時間覚える（Apple に毎回聞かない・CDN も 1 時間）。
//   返すのは公開の情報だけ（版・id・App Store の URL）。読めなければ null。
export const APP_BUNDLE_ID = 'jp.orime.app';
const LOOKUP_URL = `https://itunes.apple.com/lookup?bundleId=${encodeURIComponent(APP_BUNDLE_ID)}&country=jp`;
const TTL_MS = 60 * 60 * 1000;

let cache = { at: 0, data: null };

// lookup の答えから、使う 3 つだけを取り出す（形が違えば null）。
export function parseLookup(json) {
  const r = json && Array.isArray(json.results) ? json.results[0] : null;
  if (!r) return null;
  const version = typeof r.version === 'string' && /^\d+(\.\d+){0,3}$/.test(r.version.trim()) ? r.version.trim() : null;
  const trackId = Number.isFinite(Number(r.trackId)) && Number(r.trackId) > 0 ? Number(r.trackId) : null;
  if (!version || !trackId) return null;
  const url = typeof r.trackViewUrl === 'string' && /^https:\/\/apps\.apple\.com\//.test(r.trackViewUrl) ? r.trackViewUrl.split('?')[0] : `https://apps.apple.com/jp/app/id${trackId}`;
  return { version, trackId, url };
}

export async function fetchAppStoreVersion({ fetchImpl = fetch, now = Date.now() } = {}) {
  if (cache.data && now - cache.at < TTL_MS) return cache.data;
  try {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = ctrl ? setTimeout(() => ctrl.abort(), 5000) : null;
    const res = await fetchImpl(LOOKUP_URL, ctrl ? { signal: ctrl.signal } : undefined);
    if (t) clearTimeout(t);
    if (!res || !res.ok) return null;
    const data = parseLookup(await res.json());
    if (data) cache = { at: now, data };
    return data;
  } catch {
    return null;
  }
}

// テスト用（覚えたものを消す）。
export function _resetAppStoreVersionCache() { cache = { at: 0, data: null }; }
