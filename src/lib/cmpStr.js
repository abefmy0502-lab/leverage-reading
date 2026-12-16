// ⚡ 日付・時刻の文字（ISO 形式「2026-12-16T09:00:00Z」・「2026-12」）を並べる比較（2026-12-16）。
//   同じ形の ISO の文字は、ふつうの大小比較で古い順・新しい順に並ぶ。localeCompare は言語ごとの並べ方の
//   辞書（ICU）を使うので遅く、起動の並べ替え（本・メモ・行動）で何百回も呼んでいた。書名・タグなど
//   日本語の並べ替えは今までどおり localeCompare(…, 'ja') を使う。
export function cmpStr(a, b) {
  const x = String(a ?? '');
  const y = String(b ?? '');
  return x < y ? -1 : (x > y ? 1 : 0);
}
