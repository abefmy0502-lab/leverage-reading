import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { rowsToPosts, diagnosePost, summarizePlatform, judgeExperiments, readExperiments, reviewMarkdown, keepWrittenTail, REVIEW_MARK } from './snsReview.js';

const IG_COLS = ['date', 'text', 'url', 'views', 'reach', 'likes', 'comments', 'saves', 'shares', 'avgWatch', 'duration', 'retention', 'skipRate'];

describe('SNS の振り返りと軌道修正', () => {
  it('Metricool の行を投稿にし、1 行目だけ残す', () => {
    const [p] = rowsToPosts([['20261202140043', '前に読んだ本に。\n二行目', 'u', '94', '86', '2', '0', '0', '0', '2.999', null, null, '77.0']], IG_COLS, 'instagram');
    expect(p).toMatchObject({ date: '2026-12-02', hook: '前に読んだ本に。', reach: 86, avgWatch: 2.999, skipRate: 77 });
    expect(diagnosePost(p)).toMatchObject({ reach: false, hook: false, keep: false, talk: false });
  });
  it('動画の場は「見られる」を「届く」より先に課題にする・文の場は「届く」から', () => {
    const weakVideo = rowsToPosts([['20261201', 'a', 'u', '100', '100', '0', '0', '0', '0', '3', null, null, '70']], IG_COLS, 'instagram');
    expect(summarizePlatform('instagram', weakVideo).weakest).toBe('hook');
    const th = rowsToPosts([['20261201', 'a', '6', null, '1', null, null]], ['date', 'text', 'views', 'likes', 'replies', 'reposts', 'shares'], 'threads');
    expect(summarizePlatform('threads', th).weakest).toBe('reach');
    expect(summarizePlatform('threads', th).coverage).toBe(1);
    const thin = rowsToPosts([['20261201', 'a', null, null, '1', null, null], ['20261202', 'b', '3', null, '1', null, null]], ['date', 'text', 'views', 'likes', 'replies', 'reposts', 'shares'], 'threads');
    expect(summarizePlatform('threads', thin).coverage).toBe(0.5);
    const good = rowsToPosts([['20261201', 'a', 'u', '900', '800', '40', '3', '10', '5', '9', null, null, '30']], IG_COLS, 'instagram');
    expect(summarizePlatform('instagram', good).weakest).toBe(null);
  });
  it('前の週の実験を、目標・前の値と比べて判定する', () => {
    const s = [{ platform: 'instagram', medianSkip: 48, medianAvgWatch: 5.2 }];
    const j = judgeExperiments([
      { platform: 'instagram', metric: 'medianSkip', before: 62, target: 50, dir: 'down', change: '出だし' },
      { platform: 'instagram', metric: 'medianAvgWatch', before: 4.8, target: 6, dir: 'up', change: '短く' },
      { platform: 'tiktok', metric: 'medianAvgWatch', before: 4, target: 6, dir: 'up', change: 'x' },
    ], s);
    expect(j.map((x) => x.verdict)).toEqual(['続ける（目標に届いた）', 'もう 1 週（良くなったが目標に届かない）', '判定できない（数字が無い）']);
  });
  it('実験の週が終わって 3 日たつまでは判定しない・判定はその週の投稿だけで', () => {
    const e = [{ platform: 'instagram', metric: 'medianSkip', before: 62, target: 50, dir: 'down', change: '出だし', week: '2026-12-07' }];
    const early = judgeExperiments(e, [{ platform: 'instagram', medianSkip: 90 }], { today: '2026-12-12' });
    expect(early[0]).toMatchObject({ pending: true });
    expect(early[0].verdict).toContain('判定はまだ');
    const weeks = [];
    const late = judgeExperiments(e, [{ platform: 'instagram', medianSkip: 90 }], { today: '2026-12-19', summariesFor: (f, t) => { weeks.push([f, t]); return [{ platform: 'instagram', medianSkip: 45 }]; } });
    expect(weeks).toEqual([['2026-12-07', '2026-12-13']]);
    expect(late[0].verdict).toContain('続ける');
  });
  it('振り返りの md から実験を読み、数字の表を書く', () => {
    expect(readExperiments('前\n```json experiments\n[{"id":"a"}]\n```\n後')).toEqual([{ id: 'a' }]);
    expect(readExperiments('なし')).toEqual([]);
    const md = reviewMarkdown({ today: '2026-12-03', from: '2026-11-27', to: '2026-12-03', summaries: [{ platform: 'instagram', posts: 1, reach: 86, medianReach: 86, medianAvgWatch: 3, medianSkip: 77, keepPer1000: 0, talkPerPost: 0, followersGained: null, weakest: 'hook' }], judged: [] });
    expect(md).toContain('| Instagram（リール） | 1 | 86・86 | 3 | 77% | 0 | 0 | — | **見られる** |');
    expect(md).toContain('## 8. 来週の打ち手と実験');
  });
  it('作り直しても、Claude が書いた打ち手は消えない', () => {
    const old = `# 前\n${REVIEW_MARK}\n\n### 課題 1\n打ち手`;
    expect(keepWrittenTail(`# 新\n${REVIEW_MARK}\n`, old)).toContain('### 課題 1\n打ち手');
    expect(keepWrittenTail(`# 新\n${REVIEW_MARK}\n`, '')).toBe(`# 新\n${REVIEW_MARK}\n`);
  });
  it('はじめの振り返り（2026-12-03）に、来週の実験が機械で読める形で入っている', () => {
    const ex = readExperiments(readFileSync('company/weekly/review-sns-2026-12-03.md', 'utf8'));
    expect(ex.length).toBeGreaterThan(0);
    for (const e of ex) expect(e).toMatchObject({ platform: expect.any(String), metric: expect.any(String), target: expect.any(Number), dir: expect.stringMatching(/^(up|down)$/), week: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
  });
});
