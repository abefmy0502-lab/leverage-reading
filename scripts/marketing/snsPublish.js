// 📤 投稿の自動予約の計画（純粋な関数・publish-plan.mjs が使う・2026-12-03）。
//   オーナー「アウトプット（投稿）もなるべく自動的に」「投稿頻度を増やすため・私の負荷を下げるため」
//   決めたこと（2026-12-03）: はじめの 2 週は承認してから・動画の置き場は Supabase の公開の箱・X は運営の道具で自動・量は中くらい
//   （1 日 Instagram リール 1・TikTok 2・Threads 2・X 3）。
//   ここでは「どの投稿を・どこへ・何時に・何を添えて」を決めるだけ。実際の予約は、毎晩のスケジュールされたタスクが
//   Buffer（Instagram・TikTok・Threads）と運営の道具 ops_post（X）で行う。

/** キットの枠 → 送り先・時刻（日本時間）・添えるもの */
export const SLOTS = {
  xam: { channel: 'ops:x', time: '07:41', media: 'poster' },
  thram: { channel: 'buffer:threads', time: '07:53', media: 'image' },
  xnoon: { channel: 'ops:x', time: '12:17', media: 'poster' },
  tiktok2: { channel: 'buffer:tiktok', time: '12:31', media: 'video' },
  x: { channel: 'ops:x', time: '21:00', media: 'poster' },
  threads: { channel: 'buffer:threads', time: '21:03', media: 'video' },
  instagram: { channel: 'buffer:instagram', time: '21:00', media: 'video' },
  tiktok: { channel: 'buffer:tiktok', time: '21:07', media: 'video' },
};

/** はじめの 2 週（2026-12-20 まで）は、承認した週だけ出す（company/weekly/approved.json） */
export function isApproved(approvals, monday, iso) {
  const a = approvals || {};
  if (a.paused) return false; // 止める（オーナーが「止めて」と言ったら paused: true）
  if ((a.weeks || []).includes(monday)) return true;
  return !!a.requireUntil && iso > a.requireUntil;
}

/** キットの中の動画の名前（重ねない）・Mac が置き場に上げる */
export function kitVideoNames(kit) {
  const set = new Set();
  for (const d of kit.days || []) for (const p of Object.values(d.posts || {})) if (p?.video) set.add(p.video);
  return [...set];
}

const isoOf = (monday, mmdd) => {
  const [m, d] = mmdd.split('/').map(Number);
  const y = Number(monday.slice(0, 4)) + (m < Number(monday.slice(5, 7)) ? 1 : 0);
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/** 出す前の点検（落ちたら出さない＝あなたに知らせる） */
export function blockReason(text) {
  const t = String(text || '');
  if (!t.trim()) return '本文が空';
  if (/【/.test(t)) return '【 】（実物に替える所）が残っている';
  if (/著者と話せる|著者が答える|意識高い系|必ず|先着|今すぐ/.test(t)) return '使わない言葉が入っている';
  return null;
}

/**
 * その日の予約の計画。
 * kit: parseKit の結果・monday: 'YYYY-MM-DD'・iso: 出す日・media: { 動画の名前: { video, poster } }・imageBase: キットの画像の公開の URL の頭
 * → { jobs: [{ key, slot, channel, at, text, video?, image? , aiLabel }], skipped: [{ slot, why }] }
 */
export function publishPlan({ kit, monday, iso, media = {}, approvals, imageBase = 'https://orime.vercel.app/note-kit/post/img/' }) {
  const day = (kit.days || []).find((d) => isoOf(monday, d.date) === iso);
  if (!day) return { jobs: [], skipped: [{ slot: '-', why: 'その日はキットに無い' }] };
  if (!isApproved(approvals, monday, iso)) return { jobs: [], skipped: [{ slot: '-', why: 'まだ承認されていない週（company/weekly/approved.json）' }] };
  const jobs = []; const skipped = [];
  const dayVideo = day.posts.instagram?.video || day.posts.tiktok?.video || null;
  for (const [slot, conf] of Object.entries(SLOTS)) {
    const p = day.posts[slot];
    if (!p) continue;
    const bad = blockReason(p.text);
    if (bad) { skipped.push({ slot, why: bad }); continue; }
    const name = p.video || (conf.media === 'poster' || conf.media === 'video' ? dayVideo : null);
    const m = name ? media[name] : null;
    const job = { key: `${iso}:${slot}`, slot, channel: conf.channel, at: `${iso}T${conf.time}:00+09:00`, text: p.text, aiLabel: !!name };
    if (conf.media === 'video') {
      if (!m?.video) { skipped.push({ slot, why: `動画がまだ置き場に無い（${name || '動画の名前なし'}）` }); continue; }
      job.video = m.video;
    } else if (conf.media === 'poster') {
      if (p.image) job.image = imageBase + p.image;
      else if (m?.poster) job.image = m.poster;
    } else if (conf.media === 'image' && p.image) {
      job.image = imageBase + p.image;
    }
    jobs.push(job);
  }
  return { jobs, skipped };
}
