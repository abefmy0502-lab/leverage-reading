#!/usr/bin/env node
// 🔁 SNS の振り返りの下書きを作る（2026-12-03）。数字の JSON → company/weekly/review-sns-<日付>.md（数字・投稿ごと・前の実験の判定・課題）。
//   使い方: node scripts/marketing/sns-review.mjs company/weekly/sns-data/<日付>.json
//   JSON の形（クラウドの Claude が Metricool から読んで書く・/sns-review の手順 1〜2）:
//     { "from": "2026-11-27", "to": "2026-12-03",
//       "instagram": { "cols": ["date","text","url","views","reach","likes","comments","saves","shares","avgWatch","duration","skipRate"], "rows": [...], "account": { "followers": 3, "followersGained": 3 } },
//       "threads":   { "cols": [...], "rows": [...], "account": {...} },
//       "tiktok":    { "cols": [...], "rows": [...], "account": {...} },
//       "manual": { "x": "…", "note": "…" } }
//   打ち手の節は、このあと Claude が書く（学んだノウハウ company/research/sns-knowhow/ と合わせて）。
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { rowsToPosts, summarizePlatform, judgeExperiments, readExperiments, reviewMarkdown, keepWrittenTail } from './snsReview.js';
import { scorePosts, learnMarkdown } from './snsLearn.js';

// 来週の本数（2026-12-03 オーナー「中くらい」: Instagram リール 1・TikTok 2・Threads 2・X 3 を 7 日）
export const SLOTS_PER_WEEK = { instagram: 7, tiktok: 14, threads: 14 };

const file = process.argv[2];
if (!file || !existsSync(file)) { console.error('使い方: node scripts/marketing/sns-review.mjs company/weekly/sns-data/<日付>.json'); process.exit(1); }
const data = JSON.parse(readFileSync(file, 'utf8'));
// 毎日の JSON は 14 日ぶん。振り返りは --days（既定 7）日ぶんだけを見る（前の週の投稿を混ぜない）
const di = process.argv.indexOf('--days');
const days = Number(di > 0 ? process.argv[di + 1] : 7) || 7;
data.from = new Date(Date.parse(`${data.to}T12:00:00+09:00`) - (days - 1) * 86400000).toISOString().slice(0, 10);
const today = basename(file, '.json');
/** 期間の場ごとのまとめ（振り返りの週・実験の週） */
const summariesFor = (from, to, withAccount = false) => {
  const out = [];
  for (const platform of ['instagram', 'threads', 'tiktok']) {
    const d = data[platform];
    if (!d?.rows?.length) continue;
    const posts = rowsToPosts(d.rows, d.cols, platform).filter((p) => p.date >= from && p.date <= to).sort((a, b) => (b.reach ?? 0) - (a.reach ?? 0));
    if (!posts.length) continue;
    const s = summarizePlatform(platform, posts, withAccount ? d.account || {} : {});
    Object.defineProperty(s, '_posts', { value: posts, enumerable: false });
    out.push(s);
  }
  return out;
};
const summaries = summariesFor(data.from, data.to, true);
// 前の振り返り（いちばん新しい review-sns-*.md）の実験を判定する
const prev = readdirSync('company/weekly').filter((f) => /^review-sns-\d{4}-\d{2}-\d{2}\.md$/.test(f) && f < `review-sns-${today}.md`).sort().pop();
const judged = prev ? judgeExperiments(readExperiments(readFileSync(join('company/weekly', prev), 'utf8')), summaries, { today, summariesFor }) : [];
const out = join('company/weekly', `review-sns-${today}.md`);
// 型ごとの学び（投稿の台帳 posts.json があれば・直近 8 週）
const DB = 'company/weekly/sns-data/posts.json';
const since = new Date(Date.parse(data.to) - 56 * 86400000).toISOString().slice(0, 10);
const ledger = existsSync(DB) ? Object.values(JSON.parse(readFileSync(DB, 'utf8')).posts || {}).filter((p) => p.date >= since) : [];
const learn = learnMarkdown({ scored: scorePosts(ledger), slotsPerPlatform: SLOTS_PER_WEEK });
const fresh = reviewMarkdown({ today, from: data.from, to: data.to, summaries, judged, manual: data.manual || {} }).replace('## 8. 来週の打ち手と実験（Claude が書く）', `${learn}\n## 8. 来週の打ち手と実験（Claude が書く）`);
writeFileSync(out, keepWrittenTail(fresh, existsSync(out) ? readFileSync(out, 'utf8') : ''));
writeFileSync(join('company/weekly/sns-data', `${today}.summary.json`), JSON.stringify({ today, summaries, judged }, null, 2));
console.log(`✓ ${out}（場 ${summaries.length}・前の実験 ${judged.length}）`);
for (const s of summaries) console.log(`  ${s.platform}: いちばん弱い段＝${s.weakest || 'なし'}・届いた人 ${s.reach}・平均の視聴 ${s.medianAvgWatch ?? '—'} 秒`);
