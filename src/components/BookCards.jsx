// 📚 本棚の本カード 2 種。App.jsx から切り出した自己完結コンポーネント。
//   - BookCoverCard: グリッド表示（表紙主役）
//   - SwipeableBookCard: リスト表示（スワイプ削除 + 長押し）
// トップレベル定義なので per-card hooks（useLongPress）が Rules of Hooks に従う。
// 表紙プレースホルダ色は src/lib/coverPalette.js（paletteFor）を参照。

import { memo, useState, useEffect, useRef } from 'react';
import { useLongPress } from '../hooks/useLongPress';
import { paletteFor } from '../lib/coverPalette';
import { displayTitle } from '../lib/bookTitle';
import { ensureHttps } from '../lib/url';
import { isCoverLikeSize } from '../lib/bookCover';
import { ChevronRight } from 'lucide-react';
import SwipeableCard from './SwipeableCard';
import { Stars } from './formPrimitives';
import { searchMarkStyle } from '../styles/searchMark';
import { getSt } from '../lib/status';
import { withPhraseBreaks, phrasePieces } from './TightBubble';
import { isLargeText } from '../lib/largeText';

// 状態の表示用ラベル（押せない）。DESIGN §5「表示用ラベル」: 面を付けず、アイコン＋--text-2 13 の文字。
// 本の一覧の行（著者の横）と本の詳細の見出しで共有する。
export function StatusLabel({ status, style }) {
  const s = getSt(status);
  const Icon = s.Icon;
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', fontSize: 'var(--text-meta)', color: 'var(--text-2)', whiteSpace: 'nowrap', flexShrink: 0, ...style }}>
      {Icon && <Icon size="1.1em" strokeWidth={1.75} aria-hidden="true" style={{ flexShrink: 0 }} />}
      {s.label}
    </span>
  );
}

