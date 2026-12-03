// 📮 今週の投稿キット（company/weekly/<月曜>.md）を、毎日の投稿のページ用のデータに読みかえる（2026-11-29）。
//   オーナー「毎日各種 SNS に投稿するので、すぐにパッとできるように事前に準備して」。
//   キットの形は company/weekly/2026-11-30.md（「## N. MM/DD（曜）題」→「### X（画像 `…`）」「### Threads（…）」「### Instagram（リール `名前`…）」「### TikTok（…）」
//   → それぞれ最初の ``` の中が本文・「返信 1：」の後ろ（同じ行の `…` か、次の ``` の中）が返信）。
//   「### ストーリー（画像 `…`）」があればそれを、無ければ X の画像が note の見出し画像（NN-header.png）のとき NN-story.png を使う。

import { parseTags } from './snsLearn.js';

// ストーリーのリンクのスタンプの文字（英字を入れない＝Instagram は英字を大文字にする・company/note/stories/README.md）
export const STORY_STICKER = {
  '00': '説明書を読む', '01': '相談の使い方を読む', '02': 'メモの書き方を読む', '03': '本の入れ方を読む',
  '04': '行動の使い方を読む', '05': '振り返りの使い方を読む', '06': 'AI 選書の使い方を読む', '07': '積読の使い方を読む',
  '08': '集中モードの使い方を読む', '09': '読了の使い方を読む', '10': 'プランの違いを読む',
};

// Threads も同じく「Threads 朝」＝画像と問い・「Threads」か「Threads 夜」＝動画と問い（2026-12-03 オーナー「Threads も朝と夜に分けて」）
// X は 1 日 2 本まで（2026-12-03 オーナー「画像の投稿と動画の投稿二つやるのはアリ」）: 「X 朝」＝note の告知（見出し画像）・「X」か「X 夜」＝その日の動画と問い
// 2026-12-03 オーナー「投稿の量は中くらい」: X は 1 日 3 本（朝・昼・夜）・TikTok は 2 本（出だし違い）
const PLATFORM = { X: 'x', 'X 夜': 'x', 'X 朝': 'xam', 'X 昼': 'xnoon', Threads: 'threads', 'Threads 夜': 'threads', 'Threads 朝': 'thram', Instagram: 'instagram', TikTok: 'tiktok', 'TikTok 2': 'tiktok2', ストーリー: 'story' };

