// 🔍 参考にしたいアカウントの投稿を、学べる形にまとめる（純粋な関数・ref-account.mjs が使う・2026-12-03）。
//   オーナー「そのアカウントで発信している、インスタを伸ばすためには？を学びたい」（@freelance__barachan）。
//   gallery-dl の --write-metadata が書く 1 ファイルごとの JSON（Instagram）を投稿ごとにまとめ、
//   説明文（＝教えている中身）を 1 つの Markdown に並べる。他人の投稿なので、リポジトリには入れない（marketing-out/ だけ）。

/** Instagram のアカウント名を URL か @名前 から取り出す */
export function accountName(arg) {
  const s = String(arg || '').trim();
  const m = s.match(/instagram\.com\/([A-Za-z0-9._]+)/);
  const name = (m ? m[1] : s.replace(/^@/, '')).replace(/\/.*$/, '');
  return /^[A-Za-z0-9._]{1,30}$/.test(name) && !['p', 'reel', 'reels', 'stories'].includes(name) ? name : null;
}

const pick = (o, keys) => { for (const k of keys) if (o?.[k] != null && o[k] !== '') return o[k]; return null; };

/** gallery-dl のメタデータ（1 ファイル 1 つ）→ 投稿ごと [{ code, date, kind, likes, comments, caption, files:[{ file, num, video }] }]（新しい順） */
export function groupPosts(entries) {
  const posts = new Map();
  for (const { file, meta } of entries) {
    const code = String(pick(meta, ['post_shortcode', 'shortcode', 'post_id']) || file.replace(/_\d+\.[^.]+$/, ''));
    const video = /^(mp4|mov|webm)$/i.test(String(meta.extension || file.split('.').pop()));
    let p = posts.get(code);
    if (!p) {
      p = {
        code,
        date: String(pick(meta, ['post_date', 'date']) || '').slice(0, 10),
        likes: pick(meta, ['likes', 'like_count']),
        comments: pick(meta, ['comments', 'comment_count']),
        caption: String(pick(meta, ['description', 'caption']) || '').trim(),
        files: [],
      };
      posts.set(code, p);
    }
    p.files.push({ file, num: Number(meta.num) || p.files.length + 1, video });
  }
  for (const p of posts.values()) {
    p.files.sort((a, b) => a.num - b.num);
    const vids = p.files.filter((f) => f.video).length;
    p.kind = vids && p.files.length === 1 ? 'リール' : p.files.length > 1 ? `カルーセル ${p.files.length} 枚` : '画像';
  }
  return [...posts.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** 投稿の一覧の Markdown（Claude に貼る 1 枚。説明文は全文・数は分かるものだけ） */
export function captionsMarkdown(name, posts, today) {
  const lines = [`# @${name} の投稿（${posts.length} 本・${today} に取得）`, '', '> 他人の投稿。学ぶのは考え方だけ。リポジトリに入れない・まねの投稿を作らない。', ''];
  const ranked = [...posts].filter((p) => Number.isFinite(Number(p.likes))).sort((a, b) => Number(b.likes) - Number(a.likes)).slice(0, 5).map((p) => p.code);
  posts.forEach((p, i) => {
    const nums = [p.likes != null ? `いいね ${p.likes}` : null, p.comments != null ? `コメント ${p.comments}` : null].filter(Boolean).join('・');
    const top = ranked.includes(p.code) ? '（いいねの上位 5）' : '';
    lines.push(`## ${i + 1}. ${p.date || '日付なし'}・${p.kind}${nums ? `・${nums}` : ''}${top}`, `https://www.instagram.com/p/${p.code}/`, '', p.caption || '（説明文なし）', '');
  });
  return lines.join('\n');
}
