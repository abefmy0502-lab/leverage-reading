// ⚡ 起動の画面から使う、AI まわりの小さな部品（2026-11-29・読み込み時間を短くする）。
//   ai.js（相談・AI 選書・読書計画の組み立て一式＝圧縮前で約 110KB と、その先の部品）を、アプリを開いた
//   ときに読まないように、起動の画面（App.jsx・useBooks・AppDataCache）が使う 3 つだけをここに置く。
//   ai.js は同じ名前でここから出し直すので、ほかの画面の import は変えなくてよい。
import { supabase, isSupabaseConfigured, isDemo } from './supabase';
import { apiUrl } from './apiUrl';

// Defense-in-depth: strip control characters and zero-widths from any string
// embedded into a prompt. Prompt-injection text relying on hidden chars or
// raw newlines that shouldn't be there is neutralised.
export function sanitizeForPrompt(text) {
  if (typeof text !== 'string') return '';
  return text
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, ' ')
    .replace(/[​-‏‪-‮⁦-⁩]/g, '')
    .trim();
}

export async function getAccessToken() {
  if (!isSupabaseConfigured) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token || null;
  } catch {
    return null;
  }
}

// 🔥 アプリが開かれた・前面に戻ったことを中継に知らせる（2026-10-21・api/_consultWarm.js）。
//   相談の指示文のキャッシュが温まっているあいだだけ、中継が運営の原価で延ばす（利用者のトークンは使わない・
//   メモも質問も送らない）。端末ごとに 10 分に 1 回まで・失敗しても何もしない。
const CONSULT_NUDGE_KEY = 'orime.consultWarm.at';
const CONSULT_NUDGE_GAP_MS = 10 * 60 * 1000;
export async function nudgeConsultCache(now = Date.now()) {
  if (isDemo || !isSupabaseConfigured) return;
  try {
    const last = Number(localStorage.getItem(CONSULT_NUDGE_KEY) || 0);
    if (now - last < CONSULT_NUDGE_GAP_MS) return;
    localStorage.setItem(CONSULT_NUDGE_KEY, String(now));
  } catch { /* 控えられなくても送る */ }
  const accessToken = await getAccessToken();
  if (!accessToken) return;
  try {
    await fetch(apiUrl('/api/claude'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ warm: 'consult' }),
      keepalive: true,
    });
  } catch { /* no-op */ }
}

// 📦 相談の材料のキャッシュ（ai.js の gatherKnowledge の控え）を捨てる。
//   メモ・本を書き換えた画面から呼ぶ。ai.js をまだ読んでいなければ控えも無いので何もしない。
//   ai.js は読み込まれたときに本物を登録する（registerKnowledgeInvalidator）。
let knowledgeInvalidator = null;
export function registerKnowledgeInvalidator(fn) {
  knowledgeInvalidator = typeof fn === 'function' ? fn : null;
}
export function invalidateKnowledgeCache() {
  try { knowledgeInvalidator?.(); } catch { /* 捨てられなくても次の TTL で入れ替わる */ }
}
