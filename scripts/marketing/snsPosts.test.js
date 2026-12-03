import { describe, it, expect } from 'vitest';
import { mergeSnapshot, attachKitTags, postKey } from './snsPosts.js';

const COLS = ['date', 'text', 'url', 'views', 'reach', 'likes', 'comments', 'saves', 'shares', 'avgWatch', 'duration', 'retention', 'skipRate'];
const snap = (reach, stamp = '20261207210000') => ({ instagram: { cols: COLS, rows: [[stamp, '本を買った日が、いちばん読む気がある。', 'https://ig/r/1', '10', String(reach), '0', '0', '0', '0', '5', '18', null, '50']] } });

describe('投稿ごとの台帳', () => {
  it('同じ投稿は毎日上書き・7 日で確定し、確定したら動かさない', () => {
    let db = mergeSnapshot(null, snap(100), '2026-12-08');
    const key = postKey({ platform: 'instagram', url: 'https://ig/r/1' });
    expect(db.posts[key]).toMatchObject({ reach: 100, final: false, firstSeen: '2026-12-08', tags: { 長さ: '短', 時刻: '夜' } });
    db = mergeSnapshot(db, snap(300), '2026-12-14');
    expect(db.posts[key]).toMatchObject({ reach: 300, final: true, firstSeen: '2026-12-08' });
    db = mergeSnapshot(db, snap(999), '2026-12-20');
    expect(db.posts[key].reach).toBe(300);
  });
  it('キットの印を、同じ場・同じ日・1 行目が近い投稿に結ぶ', () => {
    const db = mergeSnapshot(null, snap(100), '2026-12-08');
    const n = attachKitTags(db, [{ monday: '2026-12-07', days: [{ date: '12/7', posts: { instagram: { text: '本を買った日が、いちばん読む気がある。\n…', tags: { 出だし: 'あるある', テーマ: '積読' }, video: 'ori-tsundoku' } } }] }]);
    expect(n).toBe(1);
    expect(Object.values(db.posts)[0].tags).toMatchObject({ 出だし: 'あるある', テーマ: '積読', 動画: 'ori-tsundoku', 長さ: '短' });
  });
});
