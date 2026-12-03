#!/usr/bin/env node
// 🎼 orime の動画のための BGM を、その場で作曲・演奏して書き出す（2026-12-03 オーナー「bgm も入れて欲しい」）。
//   外の素材・鍵・ライブラリを使わない（Node だけ・オリジナルの曲＝権利の心配がない）。気分は 3 つ（music.mjs の MOODS と同じ）:
//     warm      … 84 BPM・D メジャー・エレピの和音と分散和音・やわらかいベース・ブラシの刻み・レコードの小さなノイズ
//     playful   … 100 BPM・C メジャー・はじく弦（Karplus-Strong）とマリンバ・2 拍 4 拍の小さな手拍子
//     cinematic … 72 BPM・A マイナー → C メジャー・ゆっくり立ち上がる弦・ピアノの短い旋律・後半に低い鼓動
//   同じ気分なら、いつも同じ音（乱数は決まった種から）。前後がつながるように、残響の尾を頭に重ねる（繰り返しても切れ目が無い）。
//   使い方: npm run mkt:bgm                 → marketing-out/music/builtin/<気分>-v1.wav（3 曲）
//           npm run mkt:bgm -- warm         → 1 曲だけ
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const SR = 44100;
export const BUILTIN_VERSION = 'v2'; // v2（2026-12-03）: 人が弾いたような揺れ（間と強弱）・エレピの左右の広がり・後半の旋律
const TAU = Math.PI * 2;
export const midiHz = (m) => 440 * 2 ** ((m - 69) / 12);

// 決まった種の乱数（同じ曲が毎回同じ音になる）
export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ── 曲の設計（和音は 1 小節に 1 つ・数字は MIDI の音の高さ）────────────────
export const SONGS = {
  warm: {
    bpm: 84, bars: 16, seed: 11, wet: 0.24,
    // D ・ Bm ・ G ・ A（Dmaj9 の色を少し）
    chords: [[50, 57, 61, 64, 66], [47, 54, 57, 62, 66], [43, 50, 54, 59, 62], [45, 52, 57, 61, 64]],
    parts: ['ep', 'arp', 'bass', 'brush', 'vinyl'],
  },
  playful: {
    bpm: 100, bars: 16, seed: 23, wet: 0.16,
    // C ・ G ・ Am ・ F
    chords: [[48, 55, 60, 64, 67], [43, 50, 55, 59, 62], [45, 52, 57, 60, 64], [41, 48, 53, 57, 60]],
    parts: ['pluck', 'marimba', 'bass', 'clap'],
  },
  cinematic: {
    bpm: 72, bars: 16, seed: 37, wet: 0.34,
    // Am ・ F ・ C ・ G（最後の 4 小節は明るく C で終わる）
    chords: [[45, 52, 57, 60, 64], [41, 48, 53, 57, 60], [48, 55, 60, 64, 67], [43, 50, 55, 59, 62]],
    parts: ['pad', 'piano', 'bass', 'pulse'],
  },
};

// ── 楽器（1 音ずつ、左右の箱に足す）──────────────────────────────────────
function addVoice(L, R, start, dur, gen, gain, pan = 0) {
  const s0 = Math.max(0, Math.floor(start * SR));
  const n = Math.min(L.length - s0, Math.floor(dur * SR));
  const gl = gain * Math.cos((pan + 1) * Math.PI / 4) * Math.SQRT2;
  const gr = gain * Math.sin((pan + 1) * Math.PI / 4) * Math.SQRT2;
  for (let i = 0; i < n; i += 1) {
    const v = gen(i / SR, i);
    L[s0 + i] += v * gl;
    R[s0 + i] += v * gr;
  }
}
const attack = (t, a) => (t < a ? t / a : 1);
// 末尾で 0 に落とす（ぷつっと切れない）
const tailFade = (t, dur, f = 0.08) => (t > dur - f ? Math.max(0, (dur - t) / f) : 1);

