#!/usr/bin/env node
// 🎵 動画の下に流す音楽（BGM）を用意する（2026-12-03 オーナー「お金かけてる動画と見られるようにリッチに・音声もレベル高く」）。
//
//   曲の出どころ（上から順に、あるものを使う）:
//     1. marketing-out/music/<動画の名前>.(mp3|wav|m4a|aac)   … その動画だけの曲
//     2. marketing-out/music/<気分>/*.(mp3|wav|m4a|aac)        … 気分（moodOf）のフォルダの曲から、動画の名前で決まった 1 曲
//        （オーナーが使ってよい曲を置く: Artlist・Epidemic Sound など SNS で使える契約の曲、DOVA-SYNDROME などの利用条件を守った曲）
//     3. ElevenLabs の音楽（鍵があるとき・キーチェーン「orime-elevenlabs」）で気分ごとに 1 曲作り、作り置きする
//        （marketing-out/music/gen/<気分>.mp3・有料のプランなら商用で使える＝ElevenLabs の利用規約を確かめてから）
//     4. どれも無ければ、orime のための曲をその場で作曲して使う（bgm-synth.mjs・外の素材なし・権利の心配なし・2026-12-03 オーナー「bgm も入れて欲しい」）
//   作るもの: 動画のフォルダに bgm.wav（動画の長さ・頭 0.8 秒で上がり・最後 1.6 秒で下がる・終わりのカードで少し大きく）。
//   声を重ねる（voice.mjs）ときに bgm.wav があれば、声の下に敷き、声が出ている間は自動で下げる（ダッキング）。
//
//   使い方: npm run mkt:music -- marketing-out/videos/<日付>   （npm run mkt:videos が自動で呼ぶ）
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, basename, extname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { findFfmpeg } from './finish-video.mjs';
import { builtinPath, writeBuiltin } from './bgm-synth.mjs';

export const MUSIC_DIR = process.env.MKT_MUSIC_DIR || join('marketing-out', 'music');
const AUDIO_EXT = new Set(['.mp3', '.wav', '.m4a', '.aac']);

// 気分: 動画ごとの空気。あるあるとクイズは軽く、物語と会話は温かく、もしもは映画のように。
export const MOODS = {
  'ori-tsundoku': 'playful',
  'quiz-book-1': 'playful',
  'line-advisor': 'playful',
  'moshimo-15min': 'cinematic',
  'line-goal': 'cinematic',
};
export const moodOf = (name) => MOODS[name] || 'warm';

// ElevenLabs の音楽に渡す言葉（英語のほうが安定する・歌なし・声の邪魔をしない）
export const MOOD_PROMPTS = {
  warm: 'Warm, intimate lo-fi instrumental for a calm Japanese narration. Soft felt piano, gentle brushed drums, warm upright bass, subtle vinyl texture, 84 BPM. Sparse and unobtrusive, leaves room for a voice. No vocals.',
  playful: 'Light, playful acoustic instrumental with pizzicato strings, soft marimba and a gentle clap groove, 100 BPM. Bright but not loud, leaves room for a voice-over. No vocals.',
  cinematic: 'Understated cinematic instrumental: soft piano motif over warm string pads, slowly building with a gentle pulse, hopeful ending, 76 BPM. Premium documentary feel, leaves room for narration. No vocals.',
};

/** 同じ名前なら、いつも同じ曲を選ぶ（毎回変わらない・動画ごとにばらける） */
export function pickTrack(files, name) {
  const list = [...files].sort();
  if (!list.length) return null;
  const h = parseInt(createHash('sha1').update(String(name)).digest('hex').slice(0, 8), 16);
  return list[h % list.length];
}

const audioIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => AUDIO_EXT.has(extname(f).toLowerCase())).map((f) => join(dir, f)) : []);

/** 置いてある曲から選ぶ（その動画だけの曲 → 気分のフォルダ → 作り置き）。無ければ null */
export function findTrack(name, root = MUSIC_DIR) {
  for (const ext of AUDIO_EXT) { const f = join(root, `${name}${ext}`); if (existsSync(f)) return f; }
  const mood = moodOf(name);
  const own = pickTrack(audioIn(join(root, mood)), name);
  if (own) return own;
  const gen = join(root, 'gen', `${mood}.mp3`);
  return existsSync(gen) ? gen : null;
}

