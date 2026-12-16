import { describe, it, expect, vi } from 'vitest';
import { selectAllSoon } from './selectAllSoon';

describe('selectAllSoon', () => {
  it('値があり、まだその欄にいれば次の番で全部選ぶ', () => {
    vi.useFakeTimers();
    const el = { value: '96', select: vi.fn() };
    vi.stubGlobal('document', { activeElement: el });
    selectAllSoon({ currentTarget: el });
    expect(el.select).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(el.select).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals(); vi.useRealTimers();
  });
  it('空の欄・ほかへ移った欄では選ばない', () => {
    vi.useFakeTimers();
    const empty = { value: '', select: vi.fn() };
    const moved = { value: '12', select: vi.fn() };
    vi.stubGlobal('document', { activeElement: null });
    selectAllSoon({ currentTarget: empty });
    selectAllSoon({ currentTarget: moved });
    vi.runAllTimers();
    expect(empty.select).not.toHaveBeenCalled();
    expect(moved.select).not.toHaveBeenCalled();
    vi.unstubAllGlobals(); vi.useRealTimers();
  });
});
