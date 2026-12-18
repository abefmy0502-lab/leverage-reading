// 📱 iPhone のアプリの新しい版の知らせ（2026-12-17 オーナー「アップデートしたらボタンを出して、押したらアプリのアップデートの画面へ」）。
//   App Store で配信中の版（サーバーの /api/cover?appversion=1 ＝ Apple の公開の検索・1 時間覚える）と、いま入っている版
//   （@capacitor/app の getInfo）を比べ、App Store のほうが新しければ UpdateBanner に「アップデート」を出す。
//   押すと App Store のこのアプリのページ（itms-apps: で App Store のアプリを直接開く）。「あとで」はその版だけ出さない。
//   Web は今までどおり（service worker の新しい版の知らせ）。AI なし・利用者の情報は送らない。
import { isNative } from './iap';
import { isDemo } from './supabase';
import { apiUrl } from './apiUrl';

const DISMISS_KEY = 'orime.storeUpdate.dismissed';
// 前に確かめてから 6 時間は確かめ直さない（アプリに戻るたびに聞かない）。
export const STORE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

// "1.0.10" と "1.0.9" を数として比べる（a が新しければ正）。形が違えば 0。
export function compareVersions(a, b) {
  const pa = String(a || '').trim().split('.');
  const pb = String(b || '').trim().split('.');
  if (!pa[0] || !pb[0] || [...pa, ...pb].some((x) => !/^\d+$/.test(x))) return 0;
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (Number(pa[i]) || 0) - (Number(pb[i]) || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

// 出すかどうか（App Store が新しい・その版を「あとで」にしていない）。
export function shouldShowStoreUpdate({ installed, store, dismissed = '' } = {}) {
  if (!store?.version || !installed) return false;
  if (compareVersions(store.version, installed) <= 0) return false;
  return dismissed !== store.version;
}

function readDismissed() { try { return localStorage.getItem(DISMISS_KEY) || ''; } catch { return ''; } }
export function dismissStoreUpdate(version) { try { if (version) localStorage.setItem(DISMISS_KEY, version); } catch { /* ignore */ } }

// 🧪 お試しモード: &storeupdate=1.0.9 で、入っている版 1.0.2・App Store の版 1.0.9 として出す（撮影・確認用）。
function demoStoreUpdate() {
  if (!(import.meta.env.DEV && isDemo) || typeof window === 'undefined') return null;
  try {
    const v = new URLSearchParams(window.location.search).get('storeupdate');
    return v ? { installed: '1.0.2', store: { version: v, trackId: 1, url: 'https://apps.apple.com/jp/app/id1' } } : null;
  } catch { return null; }
}
export const storeUpdateDemoOn = () => !!demoStoreUpdate();

async function installedVersion() {
  try {
    const { App } = await import('@capacitor/app');
    const info = await App.getInfo();
    return typeof info?.version === 'string' ? info.version : null;
  } catch { return null; }
}

async function storeVersion() {
  try {
    const r = await fetch(apiUrl('/api/cover?appversion=1'));
    if (r.status !== 200) return null;
    const d = await r.json();
    return d && typeof d.version === 'string' ? d : null;
  } catch { return null; }
}

// 新しい版があれば { version, url, trackId }、無ければ null。iPhone のアプリ（とお試しモード）だけ。
let lastCheckAt = 0;
export async function checkStoreUpdate({ now = Date.now(), force = false } = {}) {
  const demo = demoStoreUpdate();
  if (demo) return shouldShowStoreUpdate({ ...demo, dismissed: readDismissed() }) ? demo.store : null;
  if (!isNative) return null;
  if (!force && lastCheckAt && now - lastCheckAt < STORE_CHECK_INTERVAL_MS) return null;
  const [installed, store] = await Promise.all([installedVersion(), storeVersion()]);
  // 読めたときだけ覚える（起動のときにつながっていなくても、戻ってきたときにもう一度確かめる・2026-12-18 点検）。
  if (store) lastCheckAt = now;
  return shouldShowStoreUpdate({ installed, store, dismissed: readDismissed() }) ? store : null;
}

// App Store のこのアプリのページを開く（App Store のアプリで直接・開けなければ Safari で）。
export async function openStoreForUpdate(store) {
  const id = Number(store?.trackId) || null;
  if (isNative && id) {
    try {
      const { AppLauncher } = await import('@capacitor/app-launcher');
      const r = await AppLauncher.openUrl({ url: `itms-apps://apps.apple.com/app/id${id}` });
      // 開けなかった（completed: false）ときは、下の App Store のページ（Safari）へ。設定の「プランを管理」と同じ開き方。
      if (r?.completed !== false) return true;
    } catch { /* 下へ */ }
  }
  // 開く先は App Store のページだけ（サーバーで確かめた URL でも、念のためここでも確かめる・2026-12-18 点検）。
  const safeUrl = typeof store?.url === 'string' && /^https:\/\/apps\.apple\.com\//.test(store.url) ? store.url : (id ? `https://apps.apple.com/jp/app/id${id}` : null);
  if (!safeUrl) return false;
  try { window.open(safeUrl, '_blank', 'noopener'); return true; } catch { return false; }
}
