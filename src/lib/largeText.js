// 文字の大きさの設定が大きいとき（ルートの文字 22px 以上）。ShareSheet / ImportSheet / BookMemoEditor と同じ目安。
// 畳む見出しの右の要約（「書いてあります」「紹介・目次」「12 項目」など）は、文字が大きいときは出さない
// （見出しとシェブロンの間に押し込まれて「…」だけが残り、読めない・2026-10-11 点検）。
export const LARGE_TEXT_ROOT_PX = 22;

// ⚡ 答えは覚えておき、画面の大きさが変わったとき・アプリに戻ったとき（文字の大きさの設定を変えて戻ったとき）に
//   読み直す（描くたびに getComputedStyle で計算し直させていた＝メモのシートを開くたびに重かった・2026-12-16）。
let cached = null;
let watching = false;
function watch() {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  const reset = () => { cached = null; };
  try {
    window.addEventListener('resize', reset, { passive: true });
    window.addEventListener('orientationchange', reset, { passive: true });
    document.addEventListener('visibilitychange', reset);
  } catch { /* ignore */ }
}

export function isLargeText() {
  if (cached != null) return cached;
  try {
    if (typeof document === 'undefined') return false;
    watch();
    cached = parseFloat(getComputedStyle(document.documentElement).fontSize) >= LARGE_TEXT_ROOT_PX;
    return cached;
  } catch {
    return false;
  }
}