// グリッド表示用の本カード（表紙主役）。表紙無し / 画像 404 時は
// タイトルベースの色付きプレースホルダにフォールバック。
// showStatus: 状態で絞り込んでいるときは全部同じ状態なので、表紙の上の状態を出さない（App が「すべて」のときだけ true）。
// showRating: 評価順に並べているときだけ、状態の下に★（評価の付いた本だけ・並びの理由が見えるように・2026-10-11）。
export const BookCoverCard = memo(function BookCoverCard({ book, isJustDone, onOpen, onLongPress, onAutoRetry, showStatus = true, showRating = false, shelf = false }) {
  const longPress = useLongPress({
    onLongPress: ({ clientX, clientY }) => onLongPress?.({ x: clientX, y: clientY, book }),
  });
  const [from, to] = paletteFor(book.title);
  // book.id をキーに使って、book が変わった時のみ broken state をリセット。
  const [broken, setBroken] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { setBroken(false); setLoaded(false); }, [book.id, book.cover]);
  const showPlaceholder = !book.cover || broken;
  // 表紙が出ない本はバックグラウンドで再解決をキューイング（coverAutoRetry が 1 冊ずつ・
  // 「見つからない」は 7 日おく）。保存済みの URL が読めなかったときは、その URL を
  // brokenCover として渡す（それだけは差し替えてよい）。
  useEffect(() => {
    if (showPlaceholder) onAutoRetry?.(book, broken && book.cover ? { brokenCover: book.cover } : undefined);
  }, [showPlaceholder, book.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <button
      type="button"
      className="book-cover-card"
      aria-label={bookCardLabel(book)}
      onClick={() => onOpen?.(book)}
      {...longPress.bind}
      style={{
        animation: isJustDone ? 'leverage-card-celebrate 2.4s ease both' : undefined,
      }}
    >
      <div className="book-cover-image-wrap">
        {/* グラデーションプレースホルダは常に下敷き: (a) ロード待ちの間も
            タイトル入りの色面が見える（生成りの空白にしない） (b) 画像は
            onLoad で opacity フェードイン＝突然のポップインを消す
            (c) onError 時の白フラッシュも起きない。 */}
        <div
          className="book-cover-placeholder"
          style={{ background: `linear-gradient(135deg, ${from}, ${to})` }}
        >
          {withPhraseBreaks(displayTitle(book.title), { scriptBreaks: true })}
        </div>
        {!showPlaceholder && (
          <img
            className={`book-cover-img${loaded ? ' is-loaded' : ''}`}
            src={ensureHttps(book.cover)}
            alt=""
            loading="lazy"
            decoding="async"
            // キャッシュ済み画像は onLoad が発火しないことがあるため、
            // ref で complete を同期検出して即表示（再訪時のフェード再生なし）。
            ref={(el) => {
              if (el && el.complete && el.naturalWidth > 1 && !loaded) setLoaded(true);
            }}
            onError={() => setBroken(true)}
            // 1×1 の透明画像・Google Books の "No cover"（128×170・縦/横 1.33）を実画像と区別する。
            // 判定は確認（checkImageExists）と同じ isCoverLikeSize（配信元ごと）。以前はここだけ
            // 全配信元に 1.35 を課していて、確認を通って保存された正方形寄りの表紙（楽天の
            // _ex=420x420・ムック・自分で撮った写真）が本棚ではずっとグラデーションのままだった。
            onLoad={(e) => {
              const t = e?.target;
              if (!t) return;
              if (!isCoverLikeSize(book.cover, t.naturalWidth || 0, t.naturalHeight || 0)) { setBroken(true); return; }
              setLoaded(true);
            }}
          />
        )}
      </div>
      {/* 本棚の形（BookShelfCase）では表紙の下に書名だけ（2 行まで・同じ段は同じ高さ＝棚板がそろう）。
          著者・状態は読み上げの名前に（2026-11-23 オーナー「表紙で直感的にわかるのもいいが、書名は欲しいかも」）。 */}
      {shelf && (
        <p aria-hidden="true" className="book-cover-title" style={{ marginTop: 'var(--space-1)', marginBottom: showRating ? 0 : 'var(--space-2)', fontSize: 'var(--text-caption)', fontWeight: 400, color: 'var(--text-2)', height: 'calc(2 * 1.4em)', textAlign: 'left', width: '100%' }}>
          {withPhraseBreaks(displayTitle(book.title), { scriptBreaks: true })}
        </p>
      )}
      {/* 評価順のときは書名の下に★（本棚の形にしたとき抜けていた＝並びが正しいか確かめられなかった・2026-12-16 使用感の点検）。
          評価の無い本も同じ高さを空けて、棚の段の高さをそろえる。 */}
      {shelf && showRating && (
        <span aria-hidden="true" style={{ display: 'flex', alignItems: 'center', height: '1.6em', marginBottom: 'var(--space-2)', fontSize: 'var(--text-caption)', width: '100%' }}>
          {book.rating > 0 ? <Stars r={book.rating} size="calc(12rem / 17)" gap={0} /> : '\u00a0'}
        </span>
      )}
      {!shelf && <>
      {/* 文節の切れ目でだけ折り返す（「チーズはどこへ消／えた？」と語の途中で割れていた・2026-10-04）。 */}
      <p className="book-cover-title">{withPhraseBreaks(displayTitle(book.title), { scriptBreaks: true })}</p>
      {/* 著者・状態・★はひとまとめにしてカードの下端へ寄せる（同じ段のカードは格子で同じ高さ＝
          書名が 1 行の本と 2 行の本で、著者・状態の行がジグザグにならない・2026-11-23 ui-critic）。
          著者が無い本も 1 行ぶん空けて、状態の行をとなりのカードとそろえる。 */}
      <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', minWidth: 0, width: '100%' }}>
        <p className="book-cover-author" aria-hidden={book.author ? undefined : true}>{book.author ? authorBreaks(book.author) : '\u00a0'}</p>
        {/* 状態は表紙に重ねず、著者の下に面なしのラベルで（DESIGN §5「表示用ラベル」）。
            状態で絞り込んでいるときは全部同じなので出さない（showStatus=false）。 */}
        {showStatus && book.status && <StatusLabel status={book.status} style={{ marginTop: 'var(--space-1)', maxWidth: '100%' }} />}
        {showRating && book.rating > 0 && <span style={{ display: 'flex', marginTop: 'var(--space-1)' }}><Stars r={book.rating} size="calc(12rem / 17)" /></span>}
      </div>
      </>}
    </button>
  );
});

