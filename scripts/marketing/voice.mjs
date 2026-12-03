#!/usr/bin/env node
// 🎙 縦動画に声（ナレーション）を重ねる（2026-11-22 オーナー「音声も簡単に入るような仕組み・落ち着いた男性の声で」）。
//
// 使い方（動画を作ったあと）:
//   npm run mkt:voice -- marketing-out/videos/2026-11-22/shelf-scan        → 1 本
//   npm run mkt:voice -- marketing-out/videos/2026-11-22                   → その日の全部
//   npm run mkt:voice -- <フォルダ> --engine say                           → Mac の声で試す（鍵なし・声は機械っぽい）
// 読む文: そのフォルダの captions.srt（字幕と同じ文・同じ時刻）。画面の動画（mkt:record）は最初に題も読む（meta.json の title）。
// 声の作り方（engine）:
//   openai（既定・OPENAI_API_KEY があるとき。Mac のキーチェーンに「orime-openai-tts」で入れておけば、そこから読む）… gpt-4o-mini-tts・声 onyx（MKT_VOICE で替えられる・ash も落ち着いた男性）。
//                                              話し方は voiceCache.mjs の DEFAULT_STYLE（隣の人に話すように・MKT_VOICE_STYLE で替えられる）。
// 2026-12-01（オーナー「音声のスピードや声のトーンが途中で変わる・統一させたい・AI 感を消したい」）:
//   - 1 本の動画の文は、まとめて 1 回で読ませて、文の間の無音で切り分ける（voiceTake.js）＝途中で声の調子が変わらない。
//     切り分けられないときだけ 1 回読み直し、それでもだめなら今までどおり文ごとに作る（そのときは知らせる）。
//   - 声は wav で受け取る（mp3 を 2 回かけ直すと、こもった機械の音になる）。速さは 1 本の声にまとめてかける。
//   - 仕上げで、声の低い所を少し足し、サ行の刺さりを抑え、ごく小さな部屋の空気の音を敷く（無音の所が「デジタルの無音」にならない）。
//   - npm run mkt:voice -- --audition … 同じ 2 文を声の種類ごとに読ませて、聞き比べる（marketing-out/voice-audition/）。
//   say（macOS）… 鍵が無いときの試し用（MKT_SAY_VOICE・既定 Reed の日本語）。
//   tone … 声の代わりに小さな音（時刻と重ね方の確かめ用・どの端末でも）。
// 出力: 同じフォルダに final-voice.mp4（映像はそのまま・声だけ重ねる）と voice/ の 1 文ずつの音。
// 鍵はファイルに書かない（シェルの環境変数で渡す）。読みは「orime」→「オリメ」に直してから送る。

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { spawnSync } from 'node:child_process';
import { findFfmpeg } from './finish-video.mjs';
import { createHash } from 'node:crypto';
import { spokenText, clipPath, keyOf, readIndex, writeIndex, CACHE_DIR, sayVoice, voiceSpeed, speedKey, spedPath, voiceStyle, voiceId, takeDir, DEFAULT_STYLE, elevenVoice, elevenModel } from './voiceCache.mjs';
import { takeInput, speechWeight, parseSilences, splitTake } from './voiceTake.js';

export { DEFAULT_STYLE };

// SRT → [{ start, end, text }]（秒）
export function parseSrt(src) {
  const toSec = (t) => { const [h, m, rest] = t.split(':'); const [s, ms] = rest.split(','); return (+h) * 3600 + (+m) * 60 + (+s) + (+ms) / 1000; };
  return String(src || '').replace(/\r/g, '').split(/\n\n+/).map((block) => {
    const lines = block.trim().split('\n');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) return null;
    const [a, b] = lines[i].split('-->').map((x) => x.trim());
    return { start: toSec(a), end: toSec(b), text: lines.slice(i + 1).join('') };
  }).filter((c) => c && c.text.trim());
}

export { spokenText };

