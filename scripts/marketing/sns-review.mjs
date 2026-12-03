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
import { rowsToPosts, summarizePlatform, judgeExperiments, readExperiments, reviewMarkdown } from './snsReview.js';

const file = process.argv[2];
if (!file || !existsSync(file)) { console.error('使い方: node scripts/marketing/sns-review.mjs company/weekly/sns-data/<日付>.json'); process.exit(1); }
const data = JSON.parse(readFileSync(file, 'utf8'));
const today = basename(file, '.json');
const summaries = [];
for (const platform of ['instagram', 'threads', 'tiktok']) {
  const d = data[platform];
  if (!d?.rows?.length) continue;
  const posts = rowsToPosts(d.rows, d.cols, platform).sort((a, b) => (b.reach ?? 0) - (a.reach ?? 0));
  const s = summarizePlatform(platform, posts, d.account || {});
  Object.defineProperty(s, '_posts', { value: posts, enumerable: false });
  summaries.push(s);
}
// 前の振り返り（いちばん新しい review-sns-*.md）の実験を判定する
const prev = readdirSync('company/weekly').filter((f) => /^review-sns-\d{4}-\d{2}-\d{2}\.md$/.test(f) && f < `review-sns-${today}.md`).sort().pop();
const judged = prev ? judgeExperiments(readExperiments(readFileSync(join('company/weekly', prev), 'utf8')), summaries) : [];
const out = join('company/weekly', `review-sns-${today}.md`);
writeFileSync(out, reviewMarkdown({ today, from: data.from, to: data.to, summaries, judged, manual: data.manual || {} }));
writeFileSync(join('company/weekly/sns-data', `${today}.summary.json`), JSON.stringify({ today, summaries, judged }, null, 2));
console.log(`✓ ${out}（場 ${summaries.length}・前の実験 ${judged.length}）`);
for (const s of summaries) console.log(`  ${s.platform}: いちばん弱い段＝${s.weakest || 'なし'}・届いた人 ${s.reach}・平均の視聴 ${s.medianAvgWatch ?? '—'} 秒`);
