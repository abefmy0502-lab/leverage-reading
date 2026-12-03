#!/usr/bin/env node
// 🗂 その日の数字（company/weekly/sns-data/<日付>.json）を、投稿ごとの台帳 posts.json に重ね、キットの印と結ぶ（2026-12-03）。
//   毎朝のスケジュールされたタスク「SNS の数字を読む」が、Metricool から読んだ数字を JSON に書いてから流す。
//   使い方: node scripts/marketing/sns-snapshot.mjs company/weekly/sns-data/<日付>.json
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseKit } from './postKit.js';
import { mergeSnapshot, attachKitTags } from './snsPosts.js';

const file = process.argv[2];
if (!file || !existsSync(file)) { console.error('使い方: node scripts/marketing/sns-snapshot.mjs company/weekly/sns-data/<日付>.json'); process.exit(1); }
const today = basename(file, '.json');
const DB = 'company/weekly/sns-data/posts.json';
const db = mergeSnapshot(existsSync(DB) ? JSON.parse(readFileSync(DB, 'utf8')) : null, JSON.parse(readFileSync(file, 'utf8')), today);
const kits = readdirSync('company/weekly').filter((f) => /^\d{4}-\d{2}-\d{2}(-[a-z]+)?\.md$/.test(f)).map((f) => ({ monday: f.slice(0, 10), ...parseKit(readFileSync(join('company/weekly', f), 'utf8')) }));
const linked = attachKitTags(db, kits);
writeFileSync(DB, JSON.stringify(db, null, 2) + '\n');
const all = Object.values(db.posts);
console.log(`✓ ${DB}: 投稿 ${all.length} 本（確定 ${all.filter((p) => p.final).length}・印あり ${all.filter((p) => p.tags?.出だし).length}・今回キットと結んだ ${linked}）`);
