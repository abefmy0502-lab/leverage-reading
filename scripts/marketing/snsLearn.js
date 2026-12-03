// 🧪 SNS の型ごとの学びと、来週の配分（純粋な関数・2026-12-03）。
//   オーナー「限りなく高度に分析と改善を繰り返す仕組みを」「フォロワー、再生回数、そして最終的にアプリのダウンロードと課金を増やすため」。
//   1. 投稿に印（出だしの型・テーマ・形・長さ・時刻）を付ける（キットの見出しの下の「印：」の行）
//   2. 投稿ごとの点（その場の自分の中央値に比べて何倍か）を出す
//   3. 印ごとに点をまとめる（少ない本数は 1.0 に引き寄せる＝偶然の当たりで決めない）
//   4. 勝った型を多めに、2 番手を少し、まだ試していない型を 1 割、と来週の本数を配る

/** 出だしの型（決まった言葉だけ使う・キットの「印：出だし=…」） */
export const HOOK_TYPES = ['あるある', '数字', '問い', '答えの先出し', '前と後', 'クイズ', '物語', '手順'];
export const TAG_DIMS = ['出だし', 'テーマ', '形', '長さ', '時刻'];
export const MIN_SAMPLES = 4; // この本数より少ない型は「判断できない」
const PRIOR = 3; // 1.0（ふつう）に引き寄せる強さ（本数に足す見かけの本数）

/** 「印：出だし=数字・テーマ=積読・形=動画・長さ=短」→ { 出だし:'数字', … } */
export function parseTags(line) {
  const out = {};
  const body = String(line || '').replace(/^\s*印[:：]\s*/, '');
  for (const part of body.split(/[・、,]/)) {
    const m = part.match(/^\s*([^=＝]+)[=＝](.+?)\s*$/);
    if (m && TAG_DIMS.includes(m[1].trim())) out[m[1].trim()] = m[2].trim();
  }
  return out;
}

/** 動画の長さ → 長さの印 */
export const lengthTag = (sec) => (sec == null ? null : sec < 20 ? '短' : sec <= 35 ? '中' : '長');
/** 投稿の時刻（"20261202140043" か ISO）→ 時刻の印 */
export function timeTag(stamp) {
  const s = String(stamp || '');
  const h = /^\d{14}$/.test(s) ? Number(s.slice(8, 10)) : (s.match(/T(\d{2})/) ? Number(s.match(/T(\d{2})/)[1]) : null);
  if (h == null) return null;
  return h < 10 ? '朝' : h < 17 ? '昼' : '夜';
}

