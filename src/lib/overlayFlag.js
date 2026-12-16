// 🪟 シートが上に重なっている間の印（body[data-overlay]・2026-12-16）。
//   重なっている間は下のタブが見えないので、キーボードでタブを畳む動き（max-height と余白を毎コマ変える＝
//   毎コマ画面全体のスタイルと組み立てをやり直す）を省く（components.css）。いくつ重なっても最後が外れたら消す。
let count = 0;

export function holdOverlay() {
  if (typeof document === 'undefined' || !document.body) return () => {};
  count += 1;
  if (count === 1) document.body.setAttribute('data-overlay', '');
  let released = false;
  return () => {
    if (released) return;
    released = true;
    count = Math.max(0, count - 1);
    if (count === 0) document.body.removeAttribute('data-overlay');
  };
}
