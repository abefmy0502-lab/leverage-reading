#!/usr/bin/env node
// 📮 今週の投稿の動画を iCloud Drive にまとめる（Mac・2026-11-29 オーナー「毎日すぐにパッとできるように」）。
//   node scripts/marketing/week-media.mjs [company/weekly/<月曜>.md]  （npm run mkt:week が動画を作ったあとに呼ぶ）
//   → ~/Library/Mobile Documents/com~apple~CloudDocs/orime SNS/<月曜>/<MM-DD>（曜）<動画の名前>.mp4
//   iPhone の「ファイル」→ iCloud Drive →「orime SNS」で 7 本を選んで「保存」すると写真に入る（Instagram・TikTok は写真から選ぶ）。
//   動画は marketing-out/videos/<日付>/<名前>/ のいちばん新しい日付の final-voice.mp4（無ければその日の final.mp4・声なし）。
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';
import { homedir } from 'node:os';
import { parseKit } from './postKit.js';

const KIT_DIR = 'company/weekly';
const file = process.argv[2] || join(KIT_DIR, readdirSync(KIT_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.md$/.test(f)).sort().pop());
const monday = basename(file, '.md');
const { days } = parseKit(readFileSync(file, 'utf8'));
const VID = 'marketing-out/videos';
const dates = existsSync(VID) ? readdirSync(VID).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse() : [];
const find = (name) => {
  // 新しい日付を先に（古い日の声入りより、今週の動画。2026-11-30 ロゴを変える前の 11/22 の声入りを拾っていた）
  for (const d of dates) for (const kind of ['final-voice.mp4', 'final.mp4']) { const f = join(VID, d, name, kind); if (existsSync(f)) return f; }
  return null;
};
const ICLOUD = join(homedir(), 'Library/Mobile Documents/com~apple~CloudDocs');
const base = existsSync(ICLOUD) ? join(ICLOUD, 'orime SNS') : join('marketing-out', 'orime SNS');
const out = join(base, monday);
mkdirSync(out, { recursive: true });
let ok = 0; const miss = []; const made = new Set();
for (const d of days) {
  const name = d.posts.instagram?.video;
  if (!name) continue;
  const src = find(name);
  if (!src) { miss.push(`${d.date} ${name}`); continue; }
  const [m, dd] = d.date.split('/');
  const dest = join(out, `${m.padStart(2, '0')}-${dd.padStart(2, '0')}（${d.dow}）${name}${src.endsWith('final.mp4') ? '（声なし）' : ''}.mp4`);
  // 上書きだと Finder の「追加日」が前のままで、新しくなったか分からない（2026-12-03 オーナー「まだ昨日の分になっている」）→ 消してから置く
  rmSync(dest, { force: true });
  copyFileSync(src, dest);
  made.add(basename(dest));
  ok++;
}
// 前に置いた、今のキットに無い動画（名前を変えた・差し替えた）は「前の動画」へ移す（消さない）
const old = readdirSync(out).filter((f) => /^\d{2}-\d{2}（.）.+\.mp4$/.test(f) && !made.has(f));
if (old.length && ok) {
  mkdirSync(join(out, '前の動画'), { recursive: true });
  for (const f of old) renameSync(join(out, f), join(out, '前の動画', f));
  console.log(`  （今のキットに無い ${old.length} 本は「前の動画」へ移しました）`);
}
console.log(`✓ ${out} に ${ok} 本${existsSync(ICLOUD) ? '（iCloud Drive）' : '（iCloud Drive が無いので marketing-out の中）'}`);
if (miss.length) console.log(`⚠ まだ作っていない動画: ${miss.join('・')}（npm run mkt:videos -- <名前>）`);
