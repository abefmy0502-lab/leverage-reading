// 🎙 声の作り置き（2026-11-22）: 先に声を作って長さを覚え、動画の間（ま）を声の長さに合わせる。
//   npm run mkt:voice -- --prepare [台本の名前…] → marketing-out/voice-cache/ に 1 文ずつの声と index.json（文 → 長さ）。
//   mkt:record（画面の動画）と mkt:explainer（概念の動画）は、index.json に長さがある文なら、その声が読み終わるまで次へ進まない。
//   mkt:voice は作り置きの声を使って重ねる（同じ文はもう一度作らない＝費用も声の揺れも出ない）。
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { toReading } from './readings.mjs';

export const CACHE_DIR = process.env.MKT_VOICE_CACHE || join('marketing-out', 'voice-cache');
const INDEX = () => join(CACHE_DIR, 'index.json');

// 読み上げ用に整える（字幕の改行・矢印を文の区切りに → 読みがな＝readings.mjs）
export function spokenText(text) {
  return toReading(String(text || '')
    .replace(/\n?↓\n?/g, '。')
    .replace(/\n/g, '')
    .replace(/。+/g, '。')
    .trim());
}

// 声の種類ごとに作り置きを分ける（MKT_VOICE_ENGINE=say のときは Mac の say の声）
// Mac の say の既定は日本語の男性の声（「Reed」だけだと英語の Reed になる）
export const SAY_VOICE_DEFAULT = 'Reed (日本語（日本）)';
export const sayVoice = () => process.env.MKT_SAY_VOICE || SAY_VOICE_DEFAULT;
// 読み上げの指示（2026-12-01 作り直し・オーナー「AI 感を消したい」）: ナレーターや CM の読み方・一語ずつ区切る読み方が「AI の声」に聞こえるので、
//   隣の人に話すような距離・控えめな抑揚・語尾を上げない／伸ばさない・最初から最後まで同じ高さと速さ、を頼む。
//   前の指示（「ゆっくり、はっきり、やさしく」）は一語ずつ区切って読みがちだった。
export const DEFAULT_STYLE = [
  '30代の落ち着いた男性が、隣に座っている友だちに、自分が使っている読書アプリのことを話している。',
  'ナレーターやCM、アナウンサーのようには読まない。一語ずつ区切らず、ふだん話すようにつなげて話す。',
  '抑揚は控えめに。文の終わりは自然に下げる（語尾を上げない・伸ばさない・強めない）。',
  '急がない、落ち着いたテンポ。最初から最後まで、同じ声の高さ・同じ速さ・同じ距離感のまま話す。',
  '文と文の間は、ひと呼吸あける。',
].join('');
export const voiceStyle = () => process.env.MKT_VOICE_STYLE || DEFAULT_STYLE;
// ElevenLabs（2026-12-03 オーナー「音声もレベル高く」）: 声は Voice Library で選んだ声の ID・型は multilingual v2（日本語が自然）
export const ELEVEN_MODEL_DEFAULT = 'eleven_multilingual_v2';
export const elevenVoice = () => process.env.MKT_ELEVEN_VOICE || '';
export const elevenModel = () => process.env.MKT_ELEVEN_MODEL || ELEVEN_MODEL_DEFAULT;
export const voiceId = () => (process.env.MKT_VOICE_ENGINE === 'say'
  ? `say|${sayVoice()}`
  : process.env.MKT_VOICE_ENGINE === 'elevenlabs'
    ? `eleven|${elevenVoice()}|${elevenModel()}`
    : `${process.env.MKT_VOICE || 'onyx'}|${process.env.MKT_VOICE_STYLE || 'style-2026-12-01'}`);
export const keyOf = (text) => createHash('sha1').update(`${voiceId()}|${spokenText(text)}`).digest('hex').slice(0, 16);
export const clipPath = (text) => join(CACHE_DIR, `${keyOf(text)}.mp3`);
// 声の速さ（2026-11-22 オーナー「スピードが遅い・1.25 倍速くらいに」）。元の声は 1 倍で作り置きし、速くした声は別のファイルに
// （速さを変えても OpenAI に頼み直さない・音の高さは変えない＝ffmpeg の atempo）。MKT_VOICE_SPEED で変えられる（0.5〜2）。
export const DEFAULT_SPEED = 1.25;
// ElevenLabs の声はもともと少し速く自然なので 1.1 倍（2026-12-03）
export const ELEVEN_SPEED = 1.1;
const baseSpeed = () => (process.env.MKT_VOICE_ENGINE === 'elevenlabs' ? ELEVEN_SPEED : DEFAULT_SPEED);
export const voiceSpeed = () => { const v = Number(process.env.MKT_VOICE_SPEED || baseSpeed()); return v >= 0.5 && v <= 2 ? v : baseSpeed(); };
export const speedKey = () => `len_x${voiceSpeed()}`;
export const spedPath = (text) => (voiceSpeed() === 1 ? clipPath(text) : clipPath(text).replace(/\.mp3$/, `-x${voiceSpeed()}.mp3`));

export function readIndex() {
  try { return JSON.parse(readFileSync(INDEX(), 'utf8')); } catch { return {}; }
}
export function writeIndex(idx) {
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(INDEX(), JSON.stringify(idx, null, 1));
}
// 1 本の動画を 1 回で読んだ声（voiceTake.js・2026-12-01）: idx.takes[動画の名前] = { key, segs: [{ text, file, len }] }。
export const takeDir = (scope) => join(CACHE_DIR, 'takes', String(scope).replace(/[^\w.-]/g, '_'));
export function takeSeg(text, idx, scope) {
  const t = scope && idx?.takes?.[scope];
  if (!t) return null;
  const spoken = spokenText(text);
  const seg = (t.segs || []).find((s) => s.text === spoken);
  return seg && existsSync(seg.file) ? seg : null;
}

// 作り置きの声の長さ（秒）。無ければ 0（＝今までどおりの間で撮る）。scope（動画の名前）があれば、その動画を 1 回で読んだ声の長さ。
export function voiceLength(text, idx = readIndex(), scope = null) {
  if (!text) return 0;
  const seg = takeSeg(text, idx, scope);
  if (seg) return seg.len;
  const k = keyOf(text);
  const e = idx[k];
  if (!e?.len || !existsSync(join(CACHE_DIR, `${k}.mp3`))) return 0;
  return e[speedKey()] || e.len / voiceSpeed();
}
