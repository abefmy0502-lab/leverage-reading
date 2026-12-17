// ⌨️ iPhone で「押したあとに出てくる欄」にキーボードを出す（2026-12-17）。
//   iOS Safari（と WKWebView）は、押した瞬間の流れの外で欄に focus してもキーボードを出さない。そこで押した瞬間に
//   見えない仮の欄へ focus してキーボードを開き、本物の欄が描けたらそこへ focus を移す（キーボードは開いたまま）。
//   使い方: const release = primeKeyboard();（押したときに同期で）→ 本物の欄を focus したら release()。
//   本物の欄へ移らないまま 3 秒たったら、仮の欄は自分で片づける（キーボードも閉じる）。
export function primeKeyboard() {
  if (typeof document === 'undefined' || !document.body) return () => {};
  const el = document.createElement('input');
  el.type = 'text';
  el.setAttribute('aria-hidden', 'true');
  // 印: 開いたシート・画面のフォーカストラップ（hooks/useFocusTrap.js）は、この欄からはカーソルを奪わない（奪うとキーボードが閉じる）。
  el.setAttribute('data-keyboard-primer', '');
  el.tabIndex = -1;
  // 画面の中（iOS は画面の外の欄だとキーボードを出さないことがある）・見えない・押せない・拡大させない 16px
  el.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;font-size:16px;border:0;padding:0;';
  document.body.appendChild(el);
  try { el.focus({ preventScroll: true }); } catch { /* ignore */ }
  let done = false;
  const release = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    try { el.remove(); } catch { /* ignore */ }
  };
  const timer = setTimeout(() => {
    if (document.activeElement === el) { try { el.blur(); } catch { /* ignore */ } }
    release();
  }, 3000);
  return release;
}
