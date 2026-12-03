// 🖼 アプリなしで作れる 1 枚（/card・2026-12-03 オーナー承認・company/sns-spread-strategy-2026-12-03.md §21 の提案 2）。
//   画面の部品（card.js）から使う、純粋な計算だけ（テストは scripts/cardCore.test.js）。
//   入れた書名・一行は端末の中で画像にするだけで、どこにも送らない。

export const SITE = 'https://orime.vercel.app';
export const LIMITS = { title: 60, author: 40, line: 80, five: 40 };

// 型: year＝今年の一冊と、その一行（12 月）／five＝名刺代わりのビジネス書 5 選（1 月から）
export const TEMPLATES = ['year', 'five'];

export function clean(s, max) {
  return String(s ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

// 書名の『』「」は外して受け取る（こちらで『』を付ける）
export function cleanTitle(s) {
  return clean(s, LIMITS.title).replace(/^[『「]+|[』」]+$/g, '').trim();
}

// 行の頭に置かない字（句読点・閉じかっこ・小さい字・長音）
const NO_START = '、。，．・：；？！」』）】〉》ー〜ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ';
// 行の終わりに置かない字（開きかっこ）
const NO_END = '「『（【〈《';

// 幅を測る関数 measure(text) で、maxWidth に収まるよう 1 字ずつ折り返す（日本語向けの簡単な禁則つき）。
export function wrapText(text, maxWidth, measure, maxLines = Infinity) {
  const chars = [...String(text ?? '')];
  const lines = [];
  let cur = '';
  for (let i = 0; i < chars.length; i += 1) {
    const ch = chars[i];
    const next = cur + ch;
    if (cur && measure(next) > maxWidth) {
      // 行頭禁則：この字を前の行の終わりにぶら下げる
      if (NO_START.includes(ch)) { lines.push(next); cur = ''; continue; }
      // 行末禁則：前の行の終わりの開きかっこは次の行へ
      let carry = '';
      while (cur && NO_END.includes(cur.slice(-1))) { carry = cur.slice(-1) + carry; cur = cur.slice(0, -1); }
      lines.push(cur);
      cur = carry + ch;
    } else {
      cur = next;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = kept[maxLines - 1].replace(/.$/u, '…');
    return kept;
  }
  return lines;
}

// 共有の文（画像に入れたものと同じ中身＋ハッシュタグ＋このページの URL）。
export function shareText(template, data, now = new Date()) {
  const url = `${SITE}/card?utm_source=card&utm_campaign=${template}`;
  if (template === 'five') {
    const titles = (data.titles || []).map(cleanTitle).filter(Boolean);
    return [
      '#名刺代わりのビジネス書5選',
      ...titles.map((t, i) => `${i + 1}. 『${t}』`),
      '',
      url,
    ].join('\n');
  }
  const title = cleanTitle(data.title);
  const author = clean(data.author, LIMITS.author);
  const line = clean(data.line, LIMITS.line);
  return [
    `${now.getFullYear()}年の一冊は『${title}』${author ? `（${author}）` : ''}。`,
    line ? `「${line}」` : '',
    '',
    '#今年の一冊 #今年の一行',
    url,
  ].filter((x, i, arr) => !(x === '' && arr[i - 1] === '')).join('\n').replace(/^\n+/, '');
}

// 画像を作れるか（足りない所の文・無ければ空）
export function missing(template, data) {
  if (template === 'five') {
    const n = (data.titles || []).map(cleanTitle).filter(Boolean).length;
    return n >= 1 ? '' : '書名を 1 冊以上入れてください。';
  }
  return cleanTitle(data.title) ? '' : '書名を入れてください。';
}

export function fileName(template, now = new Date()) {
  const d = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  return template === 'five' ? `orime-5books-${d}.png` : `orime-book-of-the-year-${d}.png`;
}
