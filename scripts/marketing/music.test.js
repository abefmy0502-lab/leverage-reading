import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { moodOf, pickTrack, findTrack, bgmFilter, readTiming, MOOD_PROMPTS } from './music.mjs';
import { mixGraph } from './voice.mjs';
import { explainerCues } from './sfxCues.js';

// 2026-12-03 オーナー「お金かけてる動画と見られるようにリッチに・音声もレベル高く」
describe('音楽（BGM）', () => {
  it('気分は動画ごと・決まっていなければ温かい曲。どの気分にも歌なしの言葉がある', () => {
    expect(moodOf('quiz-book-1')).toBe('playful');
    expect(moodOf('moshimo-15min')).toBe('cinematic');
    expect(moodOf('line-recall')).toBe('warm');
    for (const p of Object.values(MOOD_PROMPTS)) expect(p).toMatch(/No vocals/);
  });
  it('同じ名前ならいつも同じ曲（並びが変わっても）', () => {
    const a = pickTrack(['b.mp3', 'a.mp3', 'c.mp3'], 'line-recall');
    expect(pickTrack(['c.mp3', 'a.mp3', 'b.mp3'], 'line-recall')).toBe(a);
    expect(pickTrack([], 'x')).toBeNull();
  });
  it('その動画だけの曲 → 気分のフォルダ → 作り置き の順に探す', () => {
    const root = mkdtempSync(join(tmpdir(), 'music-'));
    expect(findTrack('line-recall', root)).toBeNull();
    mkdirSync(join(root, 'gen'));
    writeFileSync(join(root, 'gen', 'warm.mp3'), '');
    expect(findTrack('line-recall', root)).toBe(join(root, 'gen', 'warm.mp3'));
    mkdirSync(join(root, 'warm'));
    writeFileSync(join(root, 'warm', 'piano.mp3'), '');
    expect(findTrack('line-recall', root)).toBe(join(root, 'warm', 'piano.mp3'));
    writeFileSync(join(root, 'line-recall.m4a'), '');
    expect(findTrack('line-recall', root)).toBe(join(root, 'line-recall.m4a'));
  });
  it('頭と終わりはやわらかく・終わりのカードで少し大きく・長さで切る', () => {
    const f = bgmFilter({ duration: 40, endAt: 36.6 });
    expect(f).toMatch(/afade=t=in:st=0:d=0\.8/);
    expect(f).toMatch(/afade=t=out:st=38\.400:d=1\.6/);
    expect(f).toMatch(/volume=enable='gte\(t,36\.600\)':volume=1\.6/);
    expect(f).toMatch(/atrim=0:40\.000/);
    expect(bgmFilter({ duration: 20 })).not.toMatch(/volume=enable/);
  });
  it('sfx.json から長さと終わりのカードの時刻を読む', () => {
    const dir = mkdtempSync(join(tmpdir(), 'timing-'));
    writeFileSync(join(dir, 'sfx.json'), JSON.stringify({ duration: 40.6, cues: [{ t: 3, role: 'click' }, { t: 37.35, role: 'hit' }] }));
    expect(readTiming(dir)).toEqual({ duration: 40.6, endAt: 37.2 });
    expect(readTiming(join(dir, 'none'))).toBeNull();
  });
});

describe('声・効果音・音楽を混ぜる', () => {
  const delays = ['[1:a]adelay=0|0[a0]', '[2:a]adelay=1000|1000[a1]'];
  it('音楽は声を鍵に自動で下げ、終わりのカードまで鳴らして動画の長さで切る', () => {
    const g = mixGraph({ delays, nClips: 2, hasSfx: true, hasBgm: true, vlen: 40.6 });
    expect(g).toMatch(/asplit=2\[v\]\[vk\]/);
    expect(g).toMatch(/\[3:a\][^;]*\[s\]/); // 効果音は声の次
    expect(g).toMatch(/\[4:a\][^;]*\[b\]/); // 音楽はその次
    expect(g).toMatch(/\[b\]\[vk\]sidechaincompress/);
    expect(g).toMatch(/amix=inputs=4:normalize=0:duration=longest,atrim=0:40\.600\[aout\]/);
  });
  it('音楽が無ければ今までどおり（声の長さで終わる）', () => {
    const g = mixGraph({ delays, nClips: 2, hasSfx: false, hasBgm: false, vlen: 30 });
    expect(g).not.toMatch(/sidechaincompress|asplit/);
    expect(g).toMatch(/amix=inputs=2:normalize=0:duration=first\[aout\]/);
  });
});

