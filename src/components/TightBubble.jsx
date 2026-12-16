// 💬 文字に沿って縮む吹き出し（相談の「あなたの相談」）。
//
// 折り返した文は、いちばん長い行より右が空いたまま（最大幅 85% のまま）になる。
// 描く前（useLayoutEffect）に文字の行の箱（Range.getClientRects）を測り、
// 幅を「いちばん長い行＋左右の内側余白」に詰める。測るのは文と使える幅が変わったときだけ。
// 詰めたことで折り返しが変わった（行が増えた）ときは、詰めずに元の幅へ戻す。
//
// 文節での折り返し: iOS の Safari は word-break: auto-phrase を知らないので、
// BudouX で文節の切れ目に <wbr> を入れ、word-break: keep-all で切れ目でだけ折り返す
// （App.jsx の書名・相談の相談例と同じ）。1 文節が行より長いときだけ中で折る。

import { useLayoutEffect, useRef } from 'react';
import { loadDefaultJapaneseParser } from 'budoux';

let parser = null;
const getParser = () => {
  if (!parser) parser = loadDefaultJapaneseParser();
  return parser;
};

// 文節の中の半角の空き（「結論から 3 行で」の「3 行」・「1on1 は」）は、word-break: keep-all でも
// 折り返しの機会になり「3 ／行で送る」と数と助数詞が割れていた（2026-10-04）。日本語を含む短い文節の
// 内側の空きだけを、折り返さない空き（U+00A0）にする（文節の頭と終わりの空き・英文だけの文節はそのまま）。
const CJK = /[぀-ヿ㐀-鿿＀-￯]/;
const MAX_GLUED_PHRASE = 20;
// 句読点・？！の直後の閉じかっこの前に語をつなぐ印（U+2060）を入れる（閉じかっこを行頭に置かない・2026-11-25）。
// 閉じかっこの直後の助詞（「…」を・『…』は）も前につなぐ（「を」だけが行頭に来ていた・2026-11-25 点検）。
export const glueClosers = (s) => String(s ?? '')
  .replace(/([？！?!。、…])(?=[」』）)】〉》])/g, '$1\u2060')
  .replace(/([」』）】〉》])(?=[をはがにとでもへの])/g, '$1\u2060');

export function glueInnerSpaces(phrase) {
  const s = String(phrase ?? '');
  if (!s.includes(' ') || !CJK.test(s)) return s;
  const m = /^(\s*)(.*?)(\s*)$/s.exec(s);
  const body = m[2];
  if (!body.includes(' ') || [...body].length > MAX_GLUED_PHRASE) return s;
  return m[1] + body.replace(/ /g, ' ') + m[3];
}

