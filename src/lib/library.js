// 📚 近くの図書館にあるか（2026-12-01 オーナー「本を買うためにお金を使うのはやめよう」→「図書館で借りる」）。
//   読みたいの本の詳細で、選んでおいた図書館（3 つまで）にその本があるか・借りられるかを出す。中身はカーリル（calil.jp）の
//   図書館 API を、サーバー（/api/cover?library=…・api/_library.js）が中継したもの。AI なし・トークンなし・無料プランも。
//   選んだ図書館は端末とアカウント（user_metadata.app_libraries）に覚える。送るのは図書館の ID と ISBN だけ。
import { apiUrl } from './apiUrl';
import { supabase, isSupabaseConfigured } from './supabase';

export const LIBRARIES_MAX = 3;
export const LIBRARIES_META_KEY = 'app_libraries';
export const LIBRARIES_CHANGED_EVENT = 'orime:libraries-changed';
export const CALIL_URL = 'https://calil.jp/';
export const POLL_MS = 2000; // カーリルは 2 秒以上あけて聞き直す決まり
export const POLL_MAX = 8;

// ── 選んだ図書館 ─────────────────────────────
const lsKey = (uid) => `orime.libraries.v1:${uid || 'anon'}`;
const cleanList = (list) => (Array.isArray(list) ? list : [])
  .filter((x) => x && typeof x.systemid === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(x.systemid))
  .map((x) => ({ systemid: x.systemid, name: String(x.name || x.systemid).slice(0, 60), pref: String(x.pref || '').slice(0, 8) }))
  .filter((x, i, a) => a.findIndex((y) => y.systemid === x.systemid) === i)
  .slice(0, LIBRARIES_MAX);

/** 選んだ図書館（アカウントにあればそれ・無ければ端末）。 */
export function readLibraries(user) {
  const meta = user?.user_metadata?.[LIBRARIES_META_KEY];
  if (Array.isArray(meta)) return cleanList(meta);
  try { return cleanList(JSON.parse(window.localStorage.getItem(lsKey(user?.id)) || '[]')); } catch { return []; }
}

/** 選んだ図書館を覚える（端末にすぐ・アカウントは裏で）。 */
export async function saveLibraries(user, list) {
  const next = cleanList(list);
  try { window.localStorage.setItem(lsKey(user?.id), JSON.stringify(next)); } catch { /* 残せなくても動く */ }
  if (user?.user_metadata) user.user_metadata[LIBRARIES_META_KEY] = next; // この起動中の読み直しにも効かせる
  try { window.dispatchEvent(new CustomEvent(LIBRARIES_CHANGED_EVENT)); } catch { /* ignore */ }
  if (user?.id && isSupabaseConfigured) {
    try { await supabase.auth.updateUser({ data: { [LIBRARIES_META_KEY]: next } }); } catch { /* 端末には残っている */ }
  }
  return next;
}

// ── サーバーに聞く ─────────────────────────────
let statusPromise = null;
/** 図書館の情報を使えるか（サーバーにカーリルの鍵があるか）。起動中に 1 回だけ聞く。 */
export function libraryConfigured(fetchImpl = fetch) {
  if (!statusPromise) {
    statusPromise = fetchImpl(apiUrl('/api/cover?library=status'))
      .then((r) => (r.ok ? r.json() : { configured: false }))
      .then((j) => !!j?.configured)
      .catch(() => { statusPromise = null; return false; });
  }
  return statusPromise;
}
export const _resetLibraryStatus = () => { statusPromise = null; };

/** 都道府県の図書館の一覧。失敗したら例外。 */
export async function fetchLibrarySystems(pref, { fetchImpl = fetch, signal } = {}) {
  const r = await fetchImpl(apiUrl(`/api/cover?libraries=${encodeURIComponent(pref)}`), signal ? { signal } : undefined);
  if (!r.ok) throw new Error(`libraries ${r.status}`);
  const j = await r.json();
  return Array.isArray(j?.systems) ? j.systems : [];
}

const wait = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener?.('abort', () => { clearTimeout(t); reject(new DOMException('aborted', 'AbortError')); }, { once: true });
});

/**
 * 蔵書を調べる。調べている間も onUpdate(systems) で途中の答えを渡す（図書館ごとに先に出せる）。
 * 返すのは最後の systems（調べきれなかった図書館は status: 'running' のまま→画面は「調べきれませんでした」）。
 */
export async function checkLibraries({ isbn, systems }, { fetchImpl = fetch, signal, onUpdate, pollMs = POLL_MS, max = POLL_MAX } = {}) {
  const ids = systems.map((s) => s.systemid || s).join(',');
  let session = '';
  let last = null;
  for (let i = 0; i < max; i += 1) {
    if (i > 0) await wait(pollMs, signal);
    const q = new URLSearchParams({ library: 'check', isbn, systems: ids });
    if (session) q.set('session', session);
    const r = await fetchImpl(apiUrl(`/api/cover?${q}`), signal ? { signal } : undefined);
    if (!r.ok) throw new Error(`library ${r.status}`);
    const j = await r.json();
    last = Array.isArray(j?.systems) ? j.systems : [];
    onUpdate?.(last);
    if (j?.done || !j?.session) break;
    session = j.session;
  }
  return last || [];
}

// ── 答えを言葉に ─────────────────────────────
const AVAILABLE = new Set(['貸出可', '蔵書あり']);
const INSIDE = new Set(['館内のみ']);
const WAITING = new Set(['貸出中', '予約中', '準備中']);
const CLOSED = new Set(['休館中']);

/**
 * 1 つの図書館の答え → { tone, label, libs }。
 *   tone: 'ok'（借りられる）・'inside'（館内で読める）・'wait'（いまは貸出中）・'closed'・'none'（無い）・'running'・'error'
 *   libs: 借りられる館の名前（ok のとき・3 つまで）
 */
export function summarizeSystem(sys) {
  if (!sys || sys.status === 'error') return { tone: 'error', label: '図書館の返事が届きませんでした', libs: [] };
  if (sys.status === 'running') return { tone: 'running', label: '調べています', libs: [] };
  const libs = sys.libs || [];
  const ok = libs.filter((l) => AVAILABLE.has(l.state)).map((l) => l.name);
  if (ok.length) return { tone: 'ok', label: `借りられます（${ok.length} 館）`, libs: ok.slice(0, 3) };
  if (libs.some((l) => INSIDE.has(l.state))) return { tone: 'inside', label: '館内で読めます', libs: [] };
  if (libs.some((l) => WAITING.has(l.state))) return { tone: 'wait', label: 'いまは貸出中です', libs: [] };
  if (libs.some((l) => CLOSED.has(l.state))) return { tone: 'closed', label: 'いまは休館中です', libs: [] };
  return { tone: 'none', label: 'この図書館にはありません', libs: [] };
}

/** 図書館の名前を短く（「東京都世田谷区」→「世田谷区の図書館」・名前に図書館があればそのまま＝どの行も図書館と分かる名前に） */
//   suffix: false で「世田谷区」だけ（図書館を選ぶシートの一覧＝並んでいるのが図書館だと分かる所）
export function shortLibraryName(name, pref = '', { suffix = true } = {}) {
  const n = String(name || '');
  if (/図書館|図書室|ライブラリ/.test(n)) return n;
  const p = pref || (n.match(/^(北海道|東京都|京都府|大阪府|.{2,3}県)/) || [])[0] || '';
  const rest = (p && n.startsWith(p) ? n.slice(p.length) : n) || n;
  return suffix ? `${rest}の図書館` : rest;
}
export const TIMEOUT_LABEL = '図書館の返事が遅く、確かめきれませんでした';