/** 音楽の形を整えるフィルター（ループ済みの入力に）: 大きさをそろえ、頭と終わりをやわらかく、終わりのカードで少し大きく */
export function bgmFilter({ duration, endAt = null, fadeIn = 0.8, fadeOut = 1.6 }) {
  const d = Number(duration);
  const parts = [
    'aresample=48000', 'aformat=channel_layouts=stereo',
    // 声の居場所を空ける: いちばん低い所を切り、声の芯（2〜4 kHz）を少し下げる（声の下でも濁らない）
    'highpass=f=45', 'equalizer=f=300:t=q:w=1:g=-1.5', 'equalizer=f=2800:t=q:w=1.2:g=-4',
    // 声の下に敷く大きさ（−26 LUFS ほど）。最後の仕上げ（−14 LUFS）で全体が上がる
    'loudnorm=I=-26:TP=-4:LRA=11',
    `atrim=0:${d.toFixed(3)}`, 'asetpts=PTS-STARTPTS',
    `afade=t=in:st=0:d=${fadeIn}`,
    `afade=t=out:st=${Math.max(0, d - fadeOut).toFixed(3)}:d=${fadeOut}`,
  ];
  if (Number.isFinite(endAt) && endAt > 0 && endAt < d) parts.push(`volume=enable='gte(t,${endAt.toFixed(3)})':volume=1.6`);
  return parts.join(',');
}

/** sfx.json（render-explainer が書く）から、動画の長さと終わりのカードの時刻を読む */
export function readTiming(dir) {
  try {
    const { duration, cues } = JSON.parse(readFileSync(join(dir, 'sfx.json'), 'utf8'));
    const hit = (cues || []).find((c) => c.role === 'hit');
    return { duration: Number(duration), endAt: hit ? Math.max(0, hit.t - 0.15) : null };
  } catch { return null; }
}

function elevenKey() {
  if (process.env.ELEVENLABS_API_KEY) return process.env.ELEVENLABS_API_KEY;
  if (process.platform !== 'darwin') return null;
  const k = spawnSync('security', ['find-generic-password', '-s', 'orime-elevenlabs', '-w'], { encoding: 'utf8' });
  return k.status === 0 && k.stdout.trim() ? k.stdout.trim() : null;
}

/** ElevenLabs の音楽で、気分ごとに 1 曲（約 60 秒）作り置きする。鍵が無い・失敗したら null（理由だけ知らせる） */
export async function generateMood(mood, root = MUSIC_DIR) {
  const out = join(root, 'gen', `${mood}.mp3`);
  if (existsSync(out)) return out;
  const key = elevenKey();
  if (!key) return null;
  mkdirSync(join(root, 'gen'), { recursive: true });
  const res = await fetch('https://api.elevenlabs.io/v1/music', {
    method: 'POST',
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: MOOD_PROMPTS[mood] || MOOD_PROMPTS.warm, music_length_ms: 60000 }),
  });
  if (!res.ok) {
    let msg = '';
    try { const j = await res.json(); msg = String(j?.detail?.message || j?.detail || j?.message || ''); } catch { /* 本文なし */ }
    console.log(`  （音楽: ElevenLabs で作れませんでした（${res.status}）${msg ? `: ${msg.slice(0, 160)}` : ''}。曲を ${join(root, mood)}/ に置けば、それを使います）`);
    return null;
  }
  writeFileSync(out, Buffer.from(await res.arrayBuffer()));
  writeFileSync(join(root, 'gen', `${mood}.txt`), `${MOOD_PROMPTS[mood]}\n（ElevenLabs の音楽で ${new Date().toISOString().slice(0, 10)} に作った）\n`);
  return out;
}

/** 1 本の動画のフォルダに bgm.wav を作る。曲が無ければ null */
export async function buildBgm(dir, ffmpeg, root = MUSIC_DIR) {
  const timing = readTiming(dir);
  if (!timing?.duration) return null;
  const name = basename(dir);
  const mood = moodOf(name);
  let track = findTrack(name, root) || await generateMood(mood, root);
  if (!track) track = existsSync(builtinPath(root, mood)) ? builtinPath(root, mood) : writeBuiltin(root, mood);
  const out = join(dir, 'bgm.wav');
  // 曲が動画より短ければ繰り返す（-stream_loop）
  const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-stream_loop', '-1', '-i', track,
    '-af', bgmFilter(timing), '-t', timing.duration.toFixed(3), '-ar', '48000', out], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg が失敗しました: ${(r.stderr || '').split('\n').filter(Boolean).slice(-2).join(' / ')}`);
  return { out, track };
}

if (process.argv[1] && process.argv[1].endsWith('music.mjs')) {
  const target = process.argv.slice(2).find((a) => !a.startsWith('--'));
  if (!target) { console.error('使い方: npm run mkt:music -- <動画のフォルダ か 日付のフォルダ>'); process.exit(1); }
  const ffmpeg = await findFfmpeg();
  if (!ffmpeg) { console.error('ffmpeg が見つかりません（mac は brew install ffmpeg）'); process.exit(1); }
  const dirs = existsSync(join(target, 'sfx.json')) ? [target] : readdirSync(target).filter((n) => !n.startsWith('.')).map((n) => join(target, n)).filter((p) => statSync(p).isDirectory());
  let made = 0;
  for (const d of dirs) {
    try {
      const r = await buildBgm(d, ffmpeg);
      if (r) { made += 1; console.log(`  ✓ ${r.out}（${basename(r.track)}）`); }
    } catch (e) { console.log(`  ✗ ${d}: ${e.message}`); }
  }
  if (!made) console.log('（音楽: sfx.json のある動画がありませんでした）');
}