// 読む順の文（題＋字幕）
export function narrationCues(dir) {
  const cues = parseSrt(readFileSync(join(dir, 'captions.srt'), 'utf8')).map((c) => ({ ...c, text: spokenText(c.text) }));
  const metaPath = join(dir, 'meta.json');
  if (existsSync(metaPath)) {
    const meta = JSON.parse(readFileSync(metaPath, 'utf8'));
    if (meta.title && !meta.plain) cues.unshift({ start: 0.3, end: Math.max(0.3, (cues[0]?.start ?? 3) - 0.1), text: spokenText(meta.title) });
    // 終わりのカードの 1 行（録画の時刻 → 仕上げた動画の時刻＝頭の読み込み中を切った分を引く）
    if (meta.endAt != null && meta.endLine) cues.push({ start: Math.max(0, meta.endAt - (meta.trimStart || 0) + 0.3), end: Infinity, text: spokenText(meta.endLine) });
  }
  return cues;
}

async function synthOpenai(text, file, { voice = process.env.MKT_VOICE || 'onyx', format = 'mp3' } = {}) {
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice, input: text, instructions: voiceStyle(), response_format: format }),
  });
  if (!res.ok) {
    // 理由だけを出す（鍵の文字は出さない）
    let code = ''; let msg = '';
    try { const j = await res.json(); code = j?.error?.code || j?.error?.type || ''; msg = String(j?.error?.message || ''); } catch { /* 本文なし */ }
    const hint = /insufficient permissions|Missing scopes/i.test(msg) ? '鍵の権限が足りません（OpenAI の API keys で、この鍵の Permissions を All にするか、Model capabilities を Request に）'
      : res.status === 401 ? '鍵が違います（貼り間違い・取り消した鍵）。鍵を作り直して、キーチェーンに入れ直す'
        : res.status === 429 ? '残高か上限に届きました（OpenAI の Billing・Limits を確かめる）'
          : '';
    throw new Error(`読み上げに失敗しました（${res.status}${code ? ` ${code}` : ''}）${hint ? `: ${hint}` : ''}${msg ? `\n  OpenAI の文: ${msg.replace(/sk-[\w-]+(\*+[\w-]*)?/g, '（鍵）')}` : ''}`);
  }
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

// 🎙 ElevenLabs（2026-12-03 オーナー「音声もレベル高く」）: 日本語の自然さと声の質が高い。鍵はキーチェーン「orime-elevenlabs」、
//   声は Voice Library で選んだ声の ID をキーチェーン「orime-elevenlabs-voice」か MKT_ELEVEN_VOICE に。
//   落ち着いた声に寄せる（stability 高め・style 低め）。mp3（44.1 kHz・192 kbps）で受け取り、ffmpeg で wav にする。
export const ELEVEN_SETTINGS = { stability: 0.55, similarity_boost: 0.8, style: 0.12, use_speaker_boost: true };
async function synthEleven(text, file) {
  if (!elevenVoice()) throw new Error('ElevenLabs の声の ID がありません（キーチェーン「orime-elevenlabs-voice」か MKT_ELEVEN_VOICE）');
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(elevenVoice())}?output_format=mp3_44100_192`, {
    method: 'POST',
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, model_id: elevenModel(), voice_settings: ELEVEN_SETTINGS }),
  });
  if (!res.ok) {
    let msg = '';
    try { const j = await res.json(); msg = String(j?.detail?.message || j?.detail?.status || j?.detail || ''); } catch { /* 本文なし */ }
    const hint = res.status === 401 ? '鍵が違います（キーチェーンに入れ直す）'
      : res.status === 404 ? '声の ID が見つかりません（Voice Library で「My Voices」に足してから、その ID を）'
        : res.status === 422 && /output_format|tier|subscription/i.test(msg) ? '今のプランでは 192 kbps が使えません（Creator 以上）'
          : res.status === 429 ? '文字数の上限か、同時に頼める数に届きました' : '';
    throw new Error(`ElevenLabs の読み上げに失敗しました（${res.status}）${hint ? `: ${hint}` : ''}${msg ? `\n  ElevenLabs の文: ${msg.slice(0, 200)}` : ''}`);
  }
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

function synthSay(text, file) {
  const aiff = file.replace(/\.mp3$/, '.aiff');
  const r = spawnSync('say', ['-v', sayVoice(), '-r', '165', '-o', aiff, text], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('say が使えません（macOS だけ）');
  return aiff;
}

function synthTone(bin, text, file) {
  const sec = Math.max(0.6, Math.min(4, text.length * 0.12));
  const r = spawnSync(bin, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${sec}`, '-af', 'volume=0.2', file], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('ffmpeg で音を作れませんでした');
  return file;
}