// ── 文字の種類の切れ目（書名などの長い 1 文節の中で折り返してよい所・2026-10-04）
// BudouX は「アウトプット大全」「エリック・シュミット」を 1 つの文節にするので、狭い列では語の途中
// （「アウトプット大／全」）で割れるか、… で切るしかなかった。7 字以上の文節だけ、次の切れ目を足す:
//   カタカナ↔漢字・英字/数字↔日本語・「・」の後ろ。
//   ひらがなの前後には足さない（漢字→ひらがなは送りがな「動／かす」、ひらがな→漢字は「やり／抜く」のように語の中で
//   割れるため。ひらがなの切れ目は BudouX の文節が受け持つ）。ー・記号は前の字の種類に続ける。
//   2 字に満たない切れ端は隣とまとめる（「1／兆」のような 1 字だけの切れ端を作らない）。
const SCRIPT_BREAK_MIN = 7;
function scriptOf(ch) {
  if (ch === '・' || ch === '･') return 'dot';
  if (ch === 'ー') return null; // 前の字の種類に続ける
  if (/[゠-ヿㇰ-ㇿｦ-ﾟ]/.test(ch)) return 'kata';
  if (/[぀-ゟ]/.test(ch)) return 'hira';
  if (/[一-鿿㐀-䶿々〆]/.test(ch)) return 'kanji';
  if (/[A-Za-z0-9０-９Ａ-Ｚａ-ｚ]/.test(ch)) return 'latin';
  return null; // 記号・空白などは前の字の種類に続ける
}
const ALLOWED = new Set(['kata>kanji', 'kanji>kata', 'latin>kata', 'latin>hira', 'latin>kanji', 'kata>latin', 'hira>latin', 'kanji>latin']);
export function scriptBreakPieces(phrase, minLen = SCRIPT_BREAK_MIN) {
  const chars = [...String(phrase ?? '')];
  if (chars.length === 0) return [];
  if (chars.length < minLen) return [chars.join('')];
  const pieces = [];
  let cur = '';
  let prev = null;
  let afterDot = false;
  for (const ch of chars) {
    const own = scriptOf(ch);
    const cls = own === 'dot' ? 'dot' : (own || prev);
    const boundary = cur && cls !== 'dot' && (afterDot || (prev && cls && ALLOWED.has(`${prev}>${cls}`)));
    if (boundary) { pieces.push(cur); cur = ''; }
    cur += ch;
    afterDot = cls === 'dot';
    if (cls !== 'dot') prev = cls;
  }
  if (cur) pieces.push(cur);
  // 2 字に満たない切れ端は隣とまとめる（先頭は次へ、それ以外は前へ）。
  // カタカナの語の直後の漢字 1 字＋空白（「スタンフォード／式 最高の睡眠」）は、漢字 1 字だけ前へ（「式」が行頭に落ちない・2026-11-11 ui-critic）。
  const merged = [];
  pieces.forEach((pc) => {
    const lone = merged.length && /[\u30a0-\u30ff]$/.test(merged[merged.length - 1]) && pc.match(/^([\u3400-\u9fff])([ \u00a0][\s\S]+)$/);
    if (lone) { merged[merged.length - 1] += lone[1]; merged.push(lone[2]); } // 空きは次の切れ端の頭に残す（「式最高の」とつながらない）
    else if (merged.length && [...pc].length < 2) merged[merged.length - 1] += pc;
    else merged.push(pc);
  });
  if (merged.length > 1 && [...merged[0]].length < 2) { merged[1] = merged[0] + merged[1]; merged.shift(); }
  return merged.flatMap(splitLongKatakana);
}

// カタカナだけの長い語（10 字以上・「プロフェッショナルマネジャー」）は、語の切れ目（Intl.Segmenter）で分ける
//   （「プロフェッショナルマ／ネジャー」と語の途中で割れていた・2026-12-02 ui-critic）。4 字に満たない切れ端は前へ
//   （「ファクト／フル／ネス」のような細切れを作らない）。Segmenter が無い端末はそのまま。
const KATA_LONG_MIN = 10;
let kataSegmenter;
function splitLongKatakana(piece) {
  // 終わりの結び・閉じかっこ（「…マネジャー\u2060』」）は最後の切れ端に付けたまま
  const m = /^([\u30a0-\u30ff]+)([\u2060』」）)]*)$/.exec(piece);
  if (!m || [...m[1]].length < KATA_LONG_MIN) return [piece];
  try {
    if (kataSegmenter === undefined) kataSegmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;
  } catch { kataSegmenter = null; }
  if (!kataSegmenter) return [piece];
  const out = [];
  for (const { segment } of kataSegmenter.segment(m[1])) {
    if (out.length && ([...segment].length < 4 || [...out[out.length - 1]].length < 4)) out[out.length - 1] += segment;
    else out.push(segment);
  }
  out[out.length - 1] += m[2];
  return out;
}

