#!/usr/bin/env node
// 🎬 来週の動画（と X に添える 1 コマ目の画像）を、公開の置き場 sns-media に上げる（Mac・2026-12-03 SNS の自動運転）。
//   オーナー「アウトプット（投稿）もなるべく自動的に」「動画の置き場は Supabase の公開の箱」。
//   Buffer（Instagram・TikTok・Threads の予約）と X の予約は、ここで上げた公開の URL を読む。
//   使い方（Mac）: npm run mkt:media [company/weekly/<月曜>.md]   （mkt:week-auto が自動で呼ぶ）
//   要るもの: npm run mkt:key -- --mcp（orime の接続キー・はじめの 1 回）・supabase_sns_media.sql（置き場・はじめの 1 回）
//   書くもの: company/weekly/media/<月曜>.json  { "<動画の名前>": { "video": "<公開の URL>", "poster": "<公開の URL>" } }
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseKit, latestKitMonday, kitFileFor } from './postKit.js';
import { findFfmpeg } from './finish-video.mjs';
import { kitVideoNames } from './snsPublish.js';

const KIT_DIR = 'company/weekly';
const picked = process.argv[2] ? { file: basename(process.argv[2]) } : kitFileFor(readdirSync(KIT_DIR), latestKitMonday(readdirSync(KIT_DIR)));
if (!picked.file) { console.error(`✗ ${picked.error}`); process.exit(1); }
const file = process.argv[2] || join(KIT_DIR, picked.file);
const monday = basename(file).slice(0, 10);
const names = kitVideoNames(parseKit(readFileSync(file, 'utf8')));
const VID = 'marketing-out/videos';
// この 7 日に書き出した動画だけ（今週の書き出しが失敗したとき、古い週の同じ名前の動画を上げない・2026-12-03 監査）
const since = new Date(Date.now() + 9 * 3600000 - 6 * 86400000).toISOString().slice(0, 10);
const dates = existsSync(VID) ? readdirSync(VID).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= since).sort().reverse() : [];
// 声つきを先に。声の鍵が無い週は、声なしの書き出し（final.mp4）を上げる
const find = (name) => { for (const f of ['final-voice.mp4', 'final.mp4']) for (const d of dates) { const p = join(VID, d, name, f); if (existsSync(p)) return p; } return null; };
let failed = 0;
const ops = (args) => {
  const r = spawnSync('node', ['scripts/ops-mcp.mjs', 'ops_post', JSON.stringify(args)], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error((r.stderr || r.stdout || '').trim().split('\n').slice(-1)[0]);
  return JSON.parse(r.stdout);
};
const put = (url, path, type) => {
  const r = spawnSync('curl', ['-sS', '--fail', '--max-time', '300', '-X', 'PUT', '-H', `Content-Type: ${type}`, '--data-binary', `@${path}`, url], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`置き場に送れませんでした（${(r.stderr || '').trim().slice(0, 160)}）`);
};

const ffmpeg = await findFfmpeg();
const outFile = join(KIT_DIR, 'media', `${monday}.json`);
const media = existsSync(outFile) ? JSON.parse(readFileSync(outFile, 'utf8')) : {};
const missing = [];
// 置き場は同じ名前に 2 回置けない（差し替えを防ぐ）ので、名前の後ろに上げた時刻を付ける
const stamp = Date.now().toString(36);
for (const name of names) {
  const src = find(name);
  if (!src) { missing.push(name); continue; }
  try {
    const v = ops({ action: 'upload_url', name: `${monday}/${name}-${stamp}.mp4` });
    put(v.upload_url, src, 'video/mp4');
    const entry = { video: v.public_url };
    if (ffmpeg) {
      // X に添える 1 コマ目（X の動画は後で・2026-12-03）。1 秒目＝出だしの文字が出そろったところ
      const jpg = join('marketing-out', 'media', monday, `${name}.jpg`);
      mkdirSync(join('marketing-out', 'media', monday), { recursive: true });
      spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-ss', '1.0', '-i', src, '-frames:v', '1', '-q:v', '3', jpg]);
      if (existsSync(jpg)) { const p = ops({ action: 'upload_url', name: `${monday}/${name}-${stamp}.jpg` }); put(p.upload_url, jpg, 'image/jpeg'); entry.poster = p.public_url; }
    }
    media[name] = entry;
    console.log(`  ✓ ${name}`);
  } catch (e) { failed += 1; console.log(`  ✗ ${name}: ${e.message}`); }
}
mkdirSync(join(KIT_DIR, 'media'), { recursive: true });
writeFileSync(outFile, JSON.stringify(media, null, 2) + '\n');
console.log(`✓ ${outFile}（${Object.keys(media).length} 本）${missing.length ? `・まだ作っていない動画: ${missing.join('・')}` : ''}`);
try { ops({ action: 'media_cleanup', days: 14 }); } catch { /* 古いものの片付けは次の回に */ }
// 上げられなかった・まだ無い動画があれば失敗で終える（mkt:week-auto がオーナーに知らせる）
if (failed || missing.length) process.exit(1);
