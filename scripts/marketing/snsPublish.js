// 📤 投稿の自動予約の計画（純粋な関数・publish-plan.mjs が使う・2026-12-03）。
//   オーナー「アウトプット（投稿）もなるべく自動的に」「投稿頻度を増やすため・私の負荷を下げるため」
//   決めたこと（2026-12-03）: はじめの 2 週は承認してから・動画の置き場は Supabase の公開の箱・X は運営の道具で自動・量は中くらい
//   （1 日 Instagram リール 1・TikTok 2・Threads 2・X 3）。
//   ここでは「どの投稿を・どこへ・何時に・何を添えて」を決めるだけ。実際の予約は、毎晩のスケジュールされたタスクが
//   Buffer（Instagram・TikTok・Threads）と運営の道具 ops_post（X）で行う。
import { checkCopy, OWNER_NG } from './weekly-drafts.mjs';
import { xWeightedLength } from '../../api/_social.js';

/** キットの枠 → 送り先・時刻（日本時間）・添えるもの。
 *  X は運営の道具の予約で、出すのは「Claude のやること」（7〜23 時の奇数時の 13 分）の flush。だから X の時刻はその少し前に置く（07:05 → 07:13 に出る）。 */
export const SLOTS = {
  xam: { channel: 'ops:x', time: '07:05', media: 'poster' },
  thram: { channel: 'buffer:threads', time: '07:53', media: 'image' },
  xnoon: { channel: 'ops:x', time: '12:59', media: 'poster' },
  tiktok2: { channel: 'buffer:tiktok', time: '12:31', media: 'video' },
  x: { channel: 'ops:x', time: '21:05', media: 'poster' },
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

/** 送り先ごとの長さの上限（X は重み） */
export const LIMITS = { 'ops:x': 280, 'buffer:threads': 500, 'buffer:instagram': 2200, 'buffer:tiktok': 2200 };
/** 本文に入れてよいリンクの行き先（ほかの所へのリンクは、学んだノウハウや外の文が紛れ込んだ印として止める） */
const LINK_OK = /^https:\/\/(apps\.apple\.com|orime\.vercel\.app|note\.com\/orime_app)(\/|$)/;

/** 出す前の点検（落ちたら出さない＝あなたに知らせる）。channel があれば長さも見る */
export function blockReason(text, channel) {
  const t = String(text || '');
  if (!t.trim()) return '本文が空';
  if (/【/.test(t)) return '【 】（実物に替える所）が残っている';
  const hit = checkCopy(t)[0];
  if (hit) return `使わない言葉「${hit.word}」（${hit.why}）`;
  if (/意識高い系|今すぐ/.test(t) || OWNER_NG.test(t)) return '使わない言葉が入っている';
  const bad = (t.match(/https?:\/\/[^\s）)」]+/g) || []).find((u) => !LINK_OK.test(u));
  if (bad) return `決まった所のほかへのリンク（${bad.slice(0, 40)}）`;
  // https の無い書き方（example.com/…）・@ の呼びかけ・DM への誘いも、外の文が紛れ込んだ印として止める（2026-12-03 監査）
  const bare = (t.replace(/https?:\/\/[^\s）)」]+/g, '').match(/(?:^|[^\w@.\/-])((?:[a-z0-9-]+\.)+(?:com|net|org|jp|io|co|app|me|ly|xyz|link|info|biz|site|page|dev|ai|tv|gg|to)\b[^\s）)」]*)/i) || [])[1];
  if (bare && !LINK_OK.test(`https://${bare}`)) return `決まった所のほかへのリンク（${bare.slice(0, 40)}）`;
  const at = (t.match(/(?:^|[^\w])@([A-Za-z0-9_.]{2,30})/) || [])[1];
  if (at && !/^orime/i.test(at)) return `@ での呼びかけ（@${at}）`;
  // （コメントで DM を送る仕組みはオーナーの設計なので止めない。外の連絡先への誘いだけ止める）
  if (/LINE ?(登録|追加)|公式 ?LINE|友だち追加|Discord|オープンチャット/i.test(t)) return '外の連絡先への誘い';
  if (channel && LIMITS[channel]) {
    const len = channel === 'ops:x' ? xWeightedLength(t) : [...t].length;
    if (len > LIMITS[channel]) return `長すぎる（${len}・上限 ${LIMITS[channel]}）`;
  }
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
  // 曜日の書き間違い（「12/7（日）」など）は、続きもの（月・水・日）がずれるので出さない（2026-12-03 監査）
  const dow = '日月火水木金土'[new Date(`${iso}T12:00:00+09:00`).getUTCDay()];
  if (day.dow && day.dow !== dow) return { jobs: [], skipped: [{ slot: '-', why: `キットの曜日が違う（${day.date}（${day.dow}）→ 本当は（${dow}））` }] };
  if (!isApproved(approvals, monday, iso)) return { jobs: [], skipped: [{ slot: '-', why: 'まだ承認されていない週（company/weekly/approved.json）' }] };
  const jobs = []; const skipped = [];
  const dayVideo = day.posts.instagram?.video || day.posts.tiktok?.video || null;
  for (const [slot, conf] of Object.entries(SLOTS)) {
    const p = day.posts[slot];
    if (!p) continue;
    const bad = blockReason(p.text, conf.channel);
    if (bad) { skipped.push({ slot, why: bad }); continue; }
    // 返信は自動では付けない。返信が前提の投稿（「リンクは返信に」・AI の断り書きを返信に置いた）は手で出す（2026-12-03 監査）
    if (p.reply) { skipped.push({ slot, why: '返信つきの投稿（自動では返信を付けない・手で出すか、本文だけで完結させる）' }); continue; }
    if (/返信に|リプ欄|リプに/.test(p.text)) { skipped.push({ slot, why: '本文が返信を前提にしている（自動では返信を付けない）' }); continue; }
    // X は動画を付けられない（いまは画像だけ）。「動画はその様子です。」に静止画を付けないよう、動画の説明の投稿は手で出す
    if (conf.channel === 'ops:x' && p.video) { skipped.push({ slot, why: 'X に動画は自動で付けられない（手で出す・毎日の投稿のページ）' }); continue; }
    // TikTok 2 は出だし違いの別の動画（同じ動画を 1 日に 2 回出さない）
    if (slot === 'tiktok2' && (!p.video || p.video === dayVideo)) { skipped.push({ slot, why: 'TikTok 2 に別の動画の名前が無い（`<名前>-b`）' }); continue; }
    const name = p.video || (conf.media === 'poster' || conf.media === 'video' ? dayVideo : null);
    const m = name ? media[name] : null;
    const job = { key: `${iso}:${slot}`, slot, channel: conf.channel, at: `${iso}T${conf.time}:00+09:00`, text: p.text, aiLabel: !!name };
    if (conf.media === 'video') {
      if (!name) { skipped.push({ slot, why: slot === 'instagram' ? 'カルーセル・画像の投稿は自動にしない（手で出す）' : '動画の名前が無い（キットの見出しに動画 `<名前>` を）' }); continue; }
      if (!m?.video) { skipped.push({ slot, why: `動画がまだ置き場に無い（${name}・Mac の mkt:week-auto を待つ）` }); continue; }
      job.video = m.video;
    } else if (conf.media === 'poster') {
      // キットの画像を先に、無ければその日の動画の 1 コマ目
      if (p.image) job.image = imageBase + p.image;
      else if (m?.poster) job.image = m.poster;
    } else if (conf.media === 'image' && p.image) {
      job.image = imageBase + p.image;
    }
    jobs.push(job);
  }
  return { jobs, skipped };
}
