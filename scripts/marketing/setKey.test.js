import { describe, it, expect } from 'vitest';
import { cleanKey, keyShapeProblem } from './set-key.mjs';

describe('動画の声の鍵を入れる前の確かめ', () => {
  const k = `sk-proj-${'a'.repeat(60)}`;
  it('空白・改行・貼り付けの見えない印を取り除く', () => {
    expect(cleanKey(` \u001b[200~${k}\u001b[201~\n`)).toBe(k);
  });
  it('形が違うときは理由を返す', () => {
    expect(keyShapeProblem(k)).toBeNull();
    expect(keyShapeProblem('')).toMatch('何も');
    expect(keyShapeProblem('abc'.repeat(20))).toMatch('sk-');
    expect(keyShapeProblem('sk-short')).toMatch('短すぎ');
  });
});

// 2026-12-03 ElevenLabs の鍵と声の ID
import { elevenKeyShapeProblem, voiceIdShapeProblem } from './set-key.mjs';
describe('ElevenLabs の鍵と声の ID の形', () => {
  it('短い・余計な文字は保存しない', () => {
    expect(elevenKeyShapeProblem('')).toMatch(/何も/);
    expect(elevenKeyShapeProblem('abc')).toMatch(/短すぎ/);
    expect(elevenKeyShapeProblem('a'.repeat(40))).toBeNull();
    expect(voiceIdShapeProblem('21m00Tcm4TlvDq8ikWAM')).toBeNull();
    expect(voiceIdShapeProblem('https://elevenlabs.io/x')).toMatch(/ID の形/);
  });
});
