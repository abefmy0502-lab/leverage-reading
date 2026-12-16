// 入力欄を押したら中身を全部選ぶ（打てばそのまま置き換わる）。ページ番号のように既定値が入っている欄に使う（2026-12-16）。
//   iOS Safari は押した直後に選びを外すので、次の番（setTimeout 0）で選ぶ。type="number" でも select() は効く。
//   空の欄では何もしない。
export function selectAllSoon(e) {
  const el = e?.currentTarget;
  if (!el || !String(el.value || '')) return;
  setTimeout(() => {
    try { if (document.activeElement === el) el.select(); } catch { /* ignore */ }
  }, 0);
}
