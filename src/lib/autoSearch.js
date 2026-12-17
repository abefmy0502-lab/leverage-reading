// 🔎 本の検索を、打つのが止まったら自動で（2026-12-17 オーナー承認・操作テスト「打ち終えて待っても何も出ず、壊れていると思う」）。
//   探すかどうかの判定だけ（画面の待ち時間は hooks/useAutoSearch.js）。
//   - 空・1 文字は探さない（「嫌」だけで書店に聞かない＝書店の検索の回数を増やしすぎない）
//   - 数字（とハイフン）だけのときは ISBN の桁（10 か 13）がそろってから
//   - いま出ている結果と同じ言葉なら探し直さない
export const AUTO_SEARCH_DELAY_MS = 800;

const norm = (raw) => String(raw || '').normalize('NFKC').replace(/\s+/g, ' ').trim();

export function shouldAutoSearch(raw, lastQuery = '') {
  const q = norm(raw);
  if (!q) return false;
  if (q === norm(lastQuery)) return false;
  const compact = q.replace(/[-\s]/g, '');
  if (/^[\dXx]+$/.test(compact) && /^\d/.test(compact)) return compact.length === 10 || compact.length === 13;
  return [...q].length >= 2;
}