// 数字と助数詞の間の空白（「1 つ」「800 トークン」「2 か月」）は折り返さない空白（U+00A0）に。
//   keep-all でも普通の空白は折り返しの場所になり、「毎日の 1／つを決める」と割れていた（2026-10-04）。
const NUM_UNIT_RE = /(\d) (?=(?:トークン|ページ|[回件冊行つ日週分秒時年人度個枚か章歳位点倍円]))/g;
// 「約 15 回」「およそ 3 冊」の「約／およそ」と数の間も折り返さない（「約」だけが行末に残っていた・2026-10-10 ui-critic）。
const APPROX_NUM_RE = /(約|およそ) (?=[\d¥])/g;
const glueUnits = (t) => t.replace(NUM_UNIT_RE, '$1\u00a0').replace(APPROX_NUM_RE, '$1\u00a0');
// ダッシュ（—・–・―）で始まる文節は前の文節に結合文字（U+2060）でつなぐ＝ダッシュを行頭に置かない
//   （「『時間術大全』／— 毎日の…」と行頭に — が残っていた・2026-10-04）。前の空白は落とす（空白は折り返しの場所になり、
//   行頭に空白が残るため・』の字の中の余白で間はあく）。ダッシュの後ろでは折り返せる。前の文節だけで 1 行を
//   埋めるとき（長い書名）は、はみ出さないよう — の前で折り返る（それ以上は割らない）。
const LEAD_DASH_RE = /^[ \u00a0\u2060]*[—–―]/;
// 日本語の字・閉じかっこの後ろの「 — 」は、空白を結合文字に替えて前とつなぐ（同じ文節の中でも行頭に置かない・間の見た目をそろえる）。
const JA_BEFORE_DASH_RE = /([』」）】〉》\u3040-\u30ff\u4e00-\u9fff])[ \u00a0]+(?=[—–―])/g;
// 添え書きの区切りの「·」（「出版社の内容紹介より · 400 ページ」）も行頭に置かない＝前の語に折り返さない空き（U+00A0）で
//   つなぐ（空きの見た目は残す・「·」の後ろでは折り返せる・2026-10-11 リリース前の採点）。
const LEAD_MIDDOT_RE = /^[ \u00a0\u2060]*·/;
const BEFORE_MIDDOT_RE = /([^\s\u00a0])[ ]+(?=·)/g;
const glueMiddots = (t) => t.replace(BEFORE_MIDDOT_RE, '$1\u00a0');

// 文節で割らない文（ふつうの日本語の折り返しで流す Markdown の箇条書き・段落など）にも、上の 2 つだけかける
//   （数と助数詞の間・日本語の後ろの「 — 」）。文字列を返す（<wbr> は入れない・2026-10-04）。
// AI の文の中の短い書名（『…』が 12 字まで）は途中で割らない（「『1／兆ドルコーチ』」と数字のあとで割れていた・2026-12-02 ui-critic）。
//   字の間に U+2060（幅 0 の結び）を入れる。長い書名は割れてよい（1 行に入らないので）。
export function glueShortTitles(text) {
  return String(text ?? '').replace(/『([^』\n]{1,12})』/g, (_, t) => `『${[...t].join('\u2060')}』`);
}

export function keepUnitsTogether(text) {
  return glueMiddots(glueUnits(String(text ?? '')).replace(JA_BEFORE_DASH_RE, '$1\u2060'));
}

// 文節（scriptBreaks のときは長い文節の中の文字の種類の切れ目でも）に分ける。改行は '\n' の要素で残す。
// 長い 1 文節（10 字以上）の終わりの「ませんでした／ません／ました／でした」を分ける（その前で折り返せる）。
//   長い終わりを先に見る（「確かめられ／ませんでした」）。短い文節（「使っていません」「書けませんでした」）は 1 つのまま。
const POLITE_ENDINGS = ['ませんでした', 'ません', 'ました', 'でした'];
export function splitPoliteEnding(ph) {
  const t = String(ph || '');
  if (t.replace(/\s/g, '').length < 10) return [t];
  const m = t.match(/^(.*?)([。、？！?!」』）)]*)$/);
  const body = m ? m[1] : t;
  const tail = m ? m[2] : '';
  for (const end of POLITE_ENDINGS) {
    if (body.endsWith(end) && body.length - end.length >= 3) return [body.slice(0, -end.length), end + tail];
  }
  return [t];
}

