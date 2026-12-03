#!/usr/bin/env node
// 🔍 参考にしたい動画を、Claude が読める形に分ける（2026-12-01 オーナー「@plainwalk_app の動画の流れも見てほしい」）。
//   Claude は動画をそのまま見られないので、Mac で次の 4 つに分け、画像と文をチャットに貼ってもらう。
//     hook.jpg       最初の 3 秒を 0.2 秒ごと（出だしのつかみ）
//     sheet-NN.jpg   全体を 0.5 秒ごと（長い動画は 80 枚ほどに）・左上から右へ
//     wave.png       音の波形（声・曲・無音の並び）
//     notes.txt      長さ・場面の切り替わり（秒）・声の書き起こし（OpenAI の鍵があれば）
//
//   使い方（Mac）:
//     npm run mkt:ref -- ~/Desktop/plainwalk-1.mp4 [~/Desktop/plainwalk-2.mp4 …]
//     npm run mkt:ref -- https://www.instagram.com/reel/…   （yt-dlp が入っていれば・Chrome のログインを使う）
//   出力: marketing-out/reference/<名前>/（終わると Finder で開く）。他人の動画なので、リポジトリには入れない。
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { findFfmpeg } from './finish-video.mjs';
import { frameStep, parseCuts, shots, fmtTime, transcriptLines } from './refVideo.js';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!args.length) {
  console.error('使い方: npm run mkt:ref -- <動画のファイル か URL> [もう 1 本 …]');
  process.exit(1);
}
const ffmpeg = await findFfmpeg();
if (!ffmpeg) { console.error('ffmpeg が見つかりません（mac は brew install ffmpeg）'); process.exit(1); }

