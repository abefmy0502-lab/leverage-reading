// ⌨️ iPhone のアプリで、キーボードが開いたら入力欄を見える所へ送る（2026-11-29 オーナー「この本から得たいことを押すと、画面がガタガタする」）。
//
// アプリは「上の行 → 中を送れる箱 → 下に固定の保存」の形で、ページそのものは送らない（index.css の html/body/#root）。
// キーボードが開くと、iOS は入力欄を見せようとしてページ全体を上へずらし、そのあとアプリの高さが縮んで戻る＝ガタガタ。
// しかも中の箱は送られないので、欄が「保存」の帯やキーボードの裏に隠れたままになっていた。
// ページのずれは capacitor.config.json の ios.scrollEnabled: false で起きないようにし、ここでは
// キーボードが開ききったあと（keyboardDidShow）と、開いたまま別の欄へ移ったときに、いちばん近い箱の中だけを送る。
// Web では何もしない（Safari は lib/viewportFit.js が受け持つ）。
import { revealInScroller } from './motion';

const KEYBOARD_EVENT = 'orime:native-keyboard';
const SHOWN_EVENT = 'orime:native-keyboard-shown';

export const isFormField = (el) => {
  if (!el || !el.tagName) return false;
  const t = el.tagName;
  if (t === 'TEXTAREA') return true;
  if (t === 'INPUT') return !['checkbox', 'radio', 'button', 'submit', 'range', 'file', 'color', 'reset', 'image', 'hidden'].includes((el.type || '').toLowerCase());
  return !!el.isContentEditable;
};

export function installKeepFocusVisible({ win = typeof window !== 'undefined' ? window : null, native = false, reveal = revealInScroller } = {}) {
  if (!win || !native) return () => {};
  const doc = win.document;
  let open = false;
  let raf = 0;
  const run = () => {
    raf = 0;
    // ページは送らない作り。何かの拍子にずれていたら戻す。
    if (win.scrollY) { try { win.scrollTo(0, 0); } catch { /* ignore */ } }
    const el = doc.activeElement;
    if (!isFormField(el) || el.closest?.('[data-keep-focus-own]')) return;
    reveal(el, { gap: 16, fallback: false });
  };
  const schedule = () => { if (!raf) raf = win.requestAnimationFrame(run); };
  const onKeyboard = (e) => { open = !!e?.detail?.open; };
  const onShown = () => { open = true; schedule(); };
  // 開いたまま別の欄へ移った（キーボードは開き直さないので keyboardDidShow が来ない）。
  const onFocusIn = (e) => { if (open && isFormField(e.target)) schedule(); };
  win.addEventListener(KEYBOARD_EVENT, onKeyboard);
  win.addEventListener(SHOWN_EVENT, onShown);
  doc.addEventListener('focusin', onFocusIn);
  return () => {
    win.removeEventListener(KEYBOARD_EVENT, onKeyboard);
    win.removeEventListener(SHOWN_EVENT, onShown);
    doc.removeEventListener('focusin', onFocusIn);
    if (raf) win.cancelAnimationFrame(raf);
  };
}