// ⚡ 文節に分けた結果の控え（2026-11-20 オーナー「初歩的な快適度の向上」）。同じ文を描き直すたびに BudouX で
//   分け直していた（本のカード・相談の答え・入力のたびの描き直しで何百回も）。文と scriptBreaks ごとに覚える。
//   古いものから捨てる（PIECES_CACHE_MAX 件まで）。長すぎる文は覚えない。
const PIECES_CACHE_MAX = 1500;
const PIECES_CACHE_MAX_CHARS = 4000;
const piecesCache = new Map();
export function phrasePieces(text, { scriptBreaks = false } = {}) {
  const src = String(text ?? '');
  if (!src) return [];
  if (src.length > PIECES_CACHE_MAX_CHARS) return computePhrasePieces(src, scriptBreaks);
  const key = (scriptBreaks ? '1|' : '0|') + src;
  const hit = piecesCache.get(key);
  if (hit) {
    // よく使う文を後ろへ（捨てられにくく）
    piecesCache.delete(key);
    piecesCache.set(key, hit);
    return hit.slice();
  }
  const out = computePhrasePieces(src, scriptBreaks);
  piecesCache.set(key, out);
  if (piecesCache.size > PIECES_CACHE_MAX) piecesCache.delete(piecesCache.keys().next().value);
  return out.slice();
}

function computePhrasePieces(src, scriptBreaks) {
  let p = null;
  try { p = getParser(); } catch { p = null; }
  const out = [];
  src.split('\n').forEach((rawLine, li) => {
    if (li > 0) out.push('\n');
    const line = glueMiddots(glueUnits(rawLine).replace(JA_BEFORE_DASH_RE, '$1\u2060'));
    let phrases;
    try { phrases = !line ? [] : p ? p.parse(line) : [line]; } catch { phrases = [line]; }
    const joined = [];
    phrases.forEach((ph) => {
      if (joined.length && LEAD_DASH_RE.test(ph)) joined[joined.length - 1] += `\u2060${ph.replace(/^[ \u00a0\u2060]+/, '')}`;
      else if (joined.length && LEAD_MIDDOT_RE.test(ph)) {
        // 「·」で始まる文節は前の文節へ（前の文節の終わりの空きは折り返さない空きに）。
        joined[joined.length - 1] = `${joined[joined.length - 1].replace(/[ \u00a0]+$/, '')}\u00a0${ph.replace(/^[ \u00a0\u2060]+/, '')}`;
      } else if (joined.length && /^[？！?!。、」』）)]+$/.test(ph.trim())) {
        // 文末の記号だけの文節（「…本は／？」）は前の文節へ（記号だけが次の行に落ちない・2026-10-12 ui-critic）。
        joined[joined.length - 1] += ph;
      } else joined.push(ph);
    });
    // 8 字以上の文節は「ませんでした」「ません」「ました」「でした」の前でも折り返せる（「確かめられませんでし／た」と最後の 1 字だけ落ちていた・2026-11-18 文字最大の点検）。
    joined.forEach((ph) => { splitPoliteEnding(ph).forEach((part) => (scriptBreaks ? scriptBreakPieces(part) : [part]).forEach((pc) => out.push(pc))); });
  });
  // 切れ端の終わりの開きかっこは次の切れ端の頭へ（行末に「（」を残さない＝行末禁則・<wbr> は CSS の禁則より強い・2026-11-26 ui-critic）。
  for (let i = 0; i < out.length - 1; i += 1) {
    if (out[i + 1] === '\n') continue;
    const m = /[（「『【〈《［(]+$/.exec(out[i]);
    if (!m) continue;
    out[i + 1] = m[0] + out[i + 1];
    out[i] = out[i].slice(0, m.index);
  }
  return out.filter((pc) => pc !== '');
}

// BudouX が 2 つの文節に分けるが、割ると読みにくい決まった言い回し（「もう／一度」）。前の文節の終わり＋次の文節の頭で見る。
//   「と／いう」（「…」という悩み）・「いちばん／…」（「いちばん」だけの半端な 1 行を作らない）も割らない（2026-10-08 AI 選書）。
//   「手が／かり」も割らない（AI 選書の推薦の文・2026-10-10 ui-critic）。
//   「この本の／まとめ」（画面の名前・2026-12-01 ui-critic）も割らない。
//   「伸ば／したい」のように「したい」を前の語から割らない（読書中の得たいこと・2026-10-18 ui-critic）。
const GLUED_PHRASES = [['ません', 'でした'], ['ここ', 'まで'], ['もう', '一度'], ['と', 'いう'], ['いちばん', ''], ['まだ', ''], ['手が', 'かり'], ['困った', 'とき'], ['迷った', 'とき'], ['', 'したい'], ['学べる', 'こと'], ['本の', 'まとめ'], ['その', '後']];
export const isGluedPhrase = (prev, pc) => GLUED_PHRASES.some(([a, b]) => prev.endsWith(a) && pc.startsWith(b));

