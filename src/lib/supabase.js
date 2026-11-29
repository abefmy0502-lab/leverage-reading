import { createClient } from '@supabase/supabase-js';
import { createDemoClient } from '../demo/demoClient';

// 環境変数は前後の空白・改行・引用符を落として読む（2026-10-22 本番の VITE_SUPABASE_URL が
// 「Invalid supabaseUrl: Must be a valid HTTP or HTTPS URL」で起動が落ちた＝値の形の違いで全員が真っ暗になった）。
// 形が URL でなければ「設定が未完了」の画面に落とし、createClient で例外を投げさせない。
export function cleanEnv(v) {
  return String(v ?? '').trim().replace(/^['"]+|['"]+$/g, '').trim();
}
export function isHttpUrl(v) {
  try { const u = new URL(v); return u.protocol === 'https:' || u.protocol === 'http:'; } catch { return false; }
}
const supabaseUrlRaw = cleanEnv(import.meta.env.VITE_SUPABASE_URL);
// Supabase の Data API の画面の「API URL」をそのまま貼った（…/rest/v1/）ときも、プロジェクトの URL に戻す（2026-10-24）。
export function projectUrlOf(v) { return String(v || '').replace(/\/+$/, '').replace(/\/rest\/v1$/i, ''); }
const supabaseUrl = isHttpUrl(supabaseUrlRaw) ? projectUrlOf(supabaseUrlRaw) : '';
const supabaseAnonKey = cleanEnv(import.meta.env.VITE_SUPABASE_ANON_KEY);
// 値はあるのに形が違うとき（設定の画面で理由を出す）。
export const supabaseConfigProblem = supabaseUrlRaw && !supabaseUrl ? 'VITE_SUPABASE_URL が URL の形ではありません（https://〜.supabase.co・引用符や空白なし）。' : '';

// 🧪 お試しモード（`npm run demo`）: サンプルデータ入りの偽クライアントで動かす。
// import.meta.env.DEV は本番ビルドで false に置き換わるため、この分岐と
// src/demo/ は production バンドルに含まれない（tree-shake）。
export const isDemo = import.meta.env.DEV && import.meta.env.VITE_DEMO === 'true';
// お試しモードのシナリオ（?demo=new / auth / paywall / webgate）。本番では常に null。
export const demoScenario = isDemo && typeof window !== 'undefined'
  ? new URLSearchParams(window.location.search).get('demo')
  : null;

export const isSupabaseConfigured = isDemo || Boolean(supabaseUrl && supabaseAnonKey);

// ⚡ 端末に保存されたログインで先に描いている間（useAuth の storedAuthUser・2026-11-29）は、ログインの印の無い
//   データの通信（公開の鍵だけ＝本人として読めない）を送らずに失敗させる。ログインの取り直しに失敗したとき、
//   supabase-js は公開の鍵で送るので、そのまま通すと「本 0 冊」などの空の答えが本物に見えて、端末の控えを
//   空で上書きしてしまう。本人と確かめられたら、ふだんどおり（ログアウトと分かったときは止めたまま＝ログインして
//   いなければ読めるデータも無い・次にログインしたら戻る）。
let holdAnonData = false;
export function setHoldAnonDataRequests(on) { holdAnonData = Boolean(on); }
export function isAnonDataRequest(input, init, anonKey = supabaseAnonKey) {
  const url = typeof input === 'string' ? input : String(input?.url || input || '');
  if (!/\/(rest|storage|functions)\/v1\//.test(url)) return false;
  let auth = '';
  try {
    const headers = new Headers(init?.headers || (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined));
    auth = headers.get('Authorization') || '';
  } catch { auth = ''; }
  return !auth || auth === `Bearer ${anonKey}`;
}
export function guardedFetch(input, init) {
  if (holdAnonData && isAnonDataRequest(input, init)) {
    return Promise.reject(new TypeError('Failed to fetch (sign-in not confirmed yet)'));
  }
  return fetch(input, init);
}

export const supabase = isDemo
  ? createDemoClient()
  : isSupabaseConfigured
    ? createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
        global: { fetch: guardedFetch },
      })
    : null;