describe('会話の効果音', () => {
  it('吹き出しが出るたびに 1 つ（自分＝ボタンの音・本＝触れた音）・判子の字・数え上がりにも', () => {
    const reel = { scenes: [
      { sec: 2, items: [] }, // 最初の場面は 0.5 秒先から始まるので、確かめる音は 2 つ目の場面から
      { sec: 3, items: [{ type: 'count', from: 0, to: 18, at: 0 }] },
      { sec: 3, items: [{ type: 'stamp', text: '出てこない。', at: 0 }] },
      { sec: 8, items: [{ type: 'chat', y: 300, msgs: [{ who: 'me', text: 'a', at: 0.2 }, { who: 'book', text: 'b', at: 1.4 }, { who: 'books', text: 'c', at: 5 }] }] },
    ] };
    const roles = explainerCues(reel).map((c) => c.role);
    expect(roles).toEqual(['whoosh.long', 'land.light', 'click', 'land.light', 'land.light']);
  });
});

import { synthSong, SONGS, wavBuffer, rng } from './bgm-synth.mjs';
describe('orime の BGM（その場で作曲）', () => {
  it('同じ気分なら同じ音・小節の頭で戻る長さ・壊れた値なし・大きすぎない', () => {
    const a = synthSong('playful');
    const b = synthSong('playful');
    const song = SONGS.playful;
    expect(a.seconds).toBeCloseTo(song.bars * 4 * 60 / song.bpm, 5);
    expect(a.L.length).toBe(Math.round(a.seconds * 44100));
    let peak = 0;
    for (let i = 0; i < a.L.length; i += 97) { expect(Number.isFinite(a.L[i])).toBe(true); peak = Math.max(peak, Math.abs(a.L[i]), Math.abs(a.R[i])); }
    expect(peak).toBeLessThanOrEqual(1);
    expect(peak).toBeGreaterThan(0.3);
    expect(a.L[12345]).toBe(b.L[12345]);
  }, 20000);
  it('wav の頭（44.1 kHz・16 bit・ステレオ）', () => {
    const buf = wavBuffer(new Float32Array(10), new Float32Array(10));
    expect(buf.toString('ascii', 0, 4)).toBe('RIFF');
    expect(buf.readUInt32LE(24)).toBe(44100);
    expect(buf.readUInt16LE(22)).toBe(2);
    expect(buf.length).toBe(44 + 40);
  });
  it('乱数は種で決まる', () => { const r1 = rng(5); const r2 = rng(5); expect(r1()).toBe(r2()); });
});

import { photoFile, photosInReels, photoPrompt, PHOTOS } from './explainer/photos.mjs';
import { REELS } from './explainer/reels.mjs';
describe('場面の写真（オーナーが作って置く）', () => {
  it('台本で使う写真には、どれも指示文がある', () => {
    for (const n of photosInReels(REELS)) expect(PHOTOS[n]?.prompt).toBeTruthy();
  });
  it('指示文には決まり（顔を映さない・文字と表紙の絵を入れない）が必ず入る', () => {
    const p = photoPrompt('desk-night');
    expect(p).toMatch(/顔は映さない/);
    expect(p).toMatch(/実在の人に似せない/);
    expect(p).toMatch(/書名や表紙の絵を入れない/);
  });
  it('置いていなければ null（今までの絵で書き出す）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'scenes-'));
    expect(photoFile('desk-night', [dir])).toBeNull();
    writeFileSync(join(dir, 'desk-night.jpg'), '');
    expect(photoFile('desk-night', [dir])).toMatch(/desk-night\.jpg$/);
  });
});