// 文を文節の切れ目（<wbr>）入りの React ノードにする。改行はそのまま（white-space: pre-wrap）。
// scriptBreaks: 書名・著者名など、長い 1 文節の中でも文字の種類の切れ目で折り返してよいもの（scriptBreakPieces）。
export function withPhraseBreaks(text, { scriptBreaks = false } = {}) {
  const src = String(text ?? '');
  if (!src) return src;
  const out = [];
  let k = 0;
  let lineStart = true;
  let prev = '';
  phrasePieces(src, { scriptBreaks }).forEach((pc) => {
    if (pc === '\n') { out.push('\n'); lineStart = true; prev = ''; return; }
    // 折り返さない空き（U+00A0）の前後には切れ目を入れない（「1\u00a0回」「AI\u00a0の」をつないだまま・2026-10-04）。
    const glued = prev.endsWith('\u00a0') || pc.startsWith('\u00a0') || isGluedPhrase(prev, pc);
    if (!lineStart && !glued) out.push(<wbr key={`w${k++}`} />);
    // 文節の中の半角の空きは折り返さない空きに（数と助数詞を割らない・glueInnerSpaces）。
    // 「？」「！」「。」「、」のすぐ後ろの閉じかっこは前の字につなぐ（iPhone の Safari が「達成するには？／」を一緒に」と
    //   閉じかっこを行頭に送っていた・2026-11-25 オーナー点検＝glueClosers）。
    out.push(glueClosers(glueInnerSpaces(pc)));
    lineStart = false;
    prev = pc;
  });
  return out;
}

// 「・」で始まる行をぶら下げて組む（2 行目以降を「・」の後ろの字にそろえる・2026-10-10 ui-critic）。
//   AI 選書の自分の吹き出し（聞き取りの答え・過去の AI 選書）で使う。「・」の行が無ければ withPhraseBreaks と同じ。
export function withBulletLines(text) {
  const src = String(text ?? '');
  if (!/^[ \t]*[・•]/m.test(src)) return withPhraseBreaks(src);
  return src.split('\n').map((line, i) => {
    const bullet = /^[ \t]*[・•]/.test(line);
    return (
      <span key={`l${i}`} style={{ display: 'block', ...(bullet ? { paddingLeft: '1em', textIndent: '-1em' } : null) }}>
        {line ? withPhraseBreaks(line.replace(/^[ \t]+(?=[・•])/, '')) : '\u00a0'}
      </span>
    );
  });
}

// いちばん長い文節の字数（その文節が 1 行に収まるかを見積もる・MiniCover の書名など）。
export function longestPhraseLength(text, { scriptBreaks = false } = {}) {
  let max = 0;
  phrasePieces(text, { scriptBreaks }).forEach((pc) => { if (pc !== '\n') max = Math.max(max, [...pc].length); });
  return max;
}

// 吹き出しの中の文字（テキストノード）の行の箱から、左端と右端を出す。
function textExtent(el) {
  if (typeof document === 'undefined' || typeof document.createRange !== 'function') return null;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let left = Infinity;
  let right = -Infinity;
  const tops = new Set();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.nodeValue || !n.nodeValue.trim()) continue;
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (r.width <= 0) continue;
      left = Math.min(left, r.left);
      right = Math.max(right, r.right);
      tops.add(Math.round(r.top));
    }
  }
  if (range.detach) range.detach();
  if (!Number.isFinite(left) || !Number.isFinite(right)) return null;
  return { width: right - left, lines: tops.size };
}