const INSTR = {
  // エレピ（倍音 3 つ・ゆるいトレモロ）
  ep: (f, dur) => (t) => {
    const env = attack(t, 0.008) * Math.exp(-t * 1.6) * tailFade(t, dur);
    const trem = 1 + 0.12 * Math.sin(TAU * 4.6 * t);
    return env * trem * (Math.sin(TAU * f * t) + 0.32 * Math.sin(TAU * 2 * f * t) * Math.exp(-t * 3) + 0.1 * Math.sin(TAU * 3 * f * t) * Math.exp(-t * 5));
  },
  // ピアノ（高い倍音ほど早く消える・わずかな不協和）
  piano: (f, dur) => (t) => {
    const env = attack(t, 0.004) * tailFade(t, dur);
    let v = 0;
    [1, 0.55, 0.3, 0.16, 0.08].forEach((a, k) => { const h = k + 1; v += a * Math.sin(TAU * f * h * (1 + 0.0004 * h * h) * t) * Math.exp(-t * (1.2 + k * 1.1)); });
    return env * v;
  },
  marimba: (f, dur) => (t) => {
    const env = attack(t, 0.002) * Math.exp(-t * 7) * tailFade(t, dur);
    return env * (Math.sin(TAU * f * t) + 0.35 * Math.sin(TAU * f * 3.93 * t) * Math.exp(-t * 18));
  },
  bass: (f, dur) => (t) => {
    const env = attack(t, 0.02) * (0.65 + 0.35 * Math.exp(-t * 3)) * tailFade(t, dur, 0.12);
    const x = Math.sin(TAU * f * t) + 0.25 * Math.sin(TAU * 2 * f * t);
    return env * Math.tanh(x * 1.3);
  },
  // 弦のパッド（のこぎり波を 3 本ずらして重ね、ゆっくり立ち上げる）
  pad: (f, dur) => {
    let lp1 = 0; let lp2 = 0;
    const a = 1 - Math.exp(-TAU * 900 / SR);
    return (t) => {
      let v = 0;
      for (const d of [-0.006, 0, 0.0055]) for (let h = 1; h <= 7; h += 1) v += Math.sin(TAU * f * (1 + d) * h * t) / h;
      lp1 += a * (v - lp1); lp2 += a * (lp1 - lp2);
      const env = Math.min(1, t / 1.4) * Math.min(1, Math.max(0, (dur - t) / 1.2));
      return lp2 * env * 0.32;
    };
  },
};

// はじく弦（Karplus-Strong）
function addPluck(L, R, start, dur, f, gain, pan, rand) {
  const p = Math.max(2, Math.round(SR / f));
  const line = new Float32Array(p).map(() => rand() * 2 - 1);
  let idx = 0;
  addVoice(L, R, start, dur, (t) => {
    const a = line[idx]; const b = line[(idx + 1) % p];
    line[idx] = 0.996 * 0.5 * (a + b);
    idx = (idx + 1) % p;
    return a * tailFade(t, dur);
  }, gain, pan);
}
// 雑音の打楽器（ブラシ・手拍子）
function addNoiseHit(L, R, start, gain, pan, rand, { decay = 40, hp = 0.9, bursts = [0] } = {}) {
  let prev = 0; let lp = 0;
  addVoice(L, R, start, 0.35, (t) => {
    const w = rand() * 2 - 1;
    const h = w - hp * prev; prev = w; // 高い所だけ残す
    lp += 0.5 * (h - lp);
    let env = 0;
    for (const b of bursts) if (t >= b) env = Math.max(env, Math.exp(-(t - b) * decay));
    return lp * env;
  }, gain, pan);
}
// 低い鼓動（音の高さが下がる柔らかいキック）
function addPulse(L, R, start, gain) {
  let ph = 0;
  addVoice(L, R, start, 0.5, (t) => { const f = 48 + 40 * Math.exp(-t * 18); ph += TAU * f / SR; return Math.sin(ph) * Math.exp(-t * 7); }, gain, 0);
}

// ── 残響（Schroeder・左右で遅れを少しずらして広がりを出す）──────────────────
export function reverb(x, { spread = 0, room = 0.8, damp = 0.3 } = {}) {
  const combs = [1116, 1188, 1277, 1356, 1422, 1491].map((d) => ({ buf: new Float32Array(d + spread), i: 0, lp: 0 }));
  const alls = [556, 441, 341].map((d) => ({ buf: new Float32Array(d + spread), i: 0 }));
  const out = new Float32Array(x.length);
  for (let n = 0; n < x.length; n += 1) {
    let acc = 0;
    for (const c of combs) {
      const y = c.buf[c.i];
      c.lp = y * (1 - damp) + c.lp * damp;
      c.buf[c.i] = x[n] * 0.015 + c.lp * room;
      c.i = (c.i + 1) % c.buf.length;
      acc += y;
    }
    for (const a of alls) {
      const b = a.buf[a.i];
      const y = -acc + b;
      a.buf[a.i] = acc + b * 0.5;
      a.i = (a.i + 1) % a.buf.length;
      acc = y;
    }
    out[n] = acc;
  }
  return out;
}

