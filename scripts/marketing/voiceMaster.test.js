import { describe, it, expect } from 'vitest';
import { parseLoudnorm, masterFilter, LOUD } from './voice.mjs';

describe('音の大きさ（SNS の基準）', () => {
  it('loudnorm の測った値を拾う', () => {
    const err = 'xx\n[Parsed_loudnorm_0 @ 0x1]\n{\n\t"input_i" : "-23.41",\n\t"input_tp" : "-6.02",\n\t"input_lra" : "4.30",\n\t"input_thresh" : "-33.80",\n\t"target_offset" : "0.12"\n}\n';
    expect(parseLoudnorm(err)).toEqual({ i: -23.41, tp: -6.02, lra: 4.3, thresh: -33.8, offset: 0.12 });
    expect(parseLoudnorm('nothing')).toBeNull();
  });
  it('測れたら 2 回目の値で合わせ、最後に上限で抑える', () => {
    const f = masterFilter({ i: -23, tp: -6, lra: 4, thresh: -33, offset: 0 });
    expect(f).toContain(`loudnorm=${LOUD}:measured_I=-23`);
    expect(f).toContain('linear=true');
    expect(f).toContain('alimiter');
    expect(masterFilter(null)).toMatch(/^loudnorm=I=-14/);
  });
});
