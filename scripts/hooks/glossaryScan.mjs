// 📖 画面の文に GLOSSARY の「使わない表記」が入っていないかを探す（2026-12-01・scripts/hooks/post-edit.mjs から呼ぶ）。
// コメントを除いた残り（文字列と JSX の文）だけを見る。日本語の語は識別子に出ないので、コメントの外で当たれば画面の文。
// 止めない・直さない。見つけた行を返すだけ。

// 正しい言葉の一部として当たるもの（例: 「もう一度お試しください」・Kindle の「ノートブック」・「フリーランス」）。
const ALLOWED_COMPOUNDS = ['お試しくださ', 'ノートブック', 'フリーランス', 'フリーワード', 'フリーダイヤル', 'スケジュールされたタスク'];

/** コメントを空白に置き換える（行の数は保つ）。文字列・テンプレート・正規表現の中は残す。 */
export function stripComments(src) {
  const s = String(src || '');
  let out = '';
  let i = 0;
  const n = s.length;
  const regexPrev = /[(,=:[!&|?{};+\-*%<>~^]/;
  let lastSig = '';
  while (i < n) {
    const c = s[i];
    const d = s[i + 1];
    if (c === '/' && d === '/') {
      while (i < n && s[i] !== '\n') { out += ' '; i += 1; }
      continue;
    }
    if (c === '/' && d === '*') {
      out += '  '; i += 2;
      while (i < n && !(s[i] === '*' && s[i + 1] === '/')) { out += s[i] === '\n' ? '\n' : ' '; i += 1; }
      if (i < n) { out += '  '; i += 2; }
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const q = c;
      out += c; i += 1;
      while (i < n && s[i] !== q) {
        if (s[i] === '\\' && i + 1 < n) { out += s[i] + s[i + 1]; i += 2; continue; }
        if (q !== '`' && s[i] === '\n') break; // 閉じていない（JSX の文の ' など）＝行の終わりで戻す
        out += s[i]; i += 1;
      }
      if (i < n && s[i] === q) { out += q; i += 1; }
      lastSig = q;
      continue;
    }
    if (c === '/' && (lastSig === '' || regexPrev.test(lastSig))) {
      // 正規表現の literal（閉じる / まで・[] の中の / は数えない）
      let j = i + 1;
      let inClass = false;
      while (j < n && s[j] !== '\n') {
        if (s[j] === '\\') { j += 2; continue; }
        if (s[j] === '[') inClass = true;
        else if (s[j] === ']') inClass = false;
        else if (s[j] === '/' && !inClass) break;
        j += 1;
      }
      if (j < n && s[j] === '/') {
        out += s.slice(i, j + 1); i = j + 1; lastSig = '/';
        continue;
      }
    }
    out += c;
    if (!/\s/.test(c)) lastSig = c;
    i += 1;
  }
  return out;
}

/** 使わない表記が出る行を返す: [{ line, word, text }]。 */
export function findGlossaryNg(src, words) {
  const lines = stripComments(src).split('\n');
  const hits = [];
  lines.forEach((raw, idx) => {
    let text = raw;
    for (const ok of ALLOWED_COMPOUNDS) text = text.split(ok).join('　'.repeat(ok.length));
    for (const w of words) {
      if (text.includes(w)) hits.push({ line: idx + 1, word: w, text: raw.trim().slice(0, 60) });
    }
  });
  return hits;
}
