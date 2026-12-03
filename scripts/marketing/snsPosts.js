// 🗂 投稿ごとの数字をためる（純粋な関数・sns-snapshot.mjs が使う・2026-12-03）。
//   毎朝、クラウドの Claude が Metricool の数字を読み（company/weekly/sns-data/<日付>.json）、ここで posts.json に重ねる。
//   同じ投稿は毎日上書き（数字は日ごとに育つ）・7 日たったら「確定」。キットの印（出だしの型など）と結び、型ごとの学び（snsLearn.js）に渡す。
import { rowsToPosts } from './snsReview.js';
import { lengthTag, timeTag } from './snsLearn.js';

const norm = (s) => String(s || '').replace(/\s+/g, '').replace(/[「」『』。、，．！？!?]/g, '').slice(0, 24);
export const postKey = (p) => `${p.platform}:${p.url || `${p.date}:${norm(p.hook)}`}`;
const FINAL_DAYS = 7;
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** その日の数字（sns-data/<日付>.json の形）を posts.json（{ updated, posts: { key: post } }）に重ねる */
export function mergeSnapshot(db, data, today) {
  const out = { updated: today, posts: { ...(db?.posts || {}) } };
  for (const platform of ['instagram', 'threads', 'tiktok']) {
    const d = data?.[platform];
    if (!d?.rows?.length) continue;
    for (const p of rowsToPosts(d.rows, d.cols, platform)) {
      const key = postKey(p);
      const prev = out.posts[key];
      if (prev?.final) continue; // 確定した数字は動かさない
      // 時刻は、その投稿の行の時刻（同じ日の別の投稿の時刻にしない・2026-12-03 監査）
      const { stamp, ...rest } = p;
      const t = /^\d{12}/.test(stamp) ? `${stamp.slice(8, 10)}:${stamp.slice(10, 12)}` : (stamp.match(/T(\d{2}:\d{2})/) || [])[1];
      out.posts[key] = {
        ...prev, ...rest, ...(t ? { time: t } : {}),
        tags: { ...(prev?.tags || {}), ...(p.duration ? { 長さ: lengthTag(p.duration) } : {}), ...(timeTag(stamp) ? { 時刻: timeTag(stamp) } : {}) },
        firstSeen: prev?.firstSeen || today, lastSeen: today,
        final: daysBetween(p.date, today) >= FINAL_DAYS,
      };
    }
  }
  return out;
}

/**
 * キット（parseKit の days・月曜の日付つき）の印を、同じ場・同じ日・1 行目が近い投稿に結ぶ。
 * kits: [{ monday:'2026-12-07', days:[{ date:'12/7', posts:{ instagram:{ text, tags, video } … } }] }]
 */
const KIT_TO_PLATFORM = { instagram: 'instagram', tiktok: 'tiktok', tiktok2: 'tiktok', threads: 'threads', thram: 'threads' };
// 枠の時刻（snsPublish.js の SLOTS と同じ・分）。同じ日に 1 行目の近い投稿が 2 つあれば、時刻の近いほうに結ぶ
const SLOT_MIN = { instagram: 21 * 60, tiktok: 21 * 60 + 7, tiktok2: 12 * 60 + 31, threads: 21 * 60 + 3, thram: 7 * 60 + 53 };
const minuteOf = (p) => { const m = String(p.time || '').match(/^(\d{2}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
export function attachKitTags(db, kits) {
  const posts = Object.values(db.posts || {});
  const used = new Set();
  let linked = 0;
  for (const kit of kits || []) {
    const year = Number(kit.monday.slice(0, 4));
    for (const day of kit.days || []) {
      const [m, d] = day.date.split('/').map(Number);
      const mondayMonth = Number(kit.monday.slice(5, 7));
      const y = m < mondayMonth ? year + 1 : year; // 年をまたぐ週
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      for (const [slot, kp] of Object.entries(day.posts || {})) {
        const platform = KIT_TO_PLATFORM[slot];
        if (!platform || !kp?.tags) continue;
        const head = norm(String(kp.text || '').split('\n').find((l) => l.trim()));
        if (!head) continue;
        // 1 行目が取れない投稿は結ばない（空の 1 行目はどれとも一致してしまう）・一度結んだ投稿は使わない
        const cands = posts.filter((p) => {
          const h = norm(p.hook);
          return !used.has(p) && p.platform === platform && p.date === iso && h && (h.startsWith(head.slice(0, 10)) || head.startsWith(h.slice(0, 10)));
        });
        if (!cands.length) continue;
        const want = SLOT_MIN[slot];
        const hit = cands.length === 1 || want == null ? cands[0]
          : [...cands].sort((a, b) => Math.abs((minuteOf(a) ?? want) - want) - Math.abs((minuteOf(b) ?? want) - want))[0];
        used.add(hit);
        // 動画の長さは Metricool から取れないことがある（null）ので、キットの「約 N 秒」で補う
        if (hit.duration == null && kp.seconds) hit.duration = kp.seconds;
        hit.tags = { ...hit.tags, ...kp.tags, ...(kp.video ? { 動画: kp.video } : {}), ...(hit.duration ? { 長さ: lengthTag(hit.duration) } : {}) };
        hit.kit = { monday: kit.monday, slot };
        linked += 1;
      }
    }
  }
  return linked;
}

/** 期間の投稿（振り返りに使う） */
export const postsBetween = (db, from, to) => Object.values(db.posts || {}).filter((p) => p.date >= from && p.date <= to);
