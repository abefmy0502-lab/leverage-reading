#!/usr/bin/env node
// 🖼 LP の写真（2026-12-04 オーナーが用意した 5 枚・指示文は company/lp-image-brief-2026-12-04.md）を、LP で使う大きさの webp に書き出す。
//   元: company/lp-images/<名前>.jpg（AI で作った写真＝LP には「写真はイメージです（AI で作成）」の注記を必ず添える）
//   node scripts/lp-photos.mjs → public/lp/photo-<名前>-<幅>.webp
//   元の幅を超えて引き伸ばさない（DESIGN.md の LP の写真）。
import { existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const SRC = path.resolve('company/lp-images');
const OUT = path.resolve('public/lp');
export const LP_PHOTOS = [
  { name: 'hero-desk', widths: [512, 1024] },          // 縦 2:3・ヒーローの舞台（右の空いた机に本物の画面を立てる）
  { name: 'scene-commute', widths: [480, 960, 1400] }, // 使う場面: 朝の電車（2026-12-04 本だけを持つ写真に作り直し）
  { name: 'scene-1on1', widths: [480, 960, 1400] },    // 使う場面: 1on1 の前
  { name: 'scene-night', widths: [480, 960, 1440] },   // 使う場面: 夜に読む
  { name: 'paper', widths: [768, 1536], quality: 70 },      // 料金と最後の入口の紙の地
];

mkdirSync(OUT, { recursive: true });
for (const p of LP_PHOTOS) {
  const src = path.join(SRC, `${p.name}.jpg`);
  if (!existsSync(src)) { console.log(`– ${p.name}: 元が無い（${src}）`); continue; }
  for (const w of p.widths) {
    const out = path.join(OUT, `photo-${p.name}-${w}.webp`);
    // '>' で元より大きくしない
    execFileSync('convert', [src, '-resize', `${w}x>`, '-quality', String(p.quality || 82), '-define', 'webp:method=6', out]);
    console.log(`✓ ${path.relative(process.cwd(), out)}`);
  }
}
