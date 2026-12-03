import { describe, it, expect } from 'vitest';
import { publishPlan, isApproved, kitVideoNames, blockReason, SLOTS } from './snsPublish.js';

const kit = { days: [{ date: '12/7', posts: {
  xam: { text: '朝の X', image: '09-header.png' },
  thram: { text: '朝の Threads', image: 'shelf-dust.jpg' },
  xnoon: { text: '昼の X' },
  x: { text: '夜の X', video: 'ori-tsundoku' },
  threads: { text: '夜の Threads', video: 'ori-tsundoku' },
  instagram: { text: '説明欄', video: 'ori-tsundoku' },
  tiktok: { text: 'TikTok', video: 'ori-tsundoku' },
  tiktok2: { text: '【実話】', video: 'ori-tsundoku-b' },
} }] };
const media = { 'ori-tsundoku': { video: 'https://s/v.mp4', poster: 'https://s/p.jpg' } };
const ok = { requireUntil: '2026-12-20', weeks: ['2026-12-07'] };

describe('投稿の自動予約の計画', () => {
  it('承認: はじめの 2 週は承認した週だけ・それより後は承認なし・止めたら出さない', () => {
    expect(isApproved({ requireUntil: '2026-12-20', weeks: [] }, '2026-12-07', '2026-12-08')).toBe(false);
    expect(isApproved(ok, '2026-12-07', '2026-12-08')).toBe(true);
    expect(isApproved({ requireUntil: '2026-12-20', weeks: [] }, '2026-12-21', '2026-12-22')).toBe(true);
    expect(isApproved({ ...ok, paused: true }, '2026-12-07', '2026-12-08')).toBe(false);
  });
  it('枠ごとに送り先・時刻・添えるものを決める（動画が無い枠と【 】の残る枠は出さない）', () => {
    const { jobs, skipped } = publishPlan({ kit, monday: '2026-12-07', iso: '2026-12-07', media, approvals: ok, imageBase: 'https://o/img/' });
    const by = Object.fromEntries(jobs.map((j) => [j.slot, j]));
    expect(by.xam).toMatchObject({ channel: 'ops:x', at: '2026-12-07T07:05:00+09:00', image: 'https://o/img/09-header.png' });
    expect(by.x.image).toBe('https://s/p.jpg'); // 夜の X は動画の 1 コマ目
    expect(by.thram).toMatchObject({ channel: 'buffer:threads', image: 'https://o/img/shelf-dust.jpg' });
    expect(by.xnoon.image).toBe('https://s/p.jpg'); // その日の動画の 1 コマ目
    expect(by.instagram).toMatchObject({ channel: 'buffer:instagram', video: 'https://s/v.mp4', aiLabel: true });
    expect(by.threads.video).toBe('https://s/v.mp4');
    expect(skipped.map((s) => s.slot)).toEqual(['tiktok2']);
    expect(skipped[0].why).toContain('【');
  });
  it('承認されていない週は 1 本も出さない・キットに無い日も', () => {
    expect(publishPlan({ kit, monday: '2026-12-07', iso: '2026-12-07', media, approvals: { requireUntil: '2026-12-20', weeks: [] } }).jobs).toEqual([]);
    expect(publishPlan({ kit, monday: '2026-12-07', iso: '2026-12-09', media, approvals: ok }).jobs).toEqual([]);
  });
  it('動画の名前・出す前の点検・枠の数（中くらい＝X 3・Threads 2・TikTok 2・Instagram 1）', () => {
    expect(kitVideoNames(kit)).toEqual(['ori-tsundoku', 'ori-tsundoku-b']);
    expect(blockReason('著者と話せるアプリ')).toContain('使わない言葉');
    expect(blockReason('必ず伸びる')).toContain('必ず');
    expect(blockReason('くわしくは https://example.com/x')).toContain('決まった所のほか');
    expect(blockReason('くわしくは https://apps.apple.com/jp/app/id6821277760?ct=x')).toBe(null);
    expect(blockReason('あ'.repeat(141), 'ops:x')).toContain('長すぎる');
    expect(blockReason('あ'.repeat(141), 'buffer:threads')).toBe(null);
    expect(blockReason('一人で作ったアプリ')).toContain('使わない言葉');
    expect(blockReason('ふつうの文')).toBe(null);
    const count = (c) => Object.values(SLOTS).filter((s) => s.channel === c).length;
    expect([count('ops:x'), count('buffer:threads'), count('buffer:tiktok'), count('buffer:instagram')]).toEqual([3, 2, 2, 1]);
  });
});