// 長さ（秒）。ffprobe が無い端末（npm の ffmpeg-static だけ）でも動くよう、ffmpeg の表示から読む。
function duration(bin, file) {
  const r = spawnSync(bin, ['-hide_banner', '-i', file], { encoding: 'utf8' });
  const m = String(r.stderr || '').match(/Duration: (\d+):(\d+):([\d.]+)/);
  return m ? (+m[1]) * 3600 + (+m[2]) * 60 + (+m[3]) : 0;
}

// 1 文の声。作り置き（voice-cache）があればそれを使い、無ければ作って作り置きにも入れる（openai のときだけ）。
export async function synth(text, engine, bin, fallbackFile) {
  const spoken = spokenText(text);
  if (engine === 'openai' || engine === 'say' || engine === 'elevenlabs') {
    const file = clipPath(spoken);
    const idx = readIndex();
    if (!existsSync(file)) {
      mkdirSync(CACHE_DIR, { recursive: true });
      if (engine === 'openai') await synthOpenai(spoken, file);
      else if (engine === 'elevenlabs') await synthEleven(spoken, file);
      else {
        const aiff = synthSay(spoken, file);
        const r = spawnSync(bin, ['-hide_banner', '-loglevel', 'error', '-y', '-i', aiff, '-c:a', 'libmp3lame', '-b:a', '128k', file], { encoding: 'utf8' });
        if (r.status !== 0) throw new Error('say の声を mp3 にできませんでした');
      }
    }
    const k = keyOf(spoken);
    const baseLen = idx[k]?.len || duration(bin, file);
    if (!idx[k]) idx[k] = { text: spoken, len: baseLen };
    let out = file; let len = baseLen;
    if (voiceSpeed() !== 1) {
      out = spedPath(spoken);
      if (!existsSync(out)) {
        const r = spawnSync(bin, ['-hide_banner', '-loglevel', 'error', '-y', '-i', file, '-filter:a', `atempo=${voiceSpeed()}`, '-c:a', 'libmp3lame', '-b:a', '128k', out], { encoding: 'utf8' });
        if (r.status !== 0) throw new Error('声の速さを変えられませんでした');
      }
      len = idx[k][speedKey()] || duration(bin, out);
      idx[k][speedKey()] = len;
    }
    writeIndex(idx);
    return { file: out, len };
  }
  const file = engine === 'tone' ? synthTone(bin, spoken, fallbackFile) : synthSay(spoken, fallbackFile);
  return { file, len: duration(bin, file) };
}

// 音の大きさ（SNS の基準）: Instagram・TikTok・YouTube の縦の動画はおよそ −14 LUFS に合わせて流す。
export const LOUD = 'I=-14:TP=-1.5:LRA=11';
/** ffmpeg の loudnorm（print_format=json）の出力から、測った値を拾う。読めなければ null。 */
export function parseLoudnorm(stderr) {
  const m = String(stderr || '').match(/\{[^{}]*"input_i"[^{}]*\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]);
    const v = (k) => Number(j[k]);
    if (![v('input_i'), v('input_tp'), v('input_lra'), v('input_thresh')].every(Number.isFinite)) return null;
    return { i: v('input_i'), tp: v('input_tp'), lra: v('input_lra'), thresh: v('input_thresh'), offset: Number.isFinite(v('target_offset')) ? v('target_offset') : 0 };
  } catch { return null; }
}
/** 仕上げの音のフィルター。測れたら 2 回目の loudnorm（linear）・測れなければ 1 回の loudnorm。最後に上限で抑える。 */
export function masterFilter(m) {
  const norm = m
    ? `loudnorm=${LOUD}:measured_I=${m.i}:measured_TP=${m.tp}:measured_LRA=${m.lra}:measured_thresh=${m.thresh}:offset=${m.offset}:linear=true`
    : `loudnorm=${LOUD}`;
  // 声だけ（モノラル）も効果音つき（ステレオ）も、ステレオにそろえてから抑える（ffmpeg 6 の alimiter が 192 kHz で音の並びを決められず止まった）
  return `${norm},aformat=channel_layouts=stereo,aresample=192000,alimiter=limit=0.83:attack=1:release=50:level=false,aresample=48000`;
}