const ff = (a) => spawnSync(ffmpeg, ['-hide_banner', '-y', ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const durationOf = (file) => {
  const m = (ff(['-i', file]).stderr || '').match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
};
const hasAudio = (file) => /Stream #.*Audio/.test(ff(['-i', file]).stderr || '');

let key = process.env.OPENAI_API_KEY || '';
if (!key && process.platform === 'darwin') {
  const k = spawnSync('security', ['find-generic-password', '-s', 'orime-openai-tts', '-w'], { encoding: 'utf8' });
  if (k.status === 0) key = k.stdout.trim();
}

async function transcribe(file, dir) {
  if (!key) return { lines: [], note: '（OpenAI の鍵が無いので、書き起こしは飛ばしました）' };
  const mp3 = join(dir, 'audio.mp3');
  const r = ff(['-i', file, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', mp3]);
  if (r.status !== 0) return { lines: [], note: '（音を取り出せませんでした）' };
  const form = new FormData();
  form.append('file', new Blob([readFileSync(mp3)], { type: 'audio/mpeg' }), 'audio.mp3');
  form.append('model', 'whisper-1');
  form.append('language', 'ja');
  form.append('response_format', 'verbose_json');
  try {
    const res = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form });
    if (!res.ok) return { lines: [], note: `（書き起こしに失敗しました: ${res.status}）` };
    const j = await res.json();
    const lines = transcriptLines(j.segments);
    return { lines, note: lines.length ? '' : '（声は見つかりませんでした＝曲だけか、無音）' };
  } catch (e) {
    return { lines: [], note: `（書き起こしに失敗しました: ${e.message}）` };
  }
}

function fetchUrl(url, dir) {
  const has = spawnSync('yt-dlp', ['--version'], { encoding: 'utf8' }).status === 0;
  if (!has) {
    console.error('URL から取るには yt-dlp が要ります（brew install yt-dlp）。iPhone の画面収録で撮った動画のファイルでも分けられます。');
    return null;
  }
  // 説明文（キャプション）も取る＝notes.txt に入れる（2026-12-03）
  const r = spawnSync('yt-dlp', ['--cookies-from-browser', 'chrome', '-f', 'mp4/best', '--write-description', '-o', join(dir, 'source.%(ext)s'), url], { stdio: 'inherit' });
  if (r.status !== 0) return null;
  const f = readdirSync(dir).find((n) => n.startsWith('source.'));
  return f ? join(dir, f) : null;
}

const done = [];
for (const [i, arg] of args.entries()) {
  const isUrl = /^https?:\/\//.test(arg);
  // URL は投稿の ID でフォルダを分ける（前の回の分を上書きしない・2026-12-03）
  const urlId = isUrl ? (arg.match(/\/(?:reel|reels|p|video|status)\/([\w-]+)/) || [])[1] : null;
  const name = isUrl ? (urlId ? `url-${urlId}` : `url-${i + 1}`) : basename(arg, extname(arg)).replace(/[^\w\-ぁ-んァ-ヶ一-龠]+/g, '_').slice(0, 40) || `video-${i + 1}`;
  const dir = join('marketing-out', 'reference', name);
  mkdirSync(dir, { recursive: true });
  const file = isUrl ? fetchUrl(arg, dir) : resolve(arg);
  if (!file || !existsSync(file)) { console.error(`✗ ${arg}: 動画が見つかりません`); continue; }

  const duration = durationOf(file);
  const step = frameStep(duration);
  // 最初の 3 秒（0.2 秒ごと・5×3）
  ff(['-t', '3', '-i', file, '-vf', 'fps=5,scale=216:-2,tile=5x3:padding=4:color=white', '-frames:v', '1', '-q:v', '3', join(dir, 'hook.jpg')]);
  // 全体（step 秒ごと・5×4 で 1 枚に 20 コマ）
  ff(['-i', file, '-vf', `fps=1/${step},scale=216:-2,tile=5x4:padding=4:color=white`, '-q:v', '3', join(dir, 'sheet-%02d.jpg')]);
  // 場面の切り替わり
  const cuts = parseCuts(ff(['-i', file, '-vf', "select='gt(scene,0.3)',showinfo", '-an', '-f', 'null', '-']).stderr);
  const list = shots(cuts, duration);
  // 音
  const audio = hasAudio(file);
  if (audio) ff(['-i', file, '-filter_complex', 'showwavespic=s=1600x240:colors=#333333', '-frames:v', '1', join(dir, 'wave.png')]);
  const tr = audio ? await transcribe(file, dir) : { lines: [], note: '（音が入っていません）' };

  const sheets = readdirSync(dir).filter((n) => /^sheet-\d+\.jpg$/.test(n)).sort();
  const notes = [
    `動画: ${basename(file)}`,
    `長さ: ${duration.toFixed(1)} 秒`,
    '',
    '■ 画像の読み方',
    'hook.jpg … 最初の 3 秒を 0.2 秒ごと（左上 0:00.0 から右へ、5 コマで 1 秒）',
    ...sheets.map((s, k) => `${s} … ${fmtTime(k * 20 * step)} から ${step} 秒ごとに 20 コマ（左上から右へ）`),
    audio ? 'wave.png … 音の波形（左が 0 秒・右が最後）' : '（音なし）',
    '',
    `■ 場面の切り替わり（${list.length} 場面・平均 ${list.length ? (duration / list.length).toFixed(1) : '-'} 秒）`,
    ...list.map((s) => `${fmtTime(s.from)}–${fmtTime(s.to)}  ${s.sec.toFixed(1)} 秒`),
    '',
    '■ 声の書き起こし',
    ...(tr.lines.length ? tr.lines : [tr.note]),
    ...(existsSync(join(dir, 'source.description')) ? ['', '■ 投稿の説明文', readFileSync(join(dir, 'source.description'), 'utf8').trim()] : []),
  ].join('\n');
  writeFileSync(join(dir, 'notes.txt'), notes + '\n');
  console.log(`✓ ${dir}  （画像 ${sheets.length + 1 + (audio ? 1 : 0)} 枚・場面 ${list.length}）`);
  done.push(dir);
}

if (done.length) {
  console.log('\nチャットに貼るもの: 各フォルダの hook.jpg・sheet-*.jpg・wave.png（画像）と notes.txt の中身（文）');
  if (process.platform === 'darwin' && !process.argv.includes('--no-open')) for (const d of done) spawnSync('open', [d]);
}
