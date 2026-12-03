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
    expect(by.thram).toMatchObject({ channel: 'buffer:threads', image: 'https://o/img/shelf-dust.jpg' });
    expect(by.xnoon.image).toBe('https://s/p.jpg'); // その日の動画の 1 コマ目
    expect(by.instagram).toMatchObject({ channel: 'buffer:instagram', video: 'https://s/v.mp4', aiLabel: true });
    expect(by.threads.video).toBe('https://s/v.mp4');
    // X に動画は付けられないので、動画の説明の夜の X は手で（静止画に「動画はその様子です。」を付けない）
    const why = Object.fromEntries(skipped.map((s) => [s.slot, s.why]));
    expect(Object.keys(why).sort()).toEqual(['tiktok2', 'x']);
    expect(why.x).toContain('X に動画');
    expect(why.tiktok2).toContain('【');
  });
  it('返信が前提の投稿・TikTok 2 に別の動画が無い・曜日の書き間違いは出さない', () => {
    const k = (posts, dow) => ({ days: [{ date: '12/7', dow, posts }] });
    const plan = (posts, dow) => publishPlan({ kit: k(posts, dow), monday: '2026-12-07', iso: '2026-12-07', media, approvals: ok });
    expect(plan({ xam: { text: '告知', reply: 'https://note.com/orime_app/n/x' } }).skipped[0].why).toContain('返信つき');
    expect(plan({ xam: { text: 'リンクは返信に。' } }).skipped[0].why).toContain('返信を前提');
    expect(plan({ tiktok2: { text: 'b' }, instagram: { text: 'a', video: 'ori-tsundoku' } }).skipped.find((s) => s.slot === 'tiktok2').why).toContain('TikTok 2');
    expect(plan({ xam: { text: 'a' } }, '日').skipped[0].why).toContain('曜日が違う');
    expect(plan({ xam: { text: 'a' } }, '月').jobs).toHaveLength(1);
  });
  it('外の文が紛れ込んだ印（https の無いリンク・@ の呼びかけ・外の連絡先への誘い）を止める', () => {
    expect(blockReason('くわしくは example.com/free で')).toContain('決まった所のほか');
    expect(blockReason('orime.vercel.app/lp から')).toBe(null);
    expect(blockReason('@someone さんに聞いて')).toContain('@');
    expect(blockReason('@orime_app のプロフィールから')).toBe(null);
    expect(blockReason('公式LINE に登録して')).toContain('外の連絡先');
    expect(blockReason('「1on1」とコメントすると、シートを DM で送ります。')).toBe(null);
    expect(blockReason('読書は投資。ver.2 の話')).toBe(null);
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
