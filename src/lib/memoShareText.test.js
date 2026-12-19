import { describe, it, expect } from 'vitest';
import { buildMemoShareText, buildBookMemosShareText, orderMemosForShare } from './memoShareText';

const book = { title: 'レバレッジ・リーディング', author: '本田直之' };

describe('buildMemoShareText', () => {
  it('本文・書名とページ・#orime・リンクの順', () => {
    const t = buildMemoShareText({ memo: { text: '目的を持って読む。\n速く拾える。', pageNumber: 12 }, book, link: 'https://example.com' });
    expect(t).toBe('目的を持って読む。\n速く拾える。\n\n『レバレッジ・リーディング』p.12 より\n#orime\nhttps://example.com');
  });
  it('ページが無ければ書名だけ・本文が空なら空', () => {
    expect(buildMemoShareText({ memo: { text: 'a' }, book })).toBe('a\n\n『レバレッジ・リーディング』より\n#orime');
    expect(buildMemoShareText({ memo: { text: '  ' }, book })).toBe('');
  });
});

describe('orderMemosForShare', () => {
  it('ページ順・ページなしは後ろで書いた順', () => {
    const out = orderMemosForShare([
      { id: 'c', text: 'c', createdAt: '2026-01-03' },
      { id: 'b', text: 'b', pageNumber: 30 },
      { id: 'a', text: 'a', pageNumber: 5 },
      { id: 'd', text: 'd', createdAt: '2026-01-01' },
    ]);
    expect(out.map((m) => m.id)).toEqual(['a', 'b', 'd', 'c']);
  });
});

describe('buildBookMemosShareText', () => {
  it('見出し・1 行ずつ・ページ・空のメモは数えない', () => {
    const { text, included, total } = buildBookMemosShareText({
      book,
      memos: [{ text: '二つ目\n改行', pageNumber: 30 }, { text: '一つ目', pageNumber: 12 }, { text: ' ' }],
      link: 'https://example.com',
    });
    expect(included).toBe(2);
    expect(total).toBe(2);
    expect(text).toBe('『レバレッジ・リーディング』（本田直之）を読んで残したメモ\n\n・一つ目（p.12）\n・二つ目 改行（p.30）\n\n#orime\nhttps://example.com');
  });
  it('入りきらない分は「ほか N 件」・上限を超えない', () => {
    const memos = Array.from({ length: 50 }, (_, i) => ({ text: 'あ'.repeat(100), pageNumber: i + 1 }));
    const { text, included, total } = buildBookMemosShareText({ book, memos, max: 1000 });
    expect(total).toBe(50);
    expect(included).toBeGreaterThan(0);
    expect(included).toBeLessThan(50);
    expect(text).toContain(`ほか ${50 - included} 件`);
    expect(text.length).toBeLessThanOrEqual(1000);
  });
  it('1 件目から長すぎても切って入れる', () => {
    const { text, included } = buildBookMemosShareText({ book, memos: [{ text: 'い'.repeat(5000) }], max: 500 });
    expect(included).toBe(1);
    expect(text.length).toBeLessThanOrEqual(500);
    expect(text).toContain('…');
  });
  it('メモが無ければ空', () => {
    expect(buildBookMemosShareText({ book, memos: [] }).text).toBe('');
  });
});