// 🗄 本棚の形（2026-11-23 オーナー「自分の本棚も本当の本棚仕様にしてほしい」・人の本棚＝FollowSheet の ShelfCase と同じ見た目）。
//   棚（--fill の面）に表紙だけを下をそろえて立て、行ごとに棚板（--shelf-plank の 8 の線）。1 段に並ぶ数は幅で決める
//   （スマホ 4 冊・広い画面は 1 冊あたり 112 を目安に 8 冊まで）。表紙の下に書名を 2 行まで（2026-11-23）。著者・状態は読み上げの名前と長押しのメニューに。
const SHELF_MIN_COVER = 112;
export function BookShelfCase({ books, renderBook }) {
  const ref = useRef(null);
  const [perRow, setPerRow] = useState(4);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => {
      const w = el.clientWidth || 0;
      setPerRow(Math.max(4, Math.min(8, Math.floor(w / SHELF_MIN_COVER) || 4)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const rows = [];
  for (let i = 0; i < books.length; i += perRow) rows.push(books.slice(i, i + perRow));
  return (
    <div ref={ref} style={{ paddingTop: 'var(--space-4)', background: 'var(--fill)', borderRadius: 'var(--radius)', overflow: 'hidden' }}>
      {rows.map((r, ri) => (
        <div
          role="list"
          key={ri}
          style={{ display: 'flex', alignItems: 'flex-end', gap: 'var(--space-2)', margin: ri === 0 ? 0 : 'var(--space-4) 0 0', padding: '0 var(--space-3)', borderBottom: 'var(--space-2) solid var(--shelf-plank)' }}
        >
          {r.map((b) => (
            <div role="listitem" key={b.id} style={{ position: 'relative', flex: `0 0 calc((100% - ${perRow - 1} * var(--space-2)) / ${perRow})`, minWidth: 0 }}>
              {renderBook(b)}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

// 🖼 小さな表紙サムネ（縦長比率固定）。「続きから」等のミニカード用。
// BookCoverCard と同じ流儀 — タイトル入りの色付きプレースホルダを常に下敷きにし、
// 画像は onLoad でフェードイン・失敗(onError/1×1ダミー)時はプレースホルダに退避。
// 生の <img> を直接置くと、読み込み中/失敗時に「白い空き枠」になる（本棚の
// 続きからで実際に起きていた）。
// 1 行に収まらない英字・カタカナの続き（「FACTFULNESS」）を、なるべく同じ長さに分ける切れ目（U+200B）を入れる
//   （「FACTFULNES／S」のように 1 字だけ次の行に落ちないように・forceTitle のときだけ）。
// 幅の見積もり（字＝1・半角の英数字と記号は 0.6 字＝欧文は和文より狭い・2026-10-11 ui-critic「FACTFULNESS を割らない」）。
// 太字の大文字は 0.7 字ほど（「FACTFULNESS」11 字は幅 88 の 1 行に入らない＝字の大きさ 12 は下げられないので均等に 2 行へ）。
const charEm = (ch) => (/[A-Z]/.test(ch) ? 0.7 : /[\x20-\x7e]/.test(ch) ? 0.6 : 1);
const textEm = (t) => [...String(t || '')].reduce((sum, ch) => sum + charEm(ch), 0);
// いちばん長い文節の幅（字）。
function longestPhraseEm(text) {
  let max = 0;
  phrasePieces(text, { scriptBreaks: true }).forEach((pc) => { if (pc !== '\n') max = Math.max(max, textEm(pc)); });
  return max;
}
function balanceLongRuns(title, capEm) {
  return String(title || '').replace(/[A-Za-z0-9ァ-ヴー]+/g, (run) => {
    const max = Math.max(2, Math.floor(capEm / charEm(run[0])));
    if (run.length <= max) return run;
    const lines = Math.ceil(run.length / max);
    const size = Math.ceil(run.length / lines);
    const parts = [];
    for (let i = 0; i < run.length; i += size) parts.push(run.slice(i, i + size));
    return parts.join('\u200b');
  });
}

// forceTitle: 表紙の無い本には、いつも書名を載せた板にする（文節が 1 行に収まらないときは語の途中でも折り返す・
//   初日クイックスタートのできあがりの大きな表紙＝無地の板が並ぶと何の本か分からない・2026-10-10 第 9 回 総点検）。
export function MiniCover({ book, width = 44, radius = 4, onAutoRetry, forceTitle = false }) {
  const [from, to] = paletteFor(book.title);
  const [broken, setBroken] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => { setBroken(false); setLoaded(false); }, [book.id, book.cover]);
  const show = !!book.cover && !broken;
  useEffect(() => {
    if (!show) onAutoRetry?.(book, broken && book.cover ? { brokenCover: book.cover } : undefined);
  }, [show, book.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const height = Math.round(width * 1.42); // 一般的な書籍の縦横比
  const showTitle = width >= 48 && (forceTitle || longestPhraseEm(book.title) * 12 <= width - 8 - 2); // 2: 字幅の端数で行からはみ出さない余裕
  return (
    // 表紙は「本の形」（DESIGN §4 の例外: 角丸 4）。影は使わず、極細の枠で面と分ける（暗い画面でも成立）。
    <div style={{ position: 'relative', width, height, borderRadius: radius, overflow: 'hidden', flexShrink: 0, boxShadow: 'inset 0 0 0 1px var(--separator)' }}>
      <div
        aria-hidden="true"
        style={{
          position: 'absolute', inset: 0,
          background: `linear-gradient(135deg, ${from}, ${to})`,
          color: 'var(--on-cover)', fontSize: 'var(--text-caption)', fontWeight: 600,
          padding: 'var(--space-1)', lineHeight: 1.3, overflow: 'hidden',
        }}
      >
        {/* 幅 48 未満の小さな表紙には書名を出さない（1 行に 2〜3 字しか入らず「1兆ド／ルコ」のように割れて読めない・
            書名は横の行に出ている・2026-09-29）。出すときは文節の切れ目（BudouX の <wbr>）でだけ折り返す。
            行の切り詰めは内側の文字にかける（箱全体にかけると、下の行が半分だけ見えてしまう）。 */}
        {/* さらに、いちばん長い文節が 1 行に収まる表紙にだけ出す（字 12 × 字数 ≦ 幅 − 内側の余白 8・2026-09-29）。 */}
        {showTitle && (
          <span style={{ display: '-webkit-box', WebkitLineClamp: Math.max(1, Math.floor((height - 8) / 16)), WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
            {withPhraseBreaks(forceTitle ? balanceLongRuns(displayTitle(book.title), (width - 8) / 12) : displayTitle(book.title), { scriptBreaks: true })}
          </span>
        )}
      </div>
      {show && (
        <img
          src={ensureHttps(book.cover)}
          alt=""
          loading="lazy"
          decoding="async"
          ref={(el) => { if (el && el.complete && el.naturalWidth > 1 && !loaded) setLoaded(true); }}
          onError={() => setBroken(true)}
          onLoad={(e) => {
            const t = e?.target;
            if (!t) return;
            if (!isCoverLikeSize(book.cover, t.naturalWidth || 0, t.naturalHeight || 0)) { setBroken(true); return; }
            setLoaded(true);
          }}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: loaded ? 1 : 0, transition: 'opacity .25s ease' }}
        />
      )}
    </div>
  );
}

// 本のカードの読み上げの名前（2026-10-11）: 「書名（著者・状態）を開く」。著者が無い本は状態だけ。
export function bookCardLabel(book) {
  const title = String(book?.title || '').trim() || '無題';
  const author = String(book?.author || '').trim();
  const status = book?.status ? getSt(book.status).label : '';
  const rating = Number(book?.rating) > 0 ? `評価 ${book.rating}` : '';
  const extra = [author, status, rating].filter(Boolean).join('・');
  return extra ? `${title}（${extra}）を開く` : `${title} を開く`;
}

// 検索の一致の印つきの文字（[{ text, match }]・無ければそのまま）。
function Marked({ segments, text }) {
  if (!Array.isArray(segments)) return text;
  return segments.map((s, i) => (s.match ? <mark key={i} style={searchMarkStyle}>{s.text}</mark> : <span key={i}>{s.text}</span>));
}

// Swipeable + long-pressable book row used on the bookshelf list.
// highlight: すべての本の検索で書名・著者・タグで見つかったとき、その部分に印（{ title, author: 印の配列 | null, tag: タグ | null }・2026-09-30）。
// 表紙の下の著者は「・」「、」の後ろでだけ折り返す（keep-all）。前は「グレッグ・マ／キューン」と名前の途中で折れていた（2026-11-11）。
// 著者が 2 人以上なら「最初の著者 ほか」（2 行で 2 人目が途中で消えていた・写真で共有の formatAuthors と同じ決まり・2026-11-11）
function authorBreaks(author) {
  const list = String(author).split(/[、,，]\s*/).map((t) => t.trim()).filter(Boolean);
  const shown = list.length > 1 ? `${list[0]} ほか` : (list[0] || String(author));
  const parts = shown.split(/(・\s*)/).filter(Boolean);
  return parts.map((t, i) => (/^・\s*$/.test(t) ? <span key={i}>{t}<wbr /></span> : <span key={i}>{t}</span>));
}

export const SwipeableBookCard = memo(function SwipeableBookCard({ book, index, isJustDone, onOpen, onSwipeDelete, onLongPress, onAutoRetry, showStatus = true, highlight = null }) {
  const longPress = useLongPress({
    onLongPress: ({ clientX, clientY }) => onLongPress?.({ x: clientX, y: clientY, book }),
  });
  // 文字が大きいとき（lib/largeText）は著者を状態・★の下の行へ回す（1 行に押し込むと「エリッ…」と名前が切れた・2026-11-23 点検）。
  const [large] = useState(isLargeText);
  // 表紙の読込・失敗検知・裏での再解決（onAutoRetry）は MiniCover が受け持つ。
  return (
    <SwipeableCard onDelete={() => onSwipeDelete?.(book)}>
      <div
        role="button"
        tabIndex={0}
        aria-label={bookCardLabel(book)}
        onClick={() => onOpen?.(book)}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onOpen?.(book);
          }
        }}
        {...longPress.bind}
        style={{
          background: "var(--surface)",
          borderRadius: 'var(--radius)',
          padding: "var(--space-3) var(--space-4)",
          border: "1px solid var(--separator)",
          cursor: "pointer",
          transition: "background var(--duration-fast) ease, box-shadow var(--duration-base) ease, transform var(--duration-fast) ease",
          // 行ごとに順に浮き上がる登場はやめた（生成された画面の癖・2026-12-01 ui-critic）。読了にした本の印だけ残す。
          animation: isJustDone ? "leverage-card-celebrate 2.4s ease both" : undefined,
          // 長押しでカード周辺のテキスト選択 / iOS の callout を抑止。
          userSelect: "none",
          WebkitUserSelect: "none",
          WebkitTouchCallout: "none",
        }}
      >
        <div style={{ display: "flex", gap: 'var(--space-3)', alignItems: "center" }}>
          {/* 表紙は共通の MiniCover（読込フェード・失敗検知・代用表紙つき・角丸 4）。 */}
          <MiniCover book={book} width={44} onAutoRetry={onAutoRetry} />
          <div style={{ flex: 1, minWidth: 0 }}>
            {/* 書名は 2 行まで（SPEC §1・1 行で切ると文字が大きいとき「スタンフォード…」しか読めなかった・2026-11-23 点検）。
                文節で折り返す（本の詳細の見出しと同じ）。検索の印があるときは印の切れ目を優先してそのまま。 */}
            <div style={{ fontSize: 'var(--text-body)', fontWeight: 600, color: "var(--text)", lineHeight: 1.4, display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: "hidden", whiteSpace: 'normal', wordBreak: 'keep-all', overflowWrap: 'anywhere', lineBreak: 'strict' }}>
              {highlight?.title ? <Marked segments={highlight.title} text={book.title} /> : withPhraseBreaks(displayTitle(book.title), { scriptBreaks: true })}
            </div>
            {/* 状態 → 評価 · 著者 を 1 行に（行を短く）。長さが変わる著者を最後に置き、
                省略されても区切りの位置が本ごとにずれないようにする。状態は押せないラベル＝面なし。 */}
            <div style={{ display: "flex", alignItems: "center", flexWrap: large ? 'wrap' : 'nowrap', columnGap: 'var(--space-2)', rowGap: 'var(--space-1)', marginTop: 'var(--space-1)', minWidth: 0 }}>
              {showStatus && <StatusLabel status={book.status} />}
              {book.rating > 0 && <span style={{ flexShrink: 0, display: 'inline-flex' }}><Stars r={book.rating} size="calc(12rem / 17)" gap={0} /></span>}
              {/* 文字が大きいときは著者が次の行に回るので、行末に残る「·」は出さない */}
              {!large && book.author && (showStatus || book.rating > 0) && <span aria-hidden="true" style={{ fontSize: 'var(--text-meta)', color: 'var(--text-3)', flexShrink: 0 }}>·</span>}
              {book.author && (large ? (
                // 著者だけの行（2 行まで・「・」「、」の後ろで折り返す）
                <span style={{ flex: '1 1 100%', fontSize: 'var(--text-meta)', color: "var(--text-2)", minWidth: 0, lineHeight: 1.4, display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                  {highlight?.author ? <Marked segments={highlight.author} text={book.author} /> : authorBreaks(book.author)}
                </span>
              ) : (
                <span style={{ flex: 1, fontSize: 'var(--text-meta)', color: "var(--text-2)", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}><Marked segments={highlight?.author} text={book.author} /></span>
              ))}
            </div>
            {/* タグで見つかったときだけ、そのタグを 1 行（行の中にタグを並べないので、見つかった理由が分かるように）。 */}
            {highlight?.tag && (
              <div style={{ marginTop: 'var(--space-1)', fontSize: 'var(--text-meta)', color: 'var(--text-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                <mark style={{ ...searchMarkStyle, color: 'var(--text-2)' }}>#{highlight.tag}</mark>
              </div>
            )}
          </div>
          <ChevronRight size="1.1em" strokeWidth={1.75} color="var(--text-3)" aria-hidden="true" />
        </div>
      </div>
    </SwipeableCard>
  );
});
