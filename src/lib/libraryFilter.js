// 📚 すべての本の絞り込みと並び（App.jsx の filtered・2026-10-11 にここへ出した＝テストで確かめる）。
//   状態・フォルダ・評価（★いくつ以上）・分野（tagFilter＝どれか 1 つ）・検索で絞り、sortBy で並べる。
//   分野やフォルダで絞ったまま「評価順」に並べられる（分野ごと・フォルダごとの評価の見方・2026-10-11 オーナー）。
//   hits: 検索で見つかった本（Map<id, { rank }>）。あるときは見つかった順（並び替えより言葉が合う本を先に）。

// 「積読・読書中」（手元にあって、読み終えていない本）をまとめて絞る印（記録の分野の切り替えから開いたとき・2026-11-26）。
import { cmpStr } from './cmpStr';

export const STATUS_ACTIVE = 'active';
export const ACTIVE_STATUS_LABEL = '積読・読書中';
// 🗄 アーカイブ（2026-11-26）: アーカイブした本は、ふだんの一覧（すべて・各状態）には出さず、この印のときだけ並べる。
export const STATUS_ARCHIVED = 'archived';
export const ARCHIVED_LABEL = 'アーカイブ';
export const statusMatches = (status, statusFilter) => (
  statusFilter === 'all' || (statusFilter === STATUS_ACTIVE ? (status === 'before' || status === 'reading') : status === statusFilter)
);

export function matchesLibraryFilters(b, { statusFilter = 'all', folderFilter = null, minRating = 0, tagFilter = [], hits = null } = {}) {
  if (statusFilter === STATUS_ARCHIVED) { if (!b.archivedAt) return false; }
  else if (b.archivedAt || !statusMatches(b.status, statusFilter)) return false;
  if (folderFilter && !((b.collections || []).includes(folderFilter))) return false;
  if (minRating > 0 && (b.rating || 0) < minRating) return false;
  if (tagFilter.length > 0) {
    const bt = (b.tags || []).map((t) => (t || '').toLowerCase());
    if (!tagFilter.some((t) => bt.includes(String(t).toLowerCase()))) return false;
  }
  return !hits || hits.has(b.id);
}

export function sortLibraryBooks(list, sortBy = 'updated') {
  const titleKey = (b) => (b.title || '').toLowerCase();
  const created = (b) => b.created_at || b.startDate || '';
  const updated = (b) => b.updated_at || b.startDate || b.doneDate || '';
  const sorted = [...list];
  if (sortBy === 'title') {
    // 書名順は今の並び（Intl の日本語の照合＝英数字 → ひらがな・カタカナ（同じ読みは並べて・あいうえお順）→ 漢字）のまま
    //   （2026-10-11 判断）。漢字の書名を読みで並べるには本ごとの読み（フリガナ）が要るが、books に読みの列が無い。
    //   読みが取れるのは本の検索で楽天から選んだ本だけ（titleKana）で、手で入れた本・取り込んだ本・今までの本には無い。
    //   新しい列・保存・取り込み・前からある本の読みの取り直しが要り、読みのある本と無い本が混ざると並びがかえって乱れるので見送った。
    sorted.sort((a, b) => titleKey(a).localeCompare(titleKey(b), 'ja'));
  } else if (sortBy === 'rating') {
    // 評価の高い順（未評価＝0 は最後）・同じ評価は更新の新しい順
    sorted.sort((a, b) => (b.rating || 0) - (a.rating || 0) || cmpStr(updated(b), updated(a)));
  } else if (sortBy === 'created') {
    sorted.sort((a, b) => cmpStr(created(b), created(a)));
  } else {
    sorted.sort((a, b) => cmpStr(updated(b), updated(a)));
  }
  return sorted;
}

export function filterLibraryBooks(books, { sortBy = 'updated', ...filters } = {}) {
  const list = (Array.isArray(books) ? books : []).filter((b) => matchesLibraryFilters(b, filters));
  if (filters.hits) return list.sort((a, b) => filters.hits.get(a.id).rank - filters.hits.get(b.id).rank);
  return sortLibraryBooks(list, sortBy);
}

// フォルダごとの冊数（名前順）。フォルダのチップの行・フォルダに入れるシートで使う。
export function folderCounts(books) {
  const counts = new Map();
  (Array.isArray(books) ? books : []).forEach((b) => (b.collections || []).forEach((c) => {
    const n = (c || '').trim();
    if (n) counts.set(n, (counts.get(n) || 0) + 1);
  }));
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ja')).map(([name, count]) => ({ name, count }));
}