const firstCode = (lines, from) => {
  let i = from;
  while (i < lines.length && !lines[i].startsWith('```')) {
    if (/^#{2,3}\s/.test(lines[i])) return { text: '', end: i };
    i++;
  }
  if (i >= lines.length) return { text: '', end: i };
  const out = [];
  for (i += 1; i < lines.length && !lines[i].startsWith('```'); i++) out.push(lines[i]);
  return { text: out.join('\n').trim(), end: i + 1 };
};

/** キットのファイル名（company/weekly/<月曜>.md か <月曜>-<名前>.md） */
export const KIT_FILE_RE = /^(\d{4}-\d{2}-\d{2})(-[a-z0-9]+)?\.md$/;
/** いちばん新しい月曜（キットのファイル名から） */
export const latestKitMonday = (files) => (files || []).map((f) => (f.match(KIT_FILE_RE) || [])[1]).filter(Boolean).sort().pop() || null;
/**
 * その月曜のキット。どの道具（予約・動画づくり・置き場・投稿のページ）も同じ 1 つを読む（2026-12-03 監査: 2 つあると道具ごとに別のほうを読んだ）。
 * → { file } か { error }（無い・2 つ以上）
 */
export function kitFileFor(files, monday) {
  const hits = (files || []).filter((f) => (f.match(KIT_FILE_RE) || [])[1] === monday).sort();
  if (!hits.length) return { error: `この週のキット（${monday}）が無い` };
  if (hits.length > 1) return { error: `この週のキットが ${hits.length} つある（${hits.join('・')}）。1 つにまとめる` };
  return { file: hits[0] };
}

const tick = (s) => (String(s).match(/`([^`]+)`/) || [])[1] || '';

/** キットの Markdown → { title, days: [{ date:'11/30', dow:'月', theme, notes:[], posts:{ x, threads, instagram, tiktok, story } }] } */
export function parseKit(md) {
  const lines = String(md || '').split('\n');
  const title = (lines.find((l) => l.startsWith('# ')) || '').replace(/^#\s+/, '');
  const days = [];
  let day = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const d = l.match(/^##\s+\d+\.\s+(\d{1,2}\/\d{1,2})（(.)）\s*(.*)$/);
    if (d) { day = { date: d[1], dow: d[2], theme: d[3].trim(), notes: [], posts: {} }; days.push(day); continue; }
    if (/^##\s/.test(l)) { day = null; continue; }
    if (!day) continue;
    const h = l.match(/^###\s+(X 朝|X 昼|X 夜|X|Threads 朝|Threads 夜|Threads|Instagram|TikTok 2|TikTok|ストーリー)（(.*)）\s*$/);
    if (h) {
      const kind = PLATFORM[h[1]];
      const { text, end } = firstCode(lines, i + 1);
      const post = { text };
      // 印（2026-12-03・型ごとの学び＝snsLearn.js）: 見出しのすぐ下か、本文の下の「印：出だし=…・テーマ=…」
      for (let k = i + 1; k < end; k++) if (/^印[:：]/.test(lines[k])) post.tags = parseTags(lines[k]);
      const inner = h[2];
      const file = (inner.match(/`([^`]+\.(?:png|jpg|jpeg|webp))`/) || [])[1];
      if (file) post.image = file;
      const video = (inner.match(/(?:リール|動画)\s*`([^`]+)`/) || [])[1];
      if (video) post.video = video;
      const sec = (inner.match(/約\s*(\d+)\s*秒/) || [])[1];
      if (sec) post.seconds = Number(sec);
      // 返信 1 / リンク / スタンプ（このポストの節の中だけ）
      let j = end;
      for (; j < lines.length && !/^#{2,3}\s/.test(lines[j]) && !/^---\s*$/.test(lines[j]); j++) {
        const note = lines[j].match(/^>\s?(.+)$/);
        if (note) { day.notes.push(note[1].replace(/`/g, '').trim()); continue; }
        if (/^印[:：]/.test(lines[j])) { post.tags = parseTags(lines[j]); continue; }
        const r = lines[j].match(/^(返信\s*1|リンク|スタンプ)[:：]\s*(.*)$/);
        if (!r) continue;
        let val = tick(r[2]) || r[2].trim();
        if (!val) { const c = firstCode(lines, j + 1); val = c.text; }
        if (/^返信/.test(r[1])) post.reply = val;
        else if (r[1] === 'リンク') post.link = val;
        else post.sticker = val;
      }
      if (day.posts[kind]) day.notes.push(`⚠ 同じ枠（${h[1]}）が 2 つあります。あとのほうは使いません`);
      else day.posts[kind] = post;
      i = j - 1;
      continue;
    }
    const n = l.match(/^>\s?(.*)$/);
    if (n && n[1].trim()) day.notes.push(n[1].replace(/`/g, '').trim());
  }
  for (const dy of days) {
    const x = dy.posts.x;
    const url = (s) => (String(s || '').match(/https:\/\/note\.com\/[^\s）)]+/) || [])[0] || '';
    const noteUrl = url(dy.posts.xam?.reply) || url(x?.reply) || url(dy.posts.thram?.reply) || url(dy.posts.threads?.reply);
    if (noteUrl) {
      dy.noteUrl = noteUrl;
      const key = (noteUrl.match(/\/n\/(n[0-9a-z]+)/) || [])[1];
      if (key) dy.noteEdit = `https://editor.note.com/notes/${key}/edit/`;
    }
    if (!dy.posts.story) {
      const nn = (dy.posts.xam?.image || x?.image || '').match(/^(\d{2})-header\.png$/);
      if (nn) dy.posts.story = { image: `${nn[1]}-story.png`, link: noteUrl, sticker: STORY_STICKER[nn[1]] || '' };
    }
  }
  return { title, days };
}

/** note の説明書の番号（NN）→ 下書きのキー（company/note/board.md の「05 n7b180198a948」の並び）を逆にした表: キー → NN */
export function noteNumbersByKey(boardMd) {
  const out = {};
  for (const m of String(boardMd || '').matchAll(/(?:^|[\s・:：])(\d{2})\s+(n[0-9a-z]{8,})/g)) out[m[2]] = m[1];
  return out;
}

/** 説明書の下書き（company/note/manual/NN-*.md）の「**ハッシュタグ（案）**: #a #b」→ ['#a', '#b'] */
export function noteTagsOf(manualMd) {
  const line = String(manualMd || '').split('\n').find((l) => /ハッシュタグ（案）/.test(l)) || '';
  return (line.match(/#[^\s#、,]+/g) || []);
}

/** 本文を入れて開く（X・Threads は書きかけの画面を開ける。画像は開いたあとに足す） */
export function composeUrl(kind, text) {
  const t = encodeURIComponent(text || '');
  if (kind === 'x') return `https://x.com/intent/post?text=${t}`;
  if (kind === 'threads') return `https://www.threads.net/intent/post?text=${t}`;
  return '';
}

/** キットの名前（月曜の日付）とその年から、M/D を YYYY-MM-DD に（年をまたぐ週も） */
export function isoOf(monday, md) {
  const [y, m0] = monday.split('-').map(Number);
  const [m, d] = md.split('/').map(Number);
  const year = m < m0 ? y + 1 : y;
  return `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
