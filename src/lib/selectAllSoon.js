// 入力欄を押したら中身を全部選ぶ（打てばそのまま置き換わる）。ページ番号のように既定値が入っている欄に使う（2026-12-16）。
//   iOS Safari は押した直後に選びを外すので、次の番（setTimeout 0）で選ぶ。文字の欄は setSelectionRange も使う
//   （iOS は select() だけだと選びが付かないことがある・2026-12-17）。type="number" は setSelectionRange が使えないので select()。
//   空の欄では何もしない。
export function selectAllSoon(e) {
  const el = e?.currentTarget;
  if (!el || !String(el.value || '')) return;
  setTimeout(() => {
    try {
      if (document.activeElement !== el) return;
      if (el.type !== 'number' && typeof el.setSelectionRange === 'function') {
        try { el.setSelectionRange(0, String(el.value || '').length); return; } catch { /* number などは下へ */ }
      }
      el.select();
    } catch { /* ignore */ }
  }, 0);
}
