import { describe, it, expect } from 'vitest';
import { parseTags, lengthTag, timeTag, scorePosts, tagStats, allocate, learnMarkdown, readPlan, HOOK_TYPES } from './snsLearn.js';

const vid = (i, tags, m) => ({ platform: 'instagram', url: `u${i}`, tags, reach: 100, avgWatch: 4, saves: 0, shares: 0, ...m });

describe('型ごとの学びと来週の配分', () => {
  it('印の行を読む（決まった次元だけ）', () => {
    expect(parseTags('印：出だし=数字・テーマ=積読・形=動画・長さ=短・色=赤')).toEqual({ 出だし: '数字', テーマ: '積読', 形: '動画', 長さ: '短' });
    expect(lengthTag(15)).toBe('短'); expect(lengthTag(30)).toBe('中'); expect(lengthTag(45)).toBe('長');
    expect(timeTag('20261202140043')).toBe('昼'); expect(timeTag('2026-12-02T21:00:00+09:00')).toBe('夜');
  });
  it('点は場の中央値を 1.0 にした倍率・見続けた秒数が倍なら点が上がる', () => {
    const s = scorePosts([vid(1, {}, {}), vid(2, {}, {}), vid(3, {}, { avgWatch: 8, reach: 200 })]);
    expect(s[0].score).toBe(1);
    expect(s[2].score).toBeGreaterThan(1.5);
  });
  it('少ない本数は「判断できない」・4 本以上で勝ち負け', () => {
    const posts = [];
    for (let i = 0; i < 4; i += 1) posts.push(vid(i, { 出だし: '数字' }, { avgWatch: 8, reach: 200 }));
    for (let i = 4; i < 8; i += 1) posts.push(vid(i, { 出だし: 'あるある' }, { avgWatch: 2, reach: 50 }));
    posts.push(vid(9, { 出だし: '問い' }, { avgWatch: 20, reach: 900 }));
    for (let i = 10; i < 16; i += 1) posts.push(vid(i, {}, {})); // 印の無いふつうの投稿（中央値をつくる）
    const st = tagStats(scorePosts(posts), '出だし');
    const by = Object.fromEntries(st.map((s) => [s.value, s.verdict]));
    expect(by).toEqual({ 数字: '勝ち', あるある: '負け', 問い: '判断できない' });
  });
  it('配分は勝ち型を多め・負けは出さない・試していない型を 1 割', () => {
    const st = [{ value: '数字', n: 6, shrunk: 1.4, verdict: '勝ち' }, { value: '問い', n: 5, shrunk: 1.1, verdict: 'ふつう' }, { value: 'あるある', n: 5, shrunk: 0.6, verdict: '負け' }];
    const plan = allocate({ stats: st, slots: 10 });
    const count = (v) => plan.filter((p) => p.value === v).length;
    expect(plan).toHaveLength(10);
    expect(count('数字')).toBe(6); expect(count('問い')).toBe(3); expect(count('あるある')).toBe(0);
    expect(HOOK_TYPES).toContain(plan[9].value);
  });
  it('まだ判断できないうちは、型を広く回す', () => {
    const plan = allocate({ stats: [], slots: 7 });
    expect(new Set(plan.map((p) => p.value)).size).toBe(7);
  });
  it('振り返りの節と、キット作りが読む配分の JSON', () => {
    const md = learnMarkdown({ scored: scorePosts([vid(1, { 出だし: '数字' }, {})]), slotsPerPlatform: { instagram: 7, tiktok: 14 } });
    expect(md).toContain('**出だし**: 数字');
    const plan = readPlan(md);
    expect(plan.instagram).toHaveLength(7);
    expect(plan.tiktok).toHaveLength(14);
  });
});
