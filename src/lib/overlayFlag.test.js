import { describe, it, expect } from 'vitest';
import { holdOverlay } from './overlayFlag';

describe('holdOverlay', () => {
  it('重なっている間だけ印を付け、最後が外れたら消す', () => {
    if (typeof document === 'undefined') return;
    const a = holdOverlay();
    const b = holdOverlay();
    expect(document.body.hasAttribute('data-overlay')).toBe(true);
    a();
    a();
    expect(document.body.hasAttribute('data-overlay')).toBe(true);
    b();
    expect(document.body.hasAttribute('data-overlay')).toBe(false);
  });
});
