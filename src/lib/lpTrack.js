// 📊 LP（紹介ページ）の閲覧状況の記録と、ヒーローの A/B（3D ↔ 写真）の振り分け。
//
// - 送り先は自前の api/lp-event.js（→ lp_events テーブル）。Cookie は使わない。
//   閲覧タブごとの無作為な識別子（sessionStorage）で束ねるだけで、入力文や個人を特定する値は送らない。
// - ブラウザの Do Not Track がオン、または開発中（npm run demo 等）は送らない（開発中は console に出す）。
// - App Store のキャンペーンリンク: VITE_APP_STORE_PT（App Store Connect の provider token）があれば、
//   押した場所と表示方式を ct に入れる → App Store Connect の「App 分析 → キャンペーン」で
//   どのボタンからのダウンロードかを数えられる。
// - 公開のお知らせの登録（submitWaitlist）は記録ではなく本人の送信なので、Do Not Track でも送る。
// 集計のしかたは docs/lp-measurement.md。

import { APP_STORE_URL, APP_STORE_PT } from './appStore';
import { campaignToken, withCampaign } from './storeCampaign';

const DEV = import.meta.env.DEV;

const safe = (fn, fallback = null) => {
  try { return fn(); } catch { return fallback; }
};

const randomId = () => safe(() => crypto.randomUUID(), null)
  || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

let sessionId = null;
function session() {
  if (sessionId) return sessionId;
  sessionId = safe(() => sessionStorage.getItem('orime-lp-sid')) || randomId();
  safe(() => sessionStorage.setItem('orime-lp-sid', sessionId));
  return sessionId;
}

// 3D を出せる画面か（2026-10-05: 768px 以上・マウスの端末だけ。スマホの 3D は写真の上にカードが 1 枚重なるだけで、
// three.js（約 130KB）と GPU の費用に見合わなかった・LP の CRO 点検 P2-5）。
export const WIDE_POINTER = '(min-width: 768px) and (pointer: fine)';
export const isWidePointer = () => safe(() => window.matchMedia(WIDE_POINTER).matches, false);

// ヒーローの表示方式（2026-10-11 から）: 'illust'（オーナーの本番のイラスト・LpIllust.jsx）↔ 'photo'（1 冊に相談した答えの
// 実際の画面）を、スマホも PC も半々に振り分けて端末に覚える（orime-lp-hero-v2）。本番の絵が届いたので既定で A/B する（同日）。
// VITE_LP_ILLUST=off で全員 'photo'（そのとき ?hero=illust は開発中・お試しだけ）。VITE_LP_HERO_AB=off で全員 'illust'。
// '3d'（three.js）は A/B から外し、?hero=3d のときだけ。記録の variant はこの値＝実際に見せた形（Landing.jsx が同じ値で描く）。
// api/lp-event.js の LP_VARIANTS と同じ値だけを使う。
// 2026-10-16 オーナー「AI で作った感じは排除」: イラストは既定でやめ、全員 写真（実際の画面）。VITE_LP_ILLUST=on のビルドだけ A/B に戻る。
export const ILLUST_ON = String(import.meta.env.VITE_LP_ILLUST || '').trim().toLowerCase() === 'on';
const AB_OFF = String(import.meta.env.VITE_LP_HERO_AB || '').trim().toLowerCase() === 'off';
const HERO_KEY = 'orime-lp-hero-v2';
let variant = null;
// 'talk'（2026-11-11）＝ヒーローを会話そのものにする形。?hero=talk のとき、または VITE_LP_HERO=talk で全員。
const HERO_ENV = String(import.meta.env.VITE_LP_HERO || '').trim().toLowerCase();
const TALK_DEFAULT = HERO_ENV === 'talk' || HERO_ENV === 'desk';
export function lpVariant() {
  if (variant) return variant;
  const q = safe(() => new URLSearchParams(window.location.search).get('hero'));
  // 'desk'（2026-12-04）＝会話の形のまま、ヒーローの絵を机の写真＋本物の画面にした形（?hero=desk か VITE_LP_HERO=desk）
  if (q === '3d' || q === 'photo' || q === 'talk' || q === 'desk') { variant = q; return variant; }
  if (TALK_DEFAULT) { variant = HERO_ENV; return variant; }
  if (q === 'illust' && (ILLUST_ON || DEV)) { variant = q; return variant; }
  if (!ILLUST_ON) { variant = 'photo'; return variant; }
  if (AB_OFF) { variant = 'illust'; return variant; }
  const saved = safe(() => localStorage.getItem(HERO_KEY));
  variant = saved === 'illust' || saved === 'photo' ? saved : (Math.random() < 0.5 ? 'illust' : 'photo');
  safe(() => localStorage.setItem(HERO_KEY, variant));
  return variant;
}

