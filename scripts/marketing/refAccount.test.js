import { describe, it, expect } from 'vitest';
import { accountName, groupPosts, captionsMarkdown } from './refAccount.js';

describe('参考のアカウントをまとめる', () => {
  it('URL・@名前からアカウント名を取り出す', () => {
    expect(accountName('https://www.instagram.com/freelance__barachan?avpt=MThj==')).toBe('freelance__barachan');
    expect(accountName('@freelance__barachan')).toBe('freelance__barachan');
    expect(accountName('https://www.instagram.com/reel/abc/')).toBe(null);
    expect(accountName('')).toBe(null);
  });
  it('1 ファイルずつの記録を投稿ごとにまとめ、形と説明文を並べる', () => {
    const posts = groupPosts([
      { file: 'a_2.jpg', meta: { post_shortcode: 'AAA', num: 2, extension: 'jpg', post_date: '2026-11-20 10:00:00', likes: 900, description: '🔻詳しく解説🔻\n保存される投稿の型' } },
      { file: 'a_1.jpg', meta: { post_shortcode: 'AAA', num: 1, extension: 'jpg', post_date: '2026-11-20 10:00:00', likes: 900, description: '🔻詳しく解説🔻\n保存される投稿の型' } },
      { file: 'b_1.mp4', meta: { post_shortcode: 'BBB', num: 1, extension: 'mp4', post_date: '2026-11-25 10:00:00', likes: 120, comments: 8, description: 'リールの光' } },
    ]);
    expect(posts.map((p) => [p.code, p.kind])).toEqual([['BBB', 'リール'], ['AAA', 'カルーセル 2 枚']]);
    expect(posts[1].files.map((f) => f.num)).toEqual([1, 2]);
    const md = captionsMarkdown('x', posts, '2026-12-03');
    expect(md).toContain('## 2. 2026-11-20・カルーセル 2 枚・いいね 900（いいねの上位 5）');
    expect(md).toContain('🔻詳しく解説🔻');
    expect(md).toContain('リポジトリに入れない');
  });
});
