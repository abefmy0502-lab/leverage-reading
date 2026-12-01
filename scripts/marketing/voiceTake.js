// 🎙 1 本の動画の声を「1 回で読んだ声」から切り分ける（2026-12-01 オーナー「音声のスピードや声のトーンが途中で変わっている・統一させたい・AI 感を消したい」）。
//   前は文ごとに別々に読み上げを頼んでいたので、文ごとに声の高さ・速さ・距離感が変わっていた（読み上げの AI は頼むたびに少し違う声で読む）。
//   いまは 1 本の動画の文を全部まとめて 1 回で読ませ、文と文の間の無音で切り分ける＝最初から最後まで同じ調子の声になる。
//   ここは計算だけ（voiceTake.test.js）。読み上げ・ffmpeg は voice.mjs。

/** 1 回で読ませる文（文の終わりに句点・文と文の間は改行 2 つ＝ひと呼吸あける） */
export function takeInput(spoken) {
  return spoken.map((t) => (/[。！？!?]$/.test(t) ? t : `${t.replace(/[、,]$/, '')}。`)).join('\n\n');
}

/** 文を読むのにかかる重さ（漢字は仮名より長く読む・記号と空白は数えない） */
export function speechWeight(text) {
  let w = 0;
  for (const ch of String(text || '')) {
    if (/[一-鿿々]/.test(ch)) w += 1.7;
    else if (/[぀-ヿー]/.test(ch)) w += 1;
    else if (/[A-Za-z0-9]/.test(ch)) w += 0.8;
  }
  return Math.max(1, w);
}

/** ffmpeg の silencedetect の表示 → [{ start, end, dur }]（終わりの無い最後の無音は total まで） */
export function parseSilences(stderr, total) {
  const out = [];
  let open = null;
  for (const line of String(stderr || '').split('\n')) {
    const s = line.match(/silence_start: (-?[\d.]+)/);
    if (s) { open = Math.max(0, Number(s[1])); continue; }
    const e = line.match(/silence_end: ([\d.]+)/);
    if (e && open != null) { const end = Number(e[1]); out.push({ start: open, end, dur: end - open }); open = null; }
  }
  if (open != null && Number.isFinite(total) && total > open) out.push({ start: open, end: total, dur: total - open });
  return out;
}

const DUR_W = 1; // 長い無音ほど文の切れ目らしい
const POS_W = 3; // 文の長さから見込んだ位置に近いほど切れ目らしい（全体の長さに対する割合で引く）

/**
 * 文の数 n に切り分ける。返す [{ start, end }]（秒・各文の声の範囲）か、切り分けられなければ null。
 * 文の長さ（speechWeight）から切れ目の位置を見込み、その近くの長い無音を順に選ぶ（動的計画法）。
 * 切ったあと、各文の長さが見込みと大きく違えば null（読み飛ばし・読み違いの疑い＝読み直す）。
 */
export function splitTake({ silences, total, weights, pad = { head: 0.06, tail: 0.22 } }) {
  const n = weights.length;
  if (!n || !(total > 0)) return null;
  const first = silences.find((s) => s.start <= 0.02);
  const last = [...silences].reverse().find((s) => s.end >= total - 0.02);
  const speechStart = first ? first.end : 0;
  const speechEnd = last && last !== first ? last.start : total;
  const span = speechEnd - speechStart;
  if (span <= 0) return null;
  const inner = silences.filter((s) => s !== first && s !== last && s.start > speechStart && s.end < speechEnd);
  const sum = weights.reduce((a, b) => a + b, 0);
  const expect = [];
  let acc = 0;
  for (let k = 0; k < n - 1; k += 1) { acc += weights[k]; expect.push(speechStart + (span * acc) / sum); }

  let cuts = [];
  if (n > 1) {
    if (inner.length < n - 1) return null;
    const m = inner.length;
    const score = (k, j) => DUR_W * inner[j].dur - (POS_W * Math.abs((inner[j].start + inner[j].end) / 2 - expect[k])) / span;
    const dp = Array.from({ length: n - 1 }, () => new Array(m).fill(-Infinity));
    const from = Array.from({ length: n - 1 }, () => new Array(m).fill(-1));
    for (let j = 0; j < m; j += 1) dp[0][j] = score(0, j);
    for (let k = 1; k < n - 1; k += 1) {
      let best = -Infinity; let bi = -1;
      for (let j = k; j < m; j += 1) {
        if (dp[k - 1][j - 1] > best) { best = dp[k - 1][j - 1]; bi = j - 1; }
        if (bi >= 0) { dp[k][j] = best + score(k, j); from[k][j] = bi; }
      }
    }
    let j = -1; let best = -Infinity;
    for (let x = 0; x < m; x += 1) if (dp[n - 2][x] > best) { best = dp[n - 2][x]; j = x; }
    if (j < 0) return null;
    for (let k = n - 2; k >= 0; k -= 1) { cuts.unshift(inner[j]); j = from[k][j]; }
  }

  const segs = [];
  for (let i = 0; i < n; i += 1) {
    const prev = cuts[i - 1];
    const next = cuts[i];
    const start = prev ? prev.end - Math.min(pad.head, prev.dur / 2) : Math.max(0, speechStart - pad.head);
    const end = next ? next.start + Math.min(pad.tail, next.dur / 2) : Math.min(total, speechEnd + pad.tail);
    segs.push({ start: round(start), end: round(end) });
  }
  // 見込みとの食い違いを確かめる（短い文は揺れが大きいので広めに）
  for (let i = 0; i < n; i += 1) {
    const want = (span * weights[i]) / sum;
    const got = segs[i].end - segs[i].start;
    const [lo, hi] = want < 1.2 ? [0.3, 3] : [0.5, 2];
    if (got < want * lo || got > want * hi) return null;
  }
  return segs;
}

const round = (x) => Math.round(x * 1000) / 1000;