let context = null;
function ctx() {
  if (context) return context;
  const sp = safe(() => new URLSearchParams(window.location.search), new URLSearchParams());
  const refHost = safe(() => {
    if (!document.referrer) return null;
    const h = new URL(document.referrer).host;
    return h && h !== window.location.host ? h.slice(0, 100) : null;
  });
  const cut = (v) => (v ? v.slice(0, 64) : null);
  context = {
    device: safe(() => (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 768 ? 'mobile' : 'desktop'), null),
    ref_host: refHost,
    utm_source: cut(sp.get('utm_source')),
    utm_medium: cut(sp.get('utm_medium')),
    utm_campaign: cut(sp.get('utm_campaign')),
  };
  return context;
}

const blocked = () => safe(() => navigator.doNotTrack === '1' || window.doNotTrack === '1', false);

let viewSent = false;
// 記録に使う variant: 'desk' は会話の形（talk）と同じ並びで絵だけ違うので、DB の一覧（lp_events_variant_check）を変えずに
// 'talk' として送り、絵は props.hero に入れる（2026-12-04・SQL を流し直さなくても記録が落ちない）
const recordVariant = () => (lpVariant() === 'desk' ? 'talk' : lpVariant());
export function lpTrack(event, props = {}) {
  if (typeof window === 'undefined') return;
  if (event === 'lp_view') { if (viewSent) return; viewSent = true; } // 1 回の表示で 1 件だけ
  const payload = { event, props: lpVariant() === 'desk' ? { hero: 'desk', ...props } : props, session_id: session(), variant: recordVariant(), ...ctx() };
  if (DEV) {
    // eslint-disable-next-line no-console
    console.debug('[lp]', event, props);
    return;
  }
  if (blocked()) return;
  const body = JSON.stringify(payload);
  const sent = safe(() => navigator.sendBeacon?.('/api/lp-event', new Blob([body], { type: 'application/json' })), false);
  if (!sent) {
    safe(() => fetch('/api/lp-event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {}));
  }
}

// 押した場所ごとの App Store の URL（provider token があるときだけキャンペーン情報を付ける）。
// キャンペーン名は lp_<押した場所>_<ヒーローの表示>（lib/storeCampaign.js の決まり・docs/lp-measurement.md）。
export function storeUrlFor(loc) {
  if (!APP_STORE_PT) return APP_STORE_URL;
  return withCampaign(APP_STORE_URL, { pt: APP_STORE_PT, ct: campaignToken('lp', `${loc}_${lpVariant()}`) });
}

// ✉️ 公開のお知らせの登録（App Store の URL が無い間の入口・api/lp-waitlist.js）。
// 本人がボタンを押して送るものなので、Do Not Track でも送る（閲覧の記録ではない）。
// 返す形: { ok: true } / { ok: false, error: 'invalid_email' | 'rate_limited' | 'unavailable' | 'network' }
// 🧪 開発中（npm run demo 等・api が無い）は送らずにまねる: ?waitlist=fail（保存できない）/ slow（3 秒待つ）。
export async function submitWaitlist({ email, website = '' }) {
  const c = ctx();
  const body = {
    email: String(email || '').slice(0, 300),
    website: String(website || '').slice(0, 200),
    variant: recordVariant(),
    utm_source: c.utm_source,
    utm_medium: c.utm_medium,
    utm_campaign: c.utm_campaign,
  };
  if (DEV) {
    const mode = safe(() => new URLSearchParams(window.location.search).get('waitlist'));
    await new Promise((r) => setTimeout(r, mode === 'slow' ? 3000 : 500));
    // eslint-disable-next-line no-console
    console.debug('[lp] waitlist', body);
    if (mode === 'fail') return { ok: false, error: 'unavailable' };
    return { ok: true };
  }
  try {
    const r = await fetch('/api/lp-waitlist', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j?.ok) return { ok: true };
    const error = ['invalid_email', 'rate_limited', 'unavailable'].includes(j?.error) ? j.error : (r.status === 429 ? 'rate_limited' : 'unavailable');
    return { ok: false, error };
  } catch {
    return { ok: false, error: 'network' };
  }
}

