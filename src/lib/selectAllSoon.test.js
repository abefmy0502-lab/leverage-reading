import { describe, it, expect, vi } from 'vitest';
import { selectAllSoon } from './selectAllSoon';

describe('selectAllSoon', () => {
  it('文字の欄は setSelectionRange で全部選ぶ（次の番で）', () => {
    vi.useFakeTimers();
    const el = { type: 'text', value: '120', select: vi.fn(), setSelectionRange: vi.fn() };
    vi.stubGlobal('document', { activeElement: el });
    selectAllSoon({ currentTarget: el });
    expect(el.setSelectionRange).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(el.setSelectionRange).toHaveBeenCalledWith(0, 3);
    expect(el.select).not.toHaveBeenCalled();
    vi.unstubAllGlobals(); vi.useRealTimers();
  });
  it('数の欄（type=number）は select()', () => {
    vi.useFakeTimers();
    const el = { type: 'number', value: '96', select: vi.fn(), setSelectionRange: vi.fn() };
    vi.stubGlobal('document', { activeElement: el });
    selectAllSoon({ currentTarget: el });
    vi.runAllTimers();
    expect(el.select).toHaveBeenCalledTimes(1);
    expect(el.setSelectionRange).not.toHaveBeenCalled();
    vi.unstubAllGlobals(); vi.useRealTimers();
  });
  it('空の欄・ほかへ移った欄では選ばない', () => {
    vi.useFakeTimers();
    const empty = { type: 'text', value: '', select: vi.fn(), setSelectionRange: vi.fn() };
    const moved = { type: 'text', value: '12', select: vi.fn(), setSelectionRange: vi.fn() };
    vi.stubGlobal('document', { activeElement: null });
    selectAllSoon({ currentTarget: empty });
    selectAllSoon({ currentTarget: moved });
    vi.runAllTimers();
    expect(empty.setSelectionRange).not.toHaveBeenCalled();
    expect(moved.setSelectionRange).not.toHaveBeenCalled();
    vi.unstubAllGlobals(); vi.useRealTimers();
  });
});
