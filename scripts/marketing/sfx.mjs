#!/usr/bin/env node
// 🔔 動画に小さな効果音を入れる（2026-12-01 オーナー「SNS 投稿の動画で Earshot などを使いたい」）。
//   音は Earshot（github.com/Leonxlnx/earshot・MIT・作った音は商用もクレジットなしで使える・録音から作った音は CC0）の
//   「calm」（文字が主役の動画向け・やわらかい手ざわりの音・鐘は 1 回）。置き場所は sfxCues.js。
//
//   はじめの 1 回（Mac・3〜5 分・約 350 MB）:
//     npm run mkt:sfx -- --setup        → marketing-out/earshot/ に Python の箱を作って Earshot を入れる（決まった版）
//   そのあと（npm run mkt:videos が自動で呼ぶ・手でも）:
//     npm run mkt:sfx -- marketing-out/videos/<日付>          → sfx.json がある動画ごとに sfx.wav を作る
//   声を重ねる（voice.mjs）ときに sfx.wav があれば一緒に混ぜる（声の下・音の大きさの仕上げは声と一緒）。
//   Earshot が無ければ何もしない（動画は今までどおり声だけ）。
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { findFfmpeg } from './finish-video.mjs';
import { placeCues } from './sfxCues.js';

export const EARSHOT_REPO = 'https://github.com/Leonxlnx/earshot';
export const EARSHOT_COMMIT = '7a7f7c5c70d4a763a1eca4b3666af7c77e313f97'; // 2026-12-01 に読んで確かめた版（勝手に新しい版を入れない）
const HOME = join('marketing-out', 'earshot');
const VENV = join(HOME, 'venv');
const KIT_DIR = join(HOME, 'kit');

export function findEarshot() {
  const cands = [process.env.EARSHOT_BIN, join(VENV, 'bin', 'earshot'), join(VENV, 'Scripts', 'earshot.exe'), 'earshot'].filter(Boolean);
  for (const bin of cands) {
    const r = spawnSync(bin, ['--version'], { encoding: 'utf8' });
    if (r.status === 0) return bin;
  }
  return null;
}

function setup() {
  mkdirSync(HOME, { recursive: true });
  const py = ['python3', 'python'].find((p) => spawnSync(p, ['--version']).status === 0);
  if (!py) { console.error('Python 3 が見つかりません（Mac は brew install python）'); process.exit(1); }
  if (!existsSync(VENV)) {
    const v = spawnSync(py, ['-m', 'venv', VENV], { stdio: 'inherit' });
    if (v.status !== 0) process.exit(1);
  }
  const pip = join(VENV, 'bin', 'pip');
  const r = spawnSync(pip, ['install', '-q', `earshot @ git+${EARSHOT_REPO}@${EARSHOT_COMMIT}`], { stdio: 'inherit' });
  if (r.status !== 0) { console.error('Earshot を入れられませんでした'); process.exit(1); }
  console.log(`✓ Earshot を入れました（${VENV}）。次から npm run mkt:videos で効果音も入ります。`);
}

/** calm の音を作り置き（1 回だけ・kit.lock.json があれば作らない） */
export function ensureKit(bin) {
  const lockPath = join(KIT_DIR, 'out', 'kit.lock.json');
  if (existsSync(lockPath)) return lockPath;
  mkdirSync(KIT_DIR, { recursive: true });
  const a = spawnSync(bin, ['kit', 'init', '--preset', 'calm', '-o', join(KIT_DIR, 'kit.json')], { encoding: 'utf8' });
  if (a.status !== 0) throw new Error(`earshot kit init に失敗しました: ${(a.stderr || '').trim().split('\n').pop()}`);
  const b = spawnSync(bin, ['kit', 'render', join(KIT_DIR, 'kit.json'), '--out', join(KIT_DIR, 'out')], { encoding: 'utf8' });
  if (b.status !== 0 || !existsSync(lockPath)) throw new Error(`earshot kit render に失敗しました: ${(b.stderr || '').trim().split('\n').pop()}`);
  return lockPath;
}

/** 1 本の動画のフォルダに sfx.wav を作る（sfx.json が無ければ何もしない） */
export function buildSfxTrack(dir, lockPath, ffmpeg) {
  const spec = join(dir, 'sfx.json');
  if (!existsSync(spec)) return null;
  const { duration, cues } = JSON.parse(readFileSync(spec, 'utf8'));
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  const placed = placeCues(cues || [], lock);
  if (!placed.length) return null;
  const kitOut = resolve(lockPath, '..');
  const args = ['-hide_banner', '-loglevel', 'error', '-y'];
  for (const p of placed) args.push('-i', join(kitOut, p.file));
  const parts = placed.map((p, i) => `[${i}:a]aresample=48000,aformat=channel_layouts=stereo,volume=${p.gainDb}dB,adelay=${p.startMs}|${p.startMs}[s${i}]`);
  const filter = `${parts.join(';')};${placed.map((_, i) => `[s${i}]`).join('')}amix=inputs=${placed.length}:normalize=0,apad,atrim=0:${Number(duration).toFixed(3)}[out]`;
  const out = join(dir, 'sfx.wav');
  const r = spawnSync(ffmpeg, [...args, '-filter_complex', filter, '-map', '[out]', '-ar', '48000', out], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg が失敗しました: ${(r.stderr || '').split('\n').filter(Boolean).slice(-2).join(' / ')}`);
  return { out, count: placed.length };
}

if (process.argv[1] && process.argv[1].endsWith('sfx.mjs')) {
  const args = process.argv.slice(2);
  if (args.includes('--setup')) { setup(); process.exit(0); }
  const target = args.find((a) => !a.startsWith('--'));
  if (!target) { console.error('使い方: npm run mkt:sfx -- --setup ／ npm run mkt:sfx -- <動画のフォルダ か 日付のフォルダ>'); process.exit(1); }
  const bin = findEarshot();
  if (!bin) { console.log('（効果音: Earshot がまだ入っていないので飛ばします。入れるときは npm run mkt:sfx -- --setup）'); process.exit(0); }
  const ffmpeg = await findFfmpeg();
  if (!ffmpeg) { console.error('ffmpeg が見つかりません（mac は brew install ffmpeg）'); process.exit(1); }
  const lockPath = ensureKit(bin);
  const dirs = existsSync(join(target, 'sfx.json')) ? [target] : readdirSync(target).map((n) => join(target, n)).filter((p) => statSync(p).isDirectory());
  console.log('効果音: Earshot（calm）');
  for (const d of dirs) {
    try {
      const r = buildSfxTrack(d, lockPath, ffmpeg);
      if (r) console.log(`  ✓ ${r.out}（${r.count} 個）`);
    } catch (e) { console.log(`  ✗ ${d}: ${e.message}`); }
  }
}
