// 🔁 SNS の振り返りと軌道修正（純粋な関数・sns-review.mjs が使う・2026-12-03）。
//   オーナー「それで毎回軌道修正する仕組みも作って」「私のインスタとかの閲覧されるデータを確認して、課題を特定して軌道修正していく仕組みを」。
//   数字は Metricool（Instagram・Threads・TikTok）からクラウドの Claude が読んで company/weekly/sns-data/<日付>.json に置く。
//   ここでは、その数字から ①投稿ごとの診断 ②いちばん弱い段（届く → 見られる → 持ち帰られる → 会話 → フォロー）③前の週の実験の判定 を出す。
//   打ち手（来週なにを変えるか）は、この結果と company/research/sns-knowhow/（学んだノウハウ）を読んだ Claude が書く。

/** 段の順（前の段が弱いと、後ろの段は判断できない） */
export const STAGES = [
  { id: 'reach', name: '届く', ask: 'そもそも何人に表示されたか' },
  { id: 'hook', name: '見られる', ask: '出だしで指が止まり、見続けてもらえたか' },
  { id: 'keep', name: '持ち帰られる', ask: '保存・送信（シェア）されたか' },
  { id: 'talk', name: '会話', ask: 'コメント・返信が起きたか' },
  { id: 'follow', name: 'フォロー', ask: '見た人がフォロー・プロフィールへ進んだか' },
];

// 目安（小さなアカウントの最初の目標。数字が溜まったら、自分の中央値と比べるほうを優先する）
export const TARGETS = {
  reachPerPost: 300, // 1 本あたり届いた人（Instagram のリール・TikTok）
  skipRate: 50, // Instagram の「飛ばされた割合」％（これより低いと良い）
  avgWatchSec: 5, // 平均の視聴秒数（これより長いと良い）
  watchRatio: 0.3, // 平均の視聴 ÷ 動画の長さ
  keepPer1000: 10, // 保存＋送信 ÷ 届いた人 × 1000
  talkPerPost: 1, // コメント・返信の数（1 本あたり）
  followPer1000: 3, // フォローが増えた数 ÷ 届いた人 × 1000
};

export const VIDEO_PLATFORMS = new Set(['instagram', 'tiktok']);