const median = (a) => { const b = a.filter((v) => v != null && Number.isFinite(v)).sort((x, y) => x - y); if (!b.length) return null; const m = Math.floor(b.length / 2); return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const ratio = (v, m) => (v == null || !m ? null : v / m);
const VIDEO = new Set(['instagram', 'tiktok']);

/** 投稿ごとの点（場の中央値を 1.0 とした倍率の重みつき平均）。ダウンロード（installs）が分かる投稿は、それをいちばん重くする */
export function scorePosts(posts) {
  const byPf = new Map();
  for (const p of posts) { if (!byPf.has(p.platform)) byPf.set(p.platform, []); byPf.get(p.platform).push(p); }
  const out = [];
  for (const [pf, list] of byPf) {
    const keepOf = (p) => (p.saves ?? 0) + (p.shares ?? 0);
    const med = {
      reach: median(list.map((p) => p.reach)), watch: median(list.map((p) => p.avgWatch)),
      keep: median(list.map(keepOf)), talk: median(list.map((p) => p.comments)), installs: median(list.map((p) => p.installs)),
    };
    for (const p of list) {
      const parts = [];
      const add = (w, v) => { if (v != null && Number.isFinite(v)) parts.push([w, Math.min(v, 5)]); };
      if (VIDEO.has(pf)) {
        add(0.35, ratio(p.avgWatch, med.watch));
        add(0.3, ratio(p.reach, med.reach));
        add(0.2, (keepOf(p) + 1) / ((med.keep ?? 0) + 1));
      } else {
        add(0.55, ratio(p.reach, med.reach));
        add(0.25, ((p.comments ?? 0) + 1) / ((med.talk ?? 0) + 1));
      }
      if (p.installs != null) add(0.6, (p.installs + 1) / ((med.installs ?? 0) + 1));
      const w = parts.reduce((s, [x]) => s + x, 0);
      out.push({ ...p, score: w ? Math.round(parts.reduce((s, [x, v]) => s + x * v, 0) / w * 100) / 100 : null });
    }
  }
  return out;
}

/** 印ごとの成績: [{ dim, value, n, mean, shrunk, verdict }]（verdict: 勝ち・負け・ふつう・判断できない） */
export function tagStats(scored, dim) {
  const groups = new Map();
  for (const p of scored) {
    const v = p.tags?.[dim]; if (!v || p.score == null) continue;
    if (!groups.has(v)) groups.set(v, []); groups.get(v).push(p.score);
  }
  return [...groups].map(([value, scores]) => {
    const n = scores.length; const sum = scores.reduce((s, x) => s + x, 0);
    const shrunk = Math.round((sum + PRIOR) / (n + PRIOR) * 100) / 100;
    const verdict = n < MIN_SAMPLES ? '判断できない' : shrunk >= 1.15 ? '勝ち' : shrunk <= 0.85 ? '負け' : 'ふつう';
    return { dim, value, n, mean: Math.round(sum / n * 100) / 100, shrunk, verdict };
  }).sort((a, b) => b.shrunk - a.shrunk);
}

/**
 * 来週の配分（1 つの印の次元について・slots 本ぶん）。勝ち 6 割・2 番手 3 割・まだ試していない型 1 割（最低 1 本）。
 * 判断できる型が無いうちは、試していない型を順に回す（はじめの数週は広く試す）。
 */
export function allocate({ stats, slots, candidates = HOOK_TYPES, avoid = [] }) {
  const tried = new Set(stats.map((s) => s.value));
  const untried = candidates.filter((c) => !tried.has(c) && !avoid.includes(c));
  const ranked = stats.filter((s) => s.verdict !== '負け' && !avoid.includes(s.value) && s.verdict !== '判断できない');
  const plan = [];
  if (!ranked.length) {
    // まだ判断できない: 少ない本数の型と、試していない型を均等に回す
    const pool = [...stats.filter((s) => s.verdict === '判断できない').sort((a, b) => a.n - b.n).map((s) => s.value), ...untried];
    const list = pool.length ? pool : candidates;
    for (let i = 0; i < slots; i += 1) plan.push({ value: list[i % list.length], why: '試す（まだ判断できる本数が無い）' });
    return plan;
  }
  const nExplore = Math.max(1, Math.round(slots * 0.1));
  const nSecond = ranked.length > 1 ? Math.round(slots * 0.3) : 0;
  const nBest = Math.max(0, slots - nExplore - nSecond);
  for (let i = 0; i < nBest; i += 1) plan.push({ value: ranked[0].value, why: `いちばん良い型（点 ${ranked[0].shrunk}・${ranked[0].n} 本）` });
  for (let i = 0; i < nSecond; i += 1) plan.push({ value: ranked[1].value, why: `2 番手（点 ${ranked[1].shrunk}・${ranked[1].n} 本）` });
  const explore = untried.length ? untried : stats.filter((s) => s.verdict === '判断できない').map((s) => s.value);
  for (let i = 0; i < nExplore; i += 1) plan.push({ value: explore[i % Math.max(1, explore.length)] || ranked[0].value, why: '新しく試す' });
  return plan.slice(0, slots);
}

/** 振り返りに足す節（型ごとの成績・来週の配分）と、キット作りが読む JSON */
export function learnMarkdown({ scored, slotsPerPlatform }) {
  const L = ['## 6. 型ごとの成績（自分の中央値を 1.0 とした点・少ない本数は 1.0 に引き寄せる）', ''];
  for (const dim of TAG_DIMS) {
    const st = tagStats(scored, dim);
    if (!st.length) continue;
    L.push(`**${dim}**: ` + st.map((s) => `${s.value} ${s.shrunk}（${s.n} 本・${s.verdict}）`).join('／'), '');
  }
  if (L.length === 2) L.push('（印の付いた投稿がまだありません。12/7 の週のキットから印を付けます）', '');
  const plan = {};
  for (const [pf, slots] of Object.entries(slotsPerPlatform || {})) {
    const st = tagStats(scored.filter((p) => p.platform === pf), '出だし');
    plan[pf] = allocate({ stats: st, slots });
  }
  L.push('## 7. 来週の配分（出だしの型・勝ち 6・2 番手 3・新しい試し 1）', '');
  for (const [pf, list] of Object.entries(plan)) L.push(`- ${pf}: ${list.map((x) => x.value).join('・')}`);
  // キット作りが読む形（場ごとに出だしの型の並び・1 行ずつ）
  const compact = Object.entries(plan).map(([pf, list]) => `  ${JSON.stringify(pf)}: ${JSON.stringify(list.map((x) => x.value))}`).join(',\n');
  L.push('', '```json plan', `{\n${compact}\n}`, '```', '');
  return L.join('\n');
}

/** 振り返りの md から、来週の配分（```json plan）を読む（キット作りが使う）: { instagram: ['数字', …] } */
export function readPlan(md) {
  const m = String(md || '').match(/```json plan\n([\s\S]*?)```/);
  if (!m) return null;
  try { return JSON.parse(m[1]); } catch { return null; }
}
