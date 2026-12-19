// 📤 自分のメモを文字で送る（2026-12-19 オーナー「自分のメモを共有時に送られるようにして」→「両方」）。
//   ① メモ 1 件（メモの「…」→「このメモを送る」）
//   ② 本のメモをまとめて（本の詳細の「…」→「メモをまとめて送る」）
//   送るのは本人が押したときだけ（書名とお店のリンクを送る＝shareBook は、今までどおりメモを入れない）。
//   画像は作らない＝LINE・メール・メモのアプリなどへ文のまま。AI は使わない。

// 送る文の長さの上限（LINE・メールで切れない長さ・X は各アプリで直してもらう）。
export const MEMO_SHARE_MAX = 3000;

const clean = (s) => String(s || '').replace(/\r/g, '').trim();
// まとめて送るときは 1 件を 1 行に（改行は空白に）。
const oneLine = (s) => clean(s).replace(/\s*\n+\s*/g, ' ');
const pageOf = (m) => (Number.isFinite(m?.pageNumber) && m.pageNumber > 0 ? m.pageNumber : null);

function bookLine(book) {
  const t = clean(book?.title);
  if (!t) return '';
  const a = clean(book?.author);
  return `『${t}』${a ? `（${a}）` : ''}`;
}

function tail(link) {
  const url = clean(link);
  return ['#orime', ...(url ? [url] : [])];
}

// ① メモ 1 件。本文はそのまま（改行も残す）・下に『書名』p.N より。
export function buildMemoShareText({ memo, book, link = '' } = {}) {
  const body = clean(memo?.text);
  if (!body) return '';
  const p = pageOf(memo);
  const t = clean(book?.title);
  const from = t ? `『${t}』${p ? `p.${p} ` : ''}より` : (p ? `p.${p} より` : '');
  return [body, '', ...(from ? [from] : []), ...tail(link)].join('\n');
}

// ページ順（ページの無いメモは後ろ・その中は書いた順）。
export function orderMemosForShare(memos = []) {
  const time = (m) => {
    const v = Date.parse(m?.createdAt || m?.created_at || '');
    return Number.isFinite(v) ? v : 0;
  };
  return [...memos].sort((a, b) => {
    const pa = pageOf(a);
    const pb = pageOf(b);
    if (pa != null && pb != null && pa !== pb) return pa - pb;
    if ((pa == null) !== (pb == null)) return pa == null ? 1 : -1;
    return time(a) - time(b);
  });
}

// ② 本のメモをまとめて。入りきらない分は「ほか N 件」。
export function buildBookMemosShareText({ book, memos = [], link = '', max = MEMO_SHARE_MAX } = {}) {
  const list = orderMemosForShare((Array.isArray(memos) ? memos : []).filter((m) => clean(m?.text)));
  if (!list.length) return { text: '', included: 0, total: 0 };
  const head = bookLine(book);
  const lines = [head ? `${head}を読んで残したメモ` : '読んで残したメモ', ''];
  const foot = ['', ...tail(link)];
  const fixed = [...lines, ...foot].join('\n').length + 16; // 「ほか N 件」の分も空けておく
  let used = 0;
  let included = 0;
  for (const m of list) {
    const p = pageOf(m);
    const line = `・${oneLine(m.text)}${p ? `（p.${p}）` : ''}`;
    if (fixed + used + line.length + 1 > max) {
      if (included === 0) {
        // 1 件目から長すぎるときは、その 1 件を切って入れる。
        const room = Math.max(20, max - fixed - 2);
        lines.push(`${line.slice(0, room)}…`);
        included = 1;
      }
      break;
    }
    lines.push(line);
    used += line.length + 1;
    included += 1;
  }
  const rest = list.length - included;
  if (rest > 0) lines.push(`ほか ${rest} 件`);
  return { text: [...lines, ...foot].join('\n'), included, total: list.length };
}
