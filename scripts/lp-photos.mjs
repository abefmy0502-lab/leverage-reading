#!/usr/bin/env node
// 🖼 LP の写真（2026-12-04 オーナーが用意した 5 枚・指示文は company/lp-image-brief-2026-12-04.md）を、LP で使う大きさの webp に書き出す。
//   元: company/lp-images/<名前>.jpg（LP に注記・説明の 1 行は置かない＝2026-12-04 オーナー「蛇足は不要」）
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
  { name: 'paper', widths: [768, 1536], quality: 70 },      // 最後の入口の紙の地
  // 相談の見本の舞台（2026-12-04 オーナー「もっと相談しているふうに・App Store の 1 枚目の方が良かった」＝v2/1b.html と同じ机と表紙）
  { name: 'talk-desk', from: 'company/appstore-screenshots/photos/P1.webp', widths: [512, 1024] },
  { name: 'cover-kirawareru', from: 'company/appstore-screenshots/covers/嫌われる勇気.jpg', widths: [200, 375], quality: 86 },
  { name: 'cover-essential', from: 'company/appstore-screenshots/covers/エッセンシャル思考.jpg', widths: [200, 374], quality: 86 },
  { name: 'cover-influence', from: 'company/appstore-screenshots/covers/影響力の武器.png', widths: [200, 375], quality: 86 },
  { name: 'cover-hitowougokasu', from: 'company/appstore-screenshots/covers/人を動かす.jpg', widths: [200, 375], quality: 86 },
  { name: 'cover-issue', from: 'company/appstore-screenshots/covers/イシューからはじめよ.jpg', widths: [200, 300], quality: 86 },
];

mkdirSync(OUT, { recursive: true });
for (const p of LP_PHOTOS) {
  const src = p.from ? path.resolve(p.from) : path.join(SRC, `${p.name}.jpg`);
  if (!existsSync(src)) { console.log(`– ${p.name}: 元が無い（${src}）`); continue; }
  for (const w of p.widths) {
    const out = path.join(OUT, `${p.name.startsWith('cover-') ? '' : 'photo-'}${p.name}-${w}.webp`);
    // '>' で元より大きくしない
    execFileSync('convert', [src, '-resize', `${w}x>`, '-quality', String(p.quality || 82), '-define', 'webp:method=6', out]);
    console.log(`✓ ${path.relative(process.cwd(), out)}`);
  }
}
