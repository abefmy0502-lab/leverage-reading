import { describe, it, expect, vi } from 'vitest';
import { installKeepFocusVisible, isFormField } from './keepFocusVisible';

function fakeWin(active) {
  const winL = {}; const docL = {};
  const doc = {
    activeElement: active,
    addEventListener: (n, f) => { docL[n] = f; },
    removeEventListener: (n) => { delete docL[n]; },
  };
  const win = {
    document: doc, scrollY: 0,
    scrollTo: vi.fn(),
    addEventListener: (n, f) => { winL[n] = f; },
    removeEventListener: (n) => { delete winL[n]; },
    requestAnimationFrame: (f) => { f(); return 1; },
    cancelAnimationFrame: () => {},
  };
  return { win, doc, winL, docL };
}
const field = (extra = {}) => ({ tagName: 'TEXTAREA', closest: () => null, ...extra });

describe('installKeepFocusVisible', () => {
  it('Web では何もしない', () => {
    const { win, winL } = fakeWin(field());
    installKeepFocusVisible({ win, native: false });
    expect(Object.keys(winL)).toHaveLength(0);
  });

  it('キーボードが開ききったら、入力欄を箱の中だけで見せる（ページは送らない）', () => {
    const el = field();
    const { win, winL } = fakeWin(el);
    const reveal = vi.fn();
    installKeepFocusVisible({ win, native: true, reveal });
    winL['orime:native-keyboard-shown']();
    expect(reveal).toHaveBeenCalledWith(el, { gap: 16, fallback: false });
  });

  it('ページがずれていたら戻す', () => {
    const { win, winL } = fakeWin(field());
    win.scrollY = 120;
    installKeepFocusVisible({ win, native: true, reveal: () => {} });
    winL['orime:native-keyboard-shown']();
    expect(win.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it('開いたまま別の欄へ移ったときも見せる・閉じているときは動かさない', () => {
    const el = field();
    const { win, winL, docL } = fakeWin(el);
    const reveal = vi.fn();
    installKeepFocusVisible({ win, native: true, reveal });
    docL.focusin({ target: el });
    expect(reveal).not.toHaveBeenCalled();
    winL['orime:native-keyboard']({ detail: { open: true } });
    docL.focusin({ target: el });
    expect(reveal).toHaveBeenCalledTimes(1);
  });

  it('自分で送る入力欄（相談）は触らない', () => {
    const el = field({ closest: (s) => (s === '[data-keep-focus-own]' ? {} : null) });
    const { win, winL } = fakeWin(el);
    const reveal = vi.fn();
    installKeepFocusVisible({ win, native: true, reveal });
    winL['orime:native-keyboard-shown']();
    expect(reveal).not.toHaveBeenCalled();
  });
});

describe('isFormField', () => {
  it('文字を打つ欄だけ', () => {
    expect(isFormField({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isFormField({ tagName: 'INPUT', type: 'text' })).toBe(true);
    expect(isFormField({ tagName: 'INPUT', type: 'checkbox' })).toBe(false);
    expect(isFormField({ tagName: 'BUTTON' })).toBe(false);
  });
});
