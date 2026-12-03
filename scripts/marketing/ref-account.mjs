#!/usr/bin/env node
// 🔍 参考にしたいアカウントの最近の投稿を、Claude が読める形にまとめる（Mac・2026-12-03 オーナー「@freelance__barachan が発信している、インスタを伸ばすためには？を学びたい」）。
//   Claude の作業環境は Instagram につながらない（ログインも渡さない）ので、Mac のこの道具で取り、できたものをチャットに貼ってもらう。
//     captions.md          投稿ごとの日付・形（リール／カルーセル N 枚）・いいね・コメント・説明文の全文（いちばん大事＝教えている中身）
//     sheet-<番号>.jpg     カルーセルと画像の投稿を 1 枚に並べたもの（文字の置き方・1 枚目のつかみを見る）
//     リールはいいねの多い 3 本を mkt:ref と同じ形に分ける（marketing-out/reference/<名前>-reel-N/）
//
//   使い方（Mac）:
//     brew install gallery-dl ffmpeg      （はじめの 1 回）
//     npm run mkt:learn -- https://www.instagram.com/freelance__barachan/ [--count 24]
//   Chrome でログインしている Instagram を使う（ログインの情報は Mac の外に出ない）。1 回に取るのは最近の 24 本まで・ゆっくり取る。
//   出力: marketing-out/reference/<名前>/（終わると Finder で開く）。他人の投稿なので、リポジトリには入れない。学ぶのは考え方だけ。
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { findFfmpeg } from './finish-video.mjs';
import { accountName, groupPosts, captionsMarkdown } from './refAccount.js';

const argv = process.argv.slice(2);
const name = accountName(argv.find((a) => !a.startsWith('--')));
const ci = argv.indexOf('--count');
const count = Math.min(60, Math.max(1, Number(ci >= 0 ? argv[ci + 1] : 24) || 24));
if (!name) { console.error('使い方: npm run mkt:learn -- https://www.instagram.com/<アカウント>/ [--count 24]'); process.exit(1); }
if (spawnSync('gallery-dl', ['--version'], { encoding: 'utf8' }).status !== 0) {
  console.error('gallery-dl が要ります（brew install gallery-dl）。');
  process.exit(1);
}
const ffmpeg = await findFfmpeg();
if (!ffmpeg) { console.error('ffmpeg が見つかりません（brew install ffmpeg）'); process.exit(1); }

const dir = join('marketing-out', 'reference', name);
const raw = join(dir, 'raw');
mkdirSync(raw, { recursive: true });
console.log(`@${name} の最近の ${count} 本を取ります（Chrome のログインを使う・ゆっくり）…`);
const r = spawnSync('gallery-dl', [
  '--cookies-from-browser', 'chrome', '--write-metadata', '--range', `1-${count}`,
  '--sleep', '2-4', '--sleep-request', '3-6', '-D', raw, `https://www.instagram.com/${name}/`,
], { stdio: 'inherit' });
if (r.status !== 0) console.log('（gallery-dl が途中で止まりました。取れた分でまとめます。Chrome で Instagram にログインしているか確かめてください）');

const entries = readdirSync(raw).filter((f) => f.endsWith('.json')).map((j) => {
  try { return { file: j.replace(/\.json$/, ''), meta: JSON.parse(readFileSync(join(raw, j), 'utf8')) }; } catch { return null; }
}).filter((e) => e && existsSync(join(raw, e.file)));
const posts = groupPosts(entries);
if (!posts.length) { console.error('投稿が 1 本も取れませんでした。'); process.exit(1); }
writeFileSync(join(dir, 'captions.md'), captionsMarkdown(name, posts, new Date().toISOString().slice(0, 10)));

// カルーセル・画像 → 1 枚に並べる（5 列・1 枚 360×450）
let sheets = 0;
for (const [i, p] of posts.entries()) {
  const imgs = p.files.filter((f) => !f.video);
  if (!imgs.length) continue;
  const tmp = join(dir, '.tmp'); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
  imgs.forEach((f, k) => spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', join(raw, f.file), join(tmp, `${String(k + 1).padStart(3, '0')}.jpg`)]));
  const cols = Math.min(5, imgs.length); const rows = Math.ceil(imgs.length / cols);
  spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', join(tmp, '%03d.jpg'),
    '-vf', `scale=360:450:force_original_aspect_ratio=decrease,pad=360:450:(ow-iw)/2:(oh-ih)/2:color=white,tile=${cols}x${rows}:padding=6:color=white`,
    '-frames:v', '1', join(dir, `sheet-${String(i + 1).padStart(2, '0')}.jpg`)]);
  rmSync(tmp, { recursive: true, force: true });
  sheets += 1;
}

// リール → いいねの多い 3 本を mkt:ref と同じ形に
const reels = posts.filter((p) => p.kind === 'リール').sort((a, b) => Number(b.likes || 0) - Number(a.likes || 0)).slice(0, 3);
reels.forEach((p, k) => {
  const src = join(raw, p.files[0].file);
  const named = join(raw, `${name}-reel-${k + 1}.mp4`);
  copyFileSync(src, named);
  spawnSync(process.execPath, ['scripts/marketing/ref-video.mjs', named, '--no-open'], { stdio: 'inherit' });
});

console.log(`✓ ${dir}/captions.md（${posts.length} 本の説明文）・sheet-NN.jpg ${sheets} 枚・リール ${reels.length} 本を分けました`);
console.log('  チャットに captions.md の中身と、いいねの多い投稿の sheet を 3〜5 枚貼ってください。');
if (process.platform === 'darwin') spawnSync('open', [dir]);