/** 1 曲を作る → { L, R, seconds }（繰り返して流せる長さ・ちょうど小節の頭で戻る） */
export function synthSong(mood) {
  const song = SONGS[mood];
  if (!song) throw new Error(`知らない気分: ${mood}`);
  const rand = rng(song.seed);
  const beat = 60 / song.bpm;
  const bar = beat * 4;
  const seconds = bar * song.bars;
  const TAIL = 4; // 残響の尾（頭に重ねて、繰り返しの切れ目を消す）
  const len = Math.ceil((seconds + TAIL) * SR);
  const L = new Float32Array(len); const R = new Float32Array(len);
  const has = (p) => song.parts.includes(p);
  // 人が弾いたような揺れ: 鳴らす時刻を ±8 ms・強さを ±15% ずらす（同じ種なので毎回同じ揺れ）
  const play = (start, dur, gen, gain, pan) => addVoice(L, R, Math.max(0, start + (rand() - 0.5) * 0.016), dur, gen, gain * (0.85 + rand() * 0.3), pan);
  for (let b = 0; b < song.bars; b += 1) {
    const t0 = b * bar;
    let ch = song.chords[b % song.chords.length];
    if (mood === 'cinematic' && b >= song.bars - 2) ch = song.chords[2]; // 最後は C で明るく
    const half = b >= song.bars / 2; // 後半は少し厚く
    const [root, ...upper] = ch;
    if (has('ep')) {
      upper.forEach((m, k) => {
        play(t0 + 0.012 * k, bar * 0.98, INSTR.ep(midiHz(m) * 0.9988, bar * 0.98), 0.06, -0.55);
        play(t0 + 0.012 * k + 0.006, bar * 0.98, INSTR.ep(midiHz(m) * 1.0012, bar * 0.98), 0.06, 0.55);
      });
      if (half) upper.forEach((m, k) => play(t0 + beat * 2 + 0.01 * k, bar / 2, INSTR.ep(midiHz(m), bar / 2), 0.045, 0.2 - 0.1 * k));
    }
    if (has('arp')) {
      const seq = [upper[0] + 12, upper[2] + 12, upper[1] + 12, upper[3] + 12, upper[2] + 12, upper[1] + 12, upper[3] + 12, upper[0] + 24];
      seq.forEach((m, k) => { if (half || k % 2 === 0) play(t0 + k * beat / 2, beat * 1.5, INSTR.piano(midiHz(m), beat * 1.5), 0.05, k % 2 ? 0.35 : -0.35); });
    }
    if (has('ep') && half && b % 2 === 0) {
      // 後半だけ、和音の音から作る短い旋律（2 小節に 1 回・高めのピアノ）
      const mel = [upper[3] + 12, upper[2] + 12, upper[3] + 12, upper[1] + 24];
      mel.forEach((m, k) => play(t0 + beat * (k === 3 ? 3 : k * 0.75), beat * 2, INSTR.piano(midiHz(m), beat * 2), 0.06, 0.1));
    }
    if (has('pluck')) {
      const seq = [0, 2, 1, 3, 2, 1, 3, 2];
      seq.forEach((k, j) => addPluck(L, R, t0 + j * beat / 2, beat * 1.2, midiHz(upper[k] + 12), 0.16, j % 2 ? 0.3 : -0.3, rand));
    }
    if (has('marimba') && half) {
      [0, 3, 6].forEach((j, k) => play(t0 + j * beat / 2, beat, INSTR.marimba(midiHz(upper[[3, 2, 1][k]] + 24), beat), 0.09, 0.4));
    }
    if (has('pad')) upper.forEach((m, k) => play(t0, bar + 0.6, INSTR.pad(midiHz(m), bar + 0.6), 0.05 + (half ? 0.02 : 0), -0.4 + 0.2 * k));
    if (has('piano')) {
      // 短い旋律（4 小節ごとに形を変える）
      const motif = (b % 4 === 3) ? [upper[3] + 12, upper[2] + 12] : [upper[2] + 12, upper[3] + 12, upper[1] + 12];
      motif.forEach((m, k) => play(t0 + k * beat * 1.33, beat * 2.5, INSTR.piano(midiHz(m), beat * 2.5), 0.075, 0.15));
    }
    if (has('bass')) {
      play(t0, beat * 2, INSTR.bass(midiHz(root - 12), beat * 2), 0.17, 0);
      play(t0 + beat * 2.5, beat * 1.4, INSTR.bass(midiHz(root - 12 + (mood === 'playful' ? 7 : 0)), beat * 1.4), 0.13, 0);
    }
    if (has('brush')) for (let k = 0; k < 8; k += 1) addNoiseHit(L, R, t0 + k * beat / 2 + (k % 2 ? 0.02 : 0), k % 2 ? 0.05 : 0.028, 0.35, rand, { decay: 34 });
    if (has('clap')) for (const k of [1, 3]) addNoiseHit(L, R, t0 + k * beat, 0.07, -0.1, rand, { decay: 26, hp: 0.6, bursts: [0, 0.011, 0.023] });
    if (has('pulse') && half) for (let k = 0; k < 4; k += 1) addPulse(L, R, t0 + k * beat, k === 0 ? 0.28 : 0.18);
  }
  if (has('vinyl')) {
    // レコードの小さなノイズ（とても小さく）
    let lp = 0;
    for (let n = 0; n < len; n += 1) {
      lp += 0.08 * ((rand() * 2 - 1) - lp);
      const click = rand() < 0.00012 ? (rand() * 2 - 1) * 0.12 : 0;
      L[n] += lp * 0.012 + click; R[n] += lp * 0.012 + click * 0.8;
    }
  }
  // 残響を足す
  const wl = reverb(L, { spread: 0 }); const wr = reverb(R, { spread: 23 });
  for (let n = 0; n < len; n += 1) { L[n] = L[n] * (1 - song.wet * 0.5) + wl[n] * song.wet; R[n] = R[n] * (1 - song.wet * 0.5) + wr[n] * song.wet; }
  // 尾を頭に重ねる → ちょうど小節で戻る長さに切る
  const body = Math.round(seconds * SR);
  const outL = L.slice(0, body); const outR = R.slice(0, body);
  for (let n = body; n < len; n += 1) { outL[n - body] += L[n]; outR[n - body] += R[n]; }
  // 大きさをそろえる（いちばん大きい所を −1 dBFS ほどに・やわらかく丸める）
  let peak = 0;
  for (let n = 0; n < body; n += 1) peak = Math.max(peak, Math.abs(outL[n]), Math.abs(outR[n]));
  const g = peak > 0 ? 0.89 / peak : 1;
  for (let n = 0; n < body; n += 1) { outL[n] = Math.tanh(outL[n] * g * 1.05) / Math.tanh(1.05); outR[n] = Math.tanh(outR[n] * g * 1.05) / Math.tanh(1.05); }
  return { L: outL, R: outR, seconds };
}

/** 16 bit の wav に */
export function wavBuffer(L, R) {
  const n = L.length;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i += 1) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), 46 + i * 4);
  }
  return buf;
}

export const builtinPath = (root, mood) => join(root, 'builtin', `${mood}-${BUILTIN_VERSION}.wav`);

/** 作り置き（無ければ作る）。返すのはファイルの場所 */
export function writeBuiltin(root, mood) {
  const { L, R } = synthSong(mood);
  mkdirSync(join(root, 'builtin'), { recursive: true });
  const file = builtinPath(root, mood);
  writeFileSync(file, wavBuffer(L, R));
  return file;
}

if (process.argv[1] && process.argv[1].endsWith('bgm-synth.mjs')) {
  const root = process.env.MKT_MUSIC_DIR || join('marketing-out', 'music');
  const asked = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  for (const mood of asked.length ? asked : Object.keys(SONGS)) {
    const t = Date.now();
    const f = writeBuiltin(root, mood);
    console.log(`  ✓ ${f}（${SONGS[mood].bpm} BPM・${(Date.now() - t) / 1000} 秒で作曲）`);
  }
}
