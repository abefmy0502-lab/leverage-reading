import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseKit, composeUrl, isoOf, STORY_STICKER } from './postKit.js';

const kit = parseKit(readFileSync('company/weekly/2026-11-30.md', 'utf8'));

describe('投稿キット → 毎日の投稿のページ', () => {
  it('7 日・どの日も X・Threads・Instagram・TikTok・ストーリー', () => {
    expect(kit.days).toHaveLength(7);
    for (const d of kit.days) {
      for (const k of ['x', 'threads', 'instagram', 'tiktok', 'story']) expect(d.posts[k], `${d.date} ${k}`).toBeTruthy();
      expect(d.posts.x.text.length).toBeGreaterThan(20);
      expect(d.posts.instagram.video).toMatch(/^[a-z-]+$/);
    }
  });
  it('返信とストーリーのリンクは note の記事・スタンプの文字に英字を入れない', () => {
    const d = kit.days[0];
    expect(d.posts.x.reply).toBe('https://note.com/orime_app/n/nd2402be6b7a7');
    expect(d.posts.story).toEqual({ image: '02-story.png', link: d.posts.x.reply, sticker: 'メモの書き方を読む' });
    expect(d.noteEdit).toBe('https://editor.note.com/notes/nd2402be6b7a7/edit/');
    for (const s of Object.values(STORY_STICKER)) expect(s.replace(/AI/g, '')).not.toMatch(/[A-Za-z]/);
  });
  it('X の本文は重みで 280 まで', () => {
    for (const d of kit.days) expect([...d.posts.x.text].reduce((n, c) => n + (c.codePointAt(0) < 0x1100 ? 1 : 2), 0)).toBeLessThanOrEqual(280);
  });
  it('日付・本文入りで開く', () => {
    expect(isoOf('2026-11-30', '12/6')).toBe('2026-12-06');
    expect(isoOf('2026-12-28', '1/3')).toBe('2027-01-03');
    expect(composeUrl('x', 'あ b')).toBe('https://x.com/intent/post?text=%E3%81%82%20b');
  });
});
