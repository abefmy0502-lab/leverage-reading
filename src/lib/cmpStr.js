// ⚡ 日付・時刻の文字（ISO 形式「2026-12-16T09:00:00Z」・「2026-12」）を並べる比較（2026-12-16）。
//   同じ形の ISO の文字は、ふつうの大小比較で古い順・新しい順に並ぶ。localeCompare は言語ごとの並べ方の
//   辞書（ICU）を使うので遅く、起動の並べ替え（本・メモ・行動）で何百回も呼んでいた。書名・タグなど
//   日本語の並べ替えは下の cmpJa（localeCompare(…, 'ja') と同じ順）。
export function cmpStr(a, b) {
  const x = String(a ?? '');
  const y = String(b ?? '');
  return x < y ? -1 : (x > y ? 1 : 0);
}

// 書名・タグ・フォルダなど日本語の並べ替え（localeCompare(…, 'ja') と同じ順）。並べ方の辞書を 1 回だけ作って使い回す
// （localeCompare に 'ja' を渡すと呼ぶたびに作り直すので 5 倍ほど遅く、起動のフォルダの一覧で重かった・2026-12-16）。
let jaCollator = null;
export function cmpJa(a, b) {
  if (!jaCollator) {
    try { jaCollator = new Intl.Collator('ja'); } catch { jaCollator = { compare: (x, y) => x.localeCompare(y) }; }
  }
  return jaCollator.compare(String(a ?? ''), String(b ?? ''));
}