const n = (v) => { if (v == null || v === '') return null; const x = Number(v); return Number.isFinite(x) ? x : null; }; // 空の値は 0 ではなく「取れていない」
const sum = (a) => a.reduce((s, v) => s + (v ?? 0), 0);
const median = (a) => { const b = a.filter((v) => v != null).sort((x, y) => x - y); if (!b.length) return null; const m = Math.floor(b.length / 2); return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
const day = (s) => { const t = String(s || ''); return /^\d{8}/.test(t) ? `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}` : t.slice(0, 10); };
const firstLine = (t) => String(t || '').split('\n').map((l) => l.trim()).find(Boolean) || '';

/** Metricool の行（getAnalyticsDataByMetrics の rows・頼んだ順の列）→ 投稿。cols は列の名前の並び */
export function rowsToPosts(rows, cols, platform) {
  return (rows || []).map((row) => {
    const o = {}; cols.forEach((c, i) => { o[c] = row[i]; });
    const reach = n(o.reach); const views = n(o.views);
    return {
      platform, date: day(o.date), stamp: String(o.date || ''), url: o.url || '', hook: firstLine(o.text).slice(0, 40),
      views, reach: reach ?? views, likes: n(o.likes), comments: n(o.comments ?? o.replies), saves: n(o.saves), shares: n(o.shares ?? o.reposts),
      avgWatch: n(o.avgWatch), duration: n(o.duration), skipRate: n(o.skipRate), fullWatch: n(o.fullWatch), forYou: n(o.forYou), search: n(o.search),
    };
  }).filter((p) => p.date);
}

/** 投稿ごとの診断（各段 ok / weak / 不明） */
export function diagnosePost(p) {
  const out = {};
  out.reach = p.reach == null ? null : p.reach >= TARGETS.reachPerPost;
  const hookSignals = [];
  if (p.skipRate != null) hookSignals.push(p.skipRate <= TARGETS.skipRate);
  if (p.avgWatch != null) hookSignals.push(p.avgWatch >= TARGETS.avgWatchSec);
  if (p.avgWatch != null && p.duration) hookSignals.push(p.avgWatch / p.duration >= TARGETS.watchRatio);
  out.hook = hookSignals.length ? hookSignals.every(Boolean) : null;
  out.keep = p.reach ? ((p.saves ?? 0) + (p.shares ?? 0)) / p.reach * 1000 >= TARGETS.keepPer1000 : null;
  out.talk = p.comments == null ? null : p.comments >= TARGETS.talkPerPost;
  return out;
}

/** 場ごとのまとめと、いちばん弱い段 */
export function summarizePlatform(platform, posts, account = {}) {
  const reach = sum(posts.map((p) => p.reach));
  const keep = sum(posts.map((p) => (p.saves ?? 0) + (p.shares ?? 0)));
  const talk = sum(posts.map((p) => p.comments));
  const diag = posts.map(diagnosePost);
  const rate = (k) => { const v = diag.map((d) => d[k]).filter((x) => x != null); return v.length ? v.filter(Boolean).length / v.length : null; };
  const stages = {
    reach: rate('reach'), hook: rate('hook'), keep: rate('keep'), talk: rate('talk'),
    follow: account.followersGained != null && reach ? (account.followersGained / reach * 1000 >= TARGETS.followPer1000 ? 1 : 0) : null,
  };
  // 半分以上の投稿が目安に届いていない段のうち、いちばん前のもの。動画の場（Instagram・TikTok）は「見られる」を「届く」より先に見る
  // （おすすめに載るかは、見続けられた時間で決まる＝Adam Mosseri の説明。出だしで飛ばされると、届く数も増えない）
  const order = VIDEO_PLATFORMS.has(platform) ? ['hook', 'reach', 'keep', 'talk', 'follow'] : ['reach', 'hook', 'keep', 'talk', 'follow'];
  const weakest = order.map((id) => STAGES.find((x) => x.id === id)).find((x) => stages[x.id] != null && stages[x.id] < 0.5) || null;
  // 数字の確かさ: 届いた人（か表示）が取れた投稿の割合。半分未満なら、段の診断を信じすぎない
  const coverage = posts.length ? posts.filter((p) => p.reach != null).length / posts.length : 0;
  return {
    platform, posts: posts.length, reach, coverage,
    medianReach: median(posts.map((p) => p.reach)), medianAvgWatch: r1(median(posts.map((p) => p.avgWatch))), medianSkip: r1(median(posts.map((p) => p.skipRate))),
    keepPer1000: reach ? r1(keep / reach * 1000) : null, talkPerPost: posts.length ? r1(talk / posts.length) : null,
    followersGained: account.followersGained ?? null, followers: account.followers ?? null,
    stages, weakest: weakest ? weakest.id : null,
    best: [...posts].sort((a, b) => (b.reach ?? 0) - (a.reach ?? 0))[0] || null,
    worst: [...posts].sort((a, b) => (a.reach ?? 0) - (b.reach ?? 0))[0] || null,
  };
}

/** 前の週の実験の判定: 実験 = { id, platform, metric（medianAvgWatch など）, before, target, dir: 'up'|'down', change } */
export function judgeExperiments(experiments, summaries, { today, summariesFor } = {}) {
  return (experiments || []).map((e) => {
    // 実験の週（week＝始まりの月曜）があれば、その週の投稿だけで、週が終わって 3 日たってから判定する
    // （2026-12-03 監査: まだ試していない実験を前の週の数字で「やめて別の手」にしていた）
    let pool = summaries;
    if (e.week && /^\d{4}-\d{2}-\d{2}$/.test(e.week)) {
      const end = addDays(e.week, 6);
      if (!today || today < addDays(end, 3)) return { ...e, now: null, pending: true, verdict: `判定はまだ（実験の週 ${e.week.slice(5).replace('-', '/')}〜 が終わって 3 日たってから・このまま続ける）` };
      if (summariesFor) pool = summariesFor(e.week, end);
    }
    const s = (pool || []).find((x) => x.platform === e.platform);
    const now = s ? s[e.metric] : null;
    if (now == null) return { ...e, now: null, verdict: '判定できない（数字が無い）' };
    const better = e.dir === 'down' ? now <= e.target : now >= e.target;
    const moved = e.before == null ? null : (e.dir === 'down' ? now < e.before : now > e.before);
    return { ...e, now, verdict: better ? '続ける（目標に届いた）' : moved ? 'もう 1 週（良くなったが目標に届かない）' : 'やめて別の手（変わらない・悪くなった）' };
  });
}
const addDays = (iso, n) => new Date(Date.parse(`${iso}T12:00:00+09:00`) + n * 86400000 + 9 * 3600000).toISOString().slice(0, 10);

/** 前の振り返りの md から、実験の JSON（```json experiments の囲み）を読む */
export function readExperiments(md) {
  const m = String(md || '').match(/```json experiments\n([\s\S]*?)```/);
  if (!m) return [];
  try { const j = JSON.parse(m[1]); return Array.isArray(j) ? j : []; } catch { return []; }
}

/** ここから下は Claude が書く（作り直しても消さない） */
export const REVIEW_MARK = '<!-- ここから下は /sns-review の手順で埋める（作り直しても消さない） -->';

/** 作り直すとき、前の版の REVIEW_MARK より下（Claude が書いた打ち手）を引き継ぐ */
export function keepWrittenTail(newMd, oldMd) {
  const i = String(oldMd || '').indexOf(REVIEW_MARK);
  if (i < 0) return newMd;
  const tail = oldMd.slice(i + REVIEW_MARK.length).replace(/^\n+/, '');
  return tail.trim() ? newMd.replace(REVIEW_MARK, `${REVIEW_MARK}\n\n${tail.trimEnd()}`) + '\n' : newMd;
}

const PLATFORM_NAMES = { instagram: 'Instagram（リール）', threads: 'Threads', tiktok: 'TikTok', x: 'X', note: 'note' };
const fmt = (v, unit = '') => (v == null ? '—' : `${v}${unit}`);
const stageName = (id) => STAGES.find((s) => s.id === id)?.name || '—';

/** 振り返りの Markdown（数字と診断まで。打ち手の節は Claude が埋める） */
export function reviewMarkdown({ today, from, to, summaries, judged, manual = {} }) {
  const L = [
    `# SNS の振り返り（${from}〜${to}）`,
    '',
    `> 作った日 ${today}。数字は Metricool（Instagram・Threads・TikTok）。X と note は Metricool につながっていないので、下の「手で入れる数字」に。`,
    '> 段の順: 届く → 見られる → 持ち帰られる → 会話 → フォロー。前の段が弱いうちは、後ろの段を直しても効きにくいので、**いちばん前の弱い段から**直す。動画の場は「見られる」を先に見る（出だしで飛ばされると、おすすめに載らず届く数も増えない）。',
    '',
    '## 1. 数字（場ごと）',
    '',
    '| 場 | 本数 | 届いた人（合計・1 本の中央値） | 平均の視聴（秒） | 飛ばされた割合 | 保存＋送信（1,000 人あたり） | コメント・返信（1 本） | フォロー増 | いちばん弱い段 |',
    '|---|---|---|---|---|---|---|---|---|',
  ];
  for (const s of summaries) L.push(`| ${PLATFORM_NAMES[s.platform] || s.platform} | ${s.posts} | ${fmt(s.reach)}・${fmt(s.medianReach)} | ${fmt(s.medianAvgWatch)} | ${fmt(s.medianSkip, '%')} | ${fmt(s.keepPer1000)} | ${fmt(s.talkPerPost)} | ${fmt(s.followersGained)} | **${stageName(s.weakest)}** |`);
  for (const s of summaries) if (s.coverage != null && s.coverage < 0.5) L.push('', `⚠ ${PLATFORM_NAMES[s.platform] || s.platform}: 届いた人の数が ${s.posts} 本中 ${Math.round(s.coverage * s.posts)} 本しか取れていません（Metricool の取り込みが遅れている・場の API の制限）。この場の段の診断は参考に。`);
  L.push('', `目安（小さなアカウントの最初の目標）: 1 本で ${TARGETS.reachPerPost} 人に届く・飛ばされる ${TARGETS.skipRate}% 以下・平均 ${TARGETS.avgWatchSec} 秒以上・保存＋送信 1,000 人あたり ${TARGETS.keepPer1000}・コメント 1 本 ${TARGETS.talkPerPost}。`, '');
  L.push('## 2. 投稿ごと（届いた人の多い順）', '', '| 場 | 日 | 1 行目 | 届いた人 | 平均の視聴 | 飛ばされた | 保存＋送信 | コメント |', '|---|---|---|---|---|---|---|---|');
  for (const s of summaries) for (const p of (s._posts || [])) L.push(`| ${PLATFORM_NAMES[p.platform] || p.platform} | ${p.date.slice(5)} | ${p.hook.replace(/\|/g, '／')} | ${fmt(p.reach)} | ${fmt(r1(p.avgWatch), ' 秒')} | ${fmt(r1(p.skipRate), '%')} | ${(p.saves ?? 0) + (p.shares ?? 0)} | ${fmt(p.comments)} |`);
  L.push('', '## 3. 手で入れる数字（X・note）', '', `- X（アナリティクスの「インプレッション」「プロフィールへのアクセス」「新しいフォロワー」）: ${manual.x || '（未入力）'}`, `- note（ダッシュボードの「ビュー」「スキ」）: ${manual.note || '（未入力）'}`, '');
  L.push('## 4. 前の週の実験の判定', '');
  if (!judged.length) L.push('（前の週の実験はまだありません）', '');
  else { L.push('| 実験 | 場 | 見る数字 | 前 | 目標 | 今週 | 判定 |', '|---|---|---|---|---|---|---|'); for (const j of judged) L.push(`| ${j.change} | ${PLATFORM_NAMES[j.platform] || j.platform} | ${j.metric} | ${fmt(j.before)} | ${fmt(j.target)} | ${fmt(j.now)} | ${j.verdict} |`); L.push(''); }
  L.push('## 5. 課題（いちばん前の弱い段）', '');
  for (const s of summaries) if (s.weakest) L.push(`- **${PLATFORM_NAMES[s.platform] || s.platform}: ${stageName(s.weakest)}**（${STAGES.find((x) => x.id === s.weakest).ask}）`);
  L.push('', '## 8. 来週の打ち手と実験（Claude が書く）', '', REVIEW_MARK, '');
  return L.join('\n');
}
