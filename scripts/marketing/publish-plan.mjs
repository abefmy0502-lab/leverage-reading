#!/usr/bin/env node
// 📤 ある日の予約の計画を JSON で出す（2026-12-03・毎晩のスケジュールされたタスク「SNS の予約」が使う）。
//   使い方: node scripts/marketing/publish-plan.mjs <YYYY-MM-DD（出す日）>
//   その日を含むキット（company/weekly/<月曜>*.md）・置き場の URL（company/weekly/media/<月曜>.json）・承認（company/weekly/approved.json）を読む。
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseKit } from './postKit.js';
import { publishPlan } from './snsPublish.js';

const iso = process.argv[2];
if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) { console.error('使い方: node scripts/marketing/publish-plan.mjs YYYY-MM-DD'); process.exit(1); }
const K = 'company/weekly';
const d = new Date(`${iso}T12:00:00+09:00`);
const monday = new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * 86400000).toISOString().slice(0, 10);
const kitFile = readdirSync(K).filter((f) => f.startsWith(monday) && f.endsWith('.md') && !f.startsWith('review')).sort()[0];
if (!kitFile) { console.log(JSON.stringify({ iso, monday, jobs: [], skipped: [{ slot: '-', why: `この週のキット（${monday}）が無い` }] }, null, 2)); process.exit(0); }
const read = (f, fb) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : fb);
const plan = publishPlan({
  kit: parseKit(readFileSync(join(K, kitFile), 'utf8')), monday, iso,
  media: read(join(K, 'media', `${monday}.json`), {}), approvals: read(join(K, 'approved.json'), {}),
});
console.log(JSON.stringify({ iso, monday, kit: kitFile, ...plan }, null, 2));