// ⚡ 吹き出しを詰める計算は、同じ描画の吹き出しをまとめて「書く → 読む → 書く → 読む」の 4 回で行う
//   （前は吹き出しごとに消す・測る・書く・測るを繰り返し、吹き出しの数×3 回レイアウトを強いていた＝相談を開くと
//   相談例の吹き出しで固まっていた・2026-12-16 オーナー「挙動から立ち上げまで遅い」）。
//   描画の直後（layout effect）に積み、同じ描画のあいだに（microtask）まとめて片づける＝画面に出る前に終わる。
const fitQueue = new Set();
let fitScheduled = false;
function scheduleFit(job) {
  fitQueue.add(job);
  if (fitScheduled) return;
  fitScheduled = true;
  const run = () => { fitScheduled = false; flushFits(); };
  if (typeof queueMicrotask === 'function') queueMicrotask(run); else Promise.resolve().then(run);
}
function flushFits() {
  const jobs = [...fitQueue];
  fitQueue.clear();
  // 読む: 使える幅（親の幅）が変わった吹き出しだけ
  const work = [];
  for (const j of jobs) {
    const el = j.el;
    if (!el || !el.isConnected) continue;
    const avail = el.parentElement ? el.parentElement.clientWidth : 0;
    if (avail === j.lastAvail) continue;
    j.lastAvail = avail;
    work.push(j);
  }
  if (!work.length) return;
  // 書く: いったん幅を外す
  for (const j of work) j.el.style.width = '';
  // 読む: 文字の幅と余白
  for (const j of work) {
    j.before = textExtent(j.el);
    j.target = null;
    if (!j.before) continue;
    const cs = window.getComputedStyle(j.el);
    const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0)
      + (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
    const target = Math.ceil(j.before.width + pad);
    if (target < j.el.getBoundingClientRect().width - 1) j.target = target; // 詰める余地がある
  }
  // 書く: 詰める
  const fitted = work.filter((j) => j.target != null);
  for (const j of fitted) j.el.style.width = `${j.target}px`;
  // 読む: 行の数が変わったら戻す（戻すのは最後にまとめて）
  const revert = fitted.filter((j) => { const after = textExtent(j.el); return !after || after.lines !== j.before.lines; });
  for (const j of revert) j.el.style.width = '';
}

// 吹き出しの親の幅を見る 1 つの見張り（ResizeObserver）。同じ知らせの吹き出しを 1 回の片づけ（flushFits）でまとめて詰める。
//   はじめて見る親は、見張りの最初の知らせ（描いたあと・画面に出る前）で詰める。もう見ている親なら、その場で積む。
const parentJobs = new Map(); // 親の要素 → Set<job>
let bubbleRO = null;
function watchBubble(job) {
  const parent = job.el.parentElement;
  if (typeof ResizeObserver !== 'function' || !parent) { scheduleFit(job); return () => {}; }
  if (!bubbleRO) {
    bubbleRO = new ResizeObserver((entries) => {
      for (const e of entries) parentJobs.get(e.target)?.forEach((j) => scheduleFit(j));
    });
  }
  let set = parentJobs.get(parent);
  if (!set) {
    set = new Set([job]);
    parentJobs.set(parent, set);
    bubbleRO.observe(parent); // 最初の知らせで詰める
  } else {
    set.add(job);
    scheduleFit(job);
  }
  return () => {
    set.delete(job);
    if (!set.size && parentJobs.get(parent) === set) { parentJobs.delete(parent); bubbleRO.unobserve(parent); }
  };
}

export default function TightBubble({ text, className, style, children, ...rest }) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof window === 'undefined') return undefined;
    const job = { el, lastAvail: -1 };
    // 使える幅（親の幅）が変わったときだけ測り直す（吹き出し自身の幅の変化では測らない）。はじめの 1 回も
    //   その知らせ（描いたあと・画面に出る前）で合わせる＝開いた瞬間に組み立てを強いない（共有の見張り・2026-12-16）。
    const unwatch = watchBubble(job);
    // 文字の読み込みは待たない: アプリは端末の書体だけで自前の書体を読み込まない。document.fonts.ready は読むだけで
    //   画面全体のスタイルと組み立てを強いていた（相談を開くたびに重かった・2026-12-16）。書体が変わって親の幅が変われば上の見張りが測り直す。
    return () => { fitQueue.delete(job); unwatch(); };
  }, [text]);

  return (
    <div ref={ref} className={className} style={style} {...rest}>
      {children}
    </div>
  );
}