// ── 1 本の動画を 1 回で読む（2026-12-01） ──────────────────────────────
const SILENCE = 'silencedetect=noise=-38dB:d=0.12';

function ff(bin, args) {
  const r = spawnSync(bin, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg が失敗しました: ${(r.stderr || '').split('\n').filter(Boolean).slice(-2).join(' / ')}`);
}

async function readWhole(input, engine, bin, raw) {
  if (engine === 'openai') { await synthOpenai(input, raw, { format: 'wav' }); return; }
  if (engine === 'elevenlabs') { const mp3 = raw.replace(/\.wav$/, '.mp3'); await synthEleven(input, mp3); ff(bin, ['-i', mp3, '-ar', '48000', '-ac', '1', raw]); return; }
  const aiff = raw.replace(/\.wav$/, '.aiff');
  const r = spawnSync('say', ['-v', sayVoice(), '-r', '165', '-o', aiff, input.replace(/\n+/g, ' ')], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('say が使えません（macOS だけ）');
  ff(bin, ['-i', aiff, raw]);
}

/**
 * 動画 1 本（scope＝動画の名前）の文を 1 回で読んだ声を用意し、文ごとに切り分けた [{ text, file, len }] を返す。
 * 同じ文の並びで作ったものがあれば作り直さない。切り分けられなければ null（呼んだ側が文ごとに作る）。
 */
export async function ensureTake(scope, texts, engine, bin) {
  if (engine !== 'openai' && engine !== 'say' && engine !== 'elevenlabs') return null;
  const spoken = texts.map(spokenText).filter(Boolean);
  if (!spoken.length) return null;
  const key = createHash('sha1').update([voiceId(), voiceSpeed(), ...spoken].join('\u0001')).digest('hex').slice(0, 16);
  const idx = readIndex();
  const have = idx.takes?.[scope];
  if (have?.key === key && have.segs?.every((sg) => existsSync(sg.file))) return have.segs;
  const dir = takeDir(scope);
  mkdirSync(dir, { recursive: true });
  const weights = spoken.map(speechWeight);
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    const raw = join(dir, `${key}-raw${attempt}.wav`);
    if (!existsSync(raw)) await readWhole(takeInput(spoken), engine, bin, raw);
    // 速さは 1 本にまとめてかける（文ごとにかけない＝速さがそろう）。音の高さは変えない。
    const sped = join(dir, `${key}-take${attempt}.wav`);
    ff(bin, ['-i', raw, '-af', `atempo=${voiceSpeed()}`, '-ar', '48000', '-ac', '1', sped]);
    const total = duration(bin, sped);
    const det = spawnSync(bin, ['-hide_banner', '-i', sped, '-af', SILENCE, '-f', 'null', '-'], { encoding: 'utf8' });
    const segs = splitTake({ silences: parseSilences(det.stderr, total), total, weights });
    if (!segs) { console.log(`  （${scope}: 1 回で読んだ声を文ごとに切り分けられませんでした${attempt === 1 ? '。もう 1 回読ませます' : ''}）`); continue; }
    const out = segs.map((sg, i) => {
      const file = join(dir, `${key}-${String(i + 1).padStart(2, '0')}.wav`);
      const len = sg.end - sg.start;
      // 切れ目に小さなフェード（ぷつっという音を出さない）
      ff(bin, ['-i', sped, '-af', `atrim=start=${sg.start}:end=${sg.end},asetpts=PTS-STARTPTS,afade=t=in:d=0.012,afade=t=out:st=${Math.max(0, len - 0.02).toFixed(3)}:d=0.02`, file]);
      return { text: spoken[i], file, len: Math.round(len * 1000) / 1000 };
    });
    const next = readIndex();
    next.takes = { ...(next.takes || {}), [scope]: { key, segs: out } };
    writeIndex(next);
    return out;
  }
  return null;
}

/** 声の種類を聞き比べる（同じ 2 文・いまの話し方の指示で） */
async function audition(bin) {
  const voices = (process.env.MKT_AUDITION_VOICES || 'onyx,ash,echo,sage,verse,ballad,cedar,marin').split(',').map((v) => v.trim()).filter(Boolean);
  const text = takeInput([
    spokenText('読んだ本、閉じたら終わってない？'),
    spokenText('orime は、読んだ本のメモから答えてくれる読書アプリ。'),
    spokenText('今日の一行が、いつかの答えになる。'),
  ]);
  const dir = join('marketing-out', 'voice-audition');
  mkdirSync(dir, { recursive: true });
  for (const v of voices) {
    const raw = join(dir, `${v}-raw.wav`);
    try {
      await synthOpenai(text, raw, { voice: v, format: 'wav' });
      const out = join(dir, `${v}.m4a`);
      ff(bin, ['-i', raw, '-af', `atempo=${voiceSpeed()},loudnorm=I=-16:TP=-1.5`, '-c:a', 'aac', '-b:a', '160k', out]);
      console.log(`  ✓ ${out}`);
    } catch (e) { console.log(`  ✗ ${v}: ${e.message.split('\n')[0]}`); }
  }
  console.log(`聞き比べ: ${dir}（Finder で開いて、スペースキーで再生）。気に入った声は MKT_VOICE=<名前> で。`);
}

// 声の色（2026-12-01）: 低い所を少し足して薄さを消し、サ行の刺さりを抑える。最後に小さく圧縮して大きさをそろえる。
export const VOICE_COLOR = 'highpass=f=70,equalizer=f=190:t=q:w=1.1:g=1.8,equalizer=f=3200:t=q:w=1.5:g=-1.2,deesser=i=0.35';
// 部屋の空気（ごく小さなピンクノイズ・声のない所が真っ無音にならない）。−62 dBFS ほど。
export const roomTone = (sec) => `anoisesrc=color=pink:amplitude=0.0012:duration=${Number(sec).toFixed(3)}:sample_rate=48000,lowpass=f=2600,highpass=f=120,aformat=channel_layouts=stereo`;

// 声の色（2026-12-03 足した）: 上のほうの「空気」を少し足して、こもりを消す（高級なマイクで録った声に近づける）
export const VOICE_AIR = 'equalizer=f=5200:t=q:w=1.4:g=1.0,treble=g=1.6:f=10000';

/**
 * 声・効果音・音楽・部屋の空気を混ぜるフィルター（2026-12-03 オーナー「音声もレベル高く」）。
 *   入力の並び: 0＝映像・1〜nClips＝声の文・続けて 効果音（あれば）・音楽（あれば）。
 *   音楽は声が出ている間だけ自動で下げる（声を鍵にした sidechaincompress・下げ始め 15ms・戻り 450ms）＝声がいつも聞き取れる。
 */
export function mixGraph({ delays, nClips, hasSfx = false, hasBgm = false, vlen = 60 }) {
  const voice = `${delays.join(';')};${Array.from({ length: nClips }, (_, i) => `[a${i}]`).join('')}amix=inputs=${nClips}:normalize=0,${VOICE_COLOR},${VOICE_AIR},acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120:makeup=2,aresample=48000,aformat=channel_layouts=stereo`;
  const sfxIn = nClips + 1;
  const bgmIn = nClips + 1 + (hasSfx ? 1 : 0);
  const parts = [hasBgm ? `${voice},asplit=2[v][vk]` : `${voice}[v]`, `${roomTone(vlen)}[r]`];
  const mix = ['[v]'];
  if (hasSfx) { parts.push(`[${sfxIn}:a]aresample=48000,aformat=channel_layouts=stereo[s]`); mix.push('[s]'); }
  if (hasBgm) {
    parts.push(`[${bgmIn}:a]aresample=48000,aformat=channel_layouts=stereo[b]`);
    parts.push('[b][vk]sidechaincompress=threshold=0.025:ratio=6:attack=15:release=450:makeup=1[bd]');
    mix.push('[bd]');
  }
  mix.push('[r]');
  // 音楽があると声より長く鳴る（終わりのカードまで）ので、いちばん長いものに合わせ、動画の長さで切る
  parts.push(`${mix.join('')}amix=inputs=${mix.length}:normalize=0:duration=${hasBgm ? 'longest' : 'first'}${hasBgm ? `,atrim=0:${Number(vlen).toFixed(3)}` : ''}[aout]`);
  return parts.join(';');
}

export async function voiceOne(dir, engine, bin) {
  const video = join(dir, 'final.mp4');
  if (!existsSync(video) || !existsSync(join(dir, 'captions.srt'))) { console.log(`  – ${basename(dir)}: final.mp4 か captions.srt が無いので飛ばします`); return; }
  const cues = narrationCues(dir);
  const vdir = join(dir, 'voice');
  mkdirSync(vdir, { recursive: true });
  const clips = [];
  // まず 1 本を 1 回で読んだ声（同じ調子の声）。用意できなければ、文ごとに作る（調子が少し揺れる）。
  let take = null;
  try { take = await ensureTake(basename(dir), cues.map((c) => c.text), engine, bin); } catch (e) { console.log(`  （${basename(dir)}: ${e.message.split('\n')[0]}）`); }
  if (!take && (engine === 'openai' || engine === 'say' || engine === 'elevenlabs')) console.log(`  ⚠ ${basename(dir)}: 声を文ごとに作ります（途中で声の調子が少し変わることがあります）。もう一度 npm run mkt:voice で 1 回読みを試せます。`);
  const spokenCues = cues.map((c) => spokenText(c.text)).filter(Boolean);
  for (const [i, c] of cues.entries()) {
    const seg = take && take.length === spokenCues.length ? take[i] : null;
    const { file, len } = seg || await synth(c.text, engine, bin, join(vdir, `${String(i + 1).padStart(2, '0')}.mp3`));
    const room = (cues[i + 1]?.start ?? Infinity) - c.start;
    if (len > room + 0.2) console.log(`  ⚠ ${basename(dir)} の ${i + 1} 番目「${c.text}」は ${len.toFixed(1)} 秒で、次の文まで ${room.toFixed(1)} 秒。台本の hold を足すか、文を短く。`);
    clips.push({ file, at: c.start });
  }
  const args = ['-hide_banner', '-loglevel', 'error', '-y', '-i', video];
  for (const c of clips) args.push('-i', c.file);
  const delays = clips.map((c, i) => `[${i + 1}:a]aresample=48000,aformat=channel_layouts=mono,adelay=${Math.round(c.at * 1000)}|${Math.round(c.at * 1000)}[a${i}]`);
  // 2026-12-01 音の大きさを SNS の基準にそろえる（lemo-opuscar の core/render/mux.sh・MIT の考え方）:
  //   ① 声を重ねる → ② 大きさを測る → ③ 測った値で −14 LUFS・最大 −1.5 dBTP に合わせ、上限を超えないように抑える。
  const mixed = join(vdir, 'mixed.wav');
  // 効果音（sfx.mjs が作った sfx.wav）と音楽（music.mjs が作った bgm.wav）があれば、声を整えたあとに下に混ぜる
  const sfx = join(dir, 'sfx.wav');
  const hasSfx = existsSync(sfx);
  if (hasSfx) args.push('-i', sfx);
  const bgm = join(dir, 'bgm.wav');
  const hasBgm = existsSync(bgm);
  if (hasBgm) args.push('-i', bgm);
  const vlen = duration(bin, video);
  const filter = mixGraph({ delays, nClips: clips.length, hasSfx, hasBgm, vlen: vlen || 60 });
  const m = spawnSync(bin, [...args, '-filter_complex', filter, '-map', '[aout]', '-ar', '48000', mixed], { encoding: 'utf8' });
  if (m.status !== 0) throw new Error(`ffmpeg が失敗しました: ${(m.stderr || '').split('\n').filter(Boolean).slice(-2).join(' / ')}`);
  const measured = parseLoudnorm(spawnSync(bin, ['-hide_banner', '-i', mixed, '-af', `loudnorm=${LOUD}:print_format=json`, '-f', 'null', '-'], { encoding: 'utf8' }).stderr);
  const out = join(dir, 'final-voice.mp4');
  const r = spawnSync(bin, ['-hide_banner', '-loglevel', 'error', '-y', '-i', video, '-i', mixed,
    '-filter_complex', `[1:a]${masterFilter(measured)},apad[aout]`, '-map', '0:v', '-map', '[aout]', '-shortest',
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', out], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg が失敗しました: ${(r.stderr || '').split('\n').filter(Boolean).slice(-2).join(' / ')}`);
  console.log(`  ✓ ${out}（文 ${clips.length}${hasSfx ? '・効果音あり' : ''}${hasBgm ? '・音楽あり' : ''}）`);
}

