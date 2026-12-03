import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseKit, composeUrl, isoOf, STORY_STICKER, kitFileFor, latestKitMonday } from './postKit.js';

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

// 2026-12-03 note のハッシュタグ
import { noteNumbersByKey, noteTagsOf } from './postKit.js';
describe('note のハッシュタグ', () => {
  it('下書きのキーから説明書の番号を引き、その記事のハッシュタグ（案）を取り出す', () => {
    const board = '- 下書き: 00 n19fe041621a2・05 n7b180198a948・10 nc43fddc0d415（編集は…）';
    expect(noteNumbersByKey(board)).toEqual({ n19fe041621a2: '00', n7b180198a948: '05', nc43fddc0d415: '10' });
    expect(noteTagsOf('# 題\n**ハッシュタグ（案）**: #orime #読書 #振り返り #記憶\n本文')).toEqual(['#orime', '#読書', '#振り返り', '#記憶']);
    expect(noteTagsOf('タグなし')).toEqual([]);
  });
  it('今週のキットの 12/3 に、振り返りの記事のタグが付く', () => {
    const d = kit.days.find((x) => x.date === '12/3');
    expect(d.posts.x.video).toBe('line-recall');
  });
});

describe('X は朝（画像）と夜（動画）の 2 本', () => {
  it('「X 朝」は note の告知の画像・「X 夜」はその日の動画として読む', () => {
    const d = kit.days.find((x) => x.date === '12/3');
    expect(d.posts.xam.image).toBe('05-header.png');
    expect(d.posts.x.video).toBe('line-recall');
    expect(d.noteUrl).toBe('https://note.com/orime_app/n/n7b180198a948');
    expect(d.posts.story.image).toBe('05-story.png');
  });
  it('Threads も朝（画像）と夜（動画）に分けて読む', () => {
    const d = kit.days.find((x) => x.date === '12/3');
    expect(d.posts.thram.image).toBe('05-header.png');
    expect(d.posts.thram.reply).toContain('n7b180198a948');
    expect(d.posts.threads.video).toBe('line-recall');
    expect(d.posts.threads.image).toBe('05-header.png'); // 1 枚目は動画・2 枚目に画像
  });
  it('その月曜のキットは 1 つだけ（2 つあれば止める・どの道具も同じ 1 つを読む）', () => {
    const files = ['2026-11-30.md', '2026-12-07-spread.md', 'review-sns-2026-12-03.md', 'README.md', '2026-12-07.html'];
    expect(latestKitMonday(files)).toBe('2026-12-07');
    expect(kitFileFor(files, '2026-12-07')).toEqual({ file: '2026-12-07-spread.md' });
    expect(kitFileFor([...files, '2026-12-07.md'], '2026-12-07').error).toContain('2 つ');
    expect(kitFileFor(files, '2026-12-14').error).toContain('無い');
  });
  it('同じ枠が 2 つあれば、あとのほうで上書きしない', () => {
    const k = parseKit('## 1. 12/7（月）題\n\n### X（a）\n```\n一つ目\n```\n\n### X 夜（b）\n```\n二つ目\n```\n');
    expect(k.days[0].posts.x.text).toBe('一つ目');
    expect(k.days[0].notes.join()).toContain('同じ枠');
  });
});