if (process.argv[1] && process.argv[1].endsWith('voice.mjs')) {
  const args = process.argv.slice(2);
  const ei = args.indexOf('--engine');
  // 鍵: 環境変数か、Mac のキーチェーン（security add-generic-password -a orime -s orime-openai-tts -w で入れる・画面には出さない）
  // 声を --engine で say / tone に決めたときは、鍵を見に行かない
  const asked = ei >= 0 ? args[ei + 1] : null;
  if ((!asked || asked === 'openai') && !process.env.OPENAI_API_KEY && process.platform === 'darwin') {
    const k = spawnSync('security', ['find-generic-password', '-s', 'orime-openai-tts', '-w'], { encoding: 'utf8' });
    if (k.status === 0 && k.stdout.trim()) process.env.OPENAI_API_KEY = k.stdout.trim();
  }
  // ElevenLabs（--engine elevenlabs・鍵と声の ID はキーチェーンから）
  if ((asked === 'elevenlabs' || process.env.MKT_VOICE_ENGINE === 'elevenlabs') && process.platform === 'darwin') {
    const get = (svc) => { const k = spawnSync('security', ['find-generic-password', '-s', svc, '-w'], { encoding: 'utf8' }); return k.status === 0 ? k.stdout.trim() : ''; };
    if (!process.env.ELEVENLABS_API_KEY) process.env.ELEVENLABS_API_KEY = get('orime-elevenlabs');
    if (!process.env.MKT_ELEVEN_VOICE) process.env.MKT_ELEVEN_VOICE = get('orime-elevenlabs-voice');
  }
  const engine = asked || (process.env.MKT_VOICE_ENGINE === 'elevenlabs' ? 'elevenlabs' : process.env.OPENAI_API_KEY ? 'openai' : 'say');
  process.env.MKT_VOICE_ENGINE = engine === 'say' ? 'say' : engine === 'elevenlabs' ? 'elevenlabs' : (process.env.MKT_VOICE_ENGINE || '');
  if (engine === 'elevenlabs' && (!process.env.ELEVENLABS_API_KEY || !process.env.MKT_ELEVEN_VOICE)) {
    console.error('ElevenLabs の鍵か声の ID がありません（キーチェーン「orime-elevenlabs」「orime-elevenlabs-voice」・手順は docs/ai-marketing-automation.md）。');
    process.exit(1);
  }
  if (args.includes('--audition')) {
    if (!process.env.OPENAI_API_KEY) { console.error('聞き比べは OpenAI の鍵が要ります（キーチェーン「orime-openai-tts」）。'); process.exit(1); }
    await audition(await findFfmpeg());
    process.exit(0);
  }
  if (args.includes('--prepare')) {
    // 台本の文を先に声にする（撮る前に。撮るときに声の長さで間を取る）。撮るときも同じ MKT_VOICE_ENGINE を渡す
    if (engine !== 'openai' && engine !== 'say' && engine !== 'elevenlabs') { console.error('--prepare は OpenAI・ElevenLabs・Mac の say の声だけ。'); process.exit(1); }
    const bin = await findFfmpeg();
    const names = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--engine');
    const { SCENARIOS, openingTitle } = await import('./scenarios.mjs');
    const { REELS, END_LINE } = await import('./explainer/reels.mjs');
    const { explainerLines } = await import('./explainer/lines.mjs');
    const texts = new Set();
    const videos = []; // [名前, 読む順の文]（1 本を 1 回で読む・2026-12-01）
    for (const sc of SCENARIOS) if (!names.length || names.includes(sc.name)) {
      const list = [];
      if (sc.title) list.push(openingTitle(sc));
      for (const st of sc.steps || []) if (st.say) list.push(st.say);
      list.push(END_LINE);
      list.forEach((t) => texts.add(t));
      videos.push([sc.name, list]);
    }
    for (const r of REELS) if (!names.length || names.includes(r.name)) {
      const list = explainerLines(r);
      list.forEach((t) => texts.add(t));
      videos.push([r.name, list]);
    }
    // 読みが決まっていない数字が 1 つでもあれば、声を作らない（readings.mjs に単位か言葉を足す）。読みの一覧は確かめ用に書き出す
    const { unreadDigits } = await import('./readings.mjs');
    const bad = [...texts].map((t) => [t, unreadDigits(spokenText(t))]).filter(([, d]) => d.length);
    if (bad.length) {
      console.error(`読みが決まっていない数字があります（scripts/marketing/readings.mjs の COUNTERS か WORDS に足す）:\n  ${bad.map(([t, d]) => `「${t.replace(/\n/g, '')}」→ ${d.join('・')}`).join('\n  ')}`);
      process.exit(1);
    }
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(join(CACHE_DIR, 'readings.txt'), [...texts].map((t) => `${t.replace(/\n/g, ' ')}\n  → ${spokenText(t)}`).join('\n'));
    console.log(`読みの一覧: ${join(CACHE_DIR, 'readings.txt')}（数・言葉の読みを確かめる）`);
    let n = 0;
    const loose = new Set(); // 1 回読みにできなかった動画の文だけ、文ごとに作る
    for (const [name, list] of videos) {
      let segs = null;
      try { segs = await ensureTake(name, list, engine, bin); } catch (e) { console.log(`  （${name}: ${e.message.split('\n')[0]}）`); }
      if (segs) { n += segs.length; console.log(`  ✓ ${name}: 1 回で読んで ${segs.length} 文に（${segs.reduce((a, sg) => a + sg.len, 0).toFixed(1)} 秒）`); }
      else { console.log(`  ⚠ ${name}: 文ごとに作ります（声の調子が少し揺れることがあります）`); list.forEach((t) => loose.add(t)); }
    }
    for (const t of loose) { const { len } = await synth(t, engine, bin); n += 1; console.log(`  ${len.toFixed(1)} 秒  ${spokenText(t)}`); }
    console.log(`✓ ${n} 文を作り置きしました（${CACHE_DIR}）。次に mkt:record・mkt:explainer で撮ると、声の長さで間を取ります。`);
    process.exit(0);
  }
  const target = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--engine');
  if (!target) { console.error('使い方: npm run mkt:voice -- <動画のフォルダ か 日付のフォルダ> [--engine openai|say]'); process.exit(1); }
  if (engine === 'openai' && !process.env.OPENAI_API_KEY) { console.error('OPENAI_API_KEY がありません（シェルで渡す）。試すだけなら --engine say（Mac）。'); process.exit(1); }
  const bin = await findFfmpeg();
  if (!bin) { console.error('ffmpeg が見つかりません（mac は brew install ffmpeg）'); process.exit(1); }
  const dirs = existsSync(join(target, 'final.mp4')) ? [target] : readdirSync(target).filter((n) => !n.startsWith('.')).map((n) => join(target, n)).filter((p) => statSync(p).isDirectory());
  console.log(`声: ${engine === 'elevenlabs' ? `ElevenLabs（${elevenModel()}・${voiceSpeed()} 倍速）` : engine === 'openai' ? `OpenAI（${process.env.MKT_VOICE || 'onyx'}・${voiceSpeed()} 倍速）` : engine === 'tone' ? '確かめ用の音' : `Mac の say（${sayVoice()}）`}`);
  for (const d of dirs) {
    try { await voiceOne(d, engine, bin); } catch (e) { console.log(`  ✗ ${basename(d)}: ${e.message}`); }
  }
}
