// 🌐 対話の世界の入口（2026-11-25 オーナー「本と、著者と、これまで読んできた本たちと会話できる世界」・lib/dialogueWorld.js）。
//   相談の最初の画面（すべての本・まだ会話が無いとき）の相談例の下に、静かに 3 つ:
//     本と話す   … メモのある本の表紙（横に送る）→ 押すとその本が話し相手（相談の見出しと問いかけが変わる）
//                  ＋「2 冊を選んで、考えをぶつける」（相談相手のシート）
//     著者と話す … 著者の名前（お気に入りの著者が先）→ その著者の本が話し相手
//     読んできた本から … 話しかけてくる 1 枚（再会・つながり・前の自分）。日ごとに 1 枚・AI なし
//   ここではトークンを使わない（話し相手を選ぶ・下書きを入れる・重ねるまで）。送るのは本人。
import { SkeletonBlock } from './Skeleton';
import { appNow } from '../lib/appNow';
import { useEffect, useMemo, useState } from 'react';
import { BookCopy, ChevronRight, UserRound } from 'lucide-react';
import MiniCover from './MiniCover';
import { withPhraseBreaks } from './TightBubble';
import { isLargeText } from '../lib/largeText';
import { useAllMemoRows } from '../hooks/useAllMemoRows';
import { btnLink, card as cardBox, groupTitle, scrollFade } from '../styles/ui';
import { talkBooks, talkAuthors, peekRediscoverCard, rediscoverCardAsync, shortBookTitle } from '../lib/dialogueWorld';
import { localFavoriteAuthors } from '../lib/favoriteAuthors';
import { openOverlap } from '../lib/overlap';
import { track } from '../lib/analytics';

const COVER_W = 64;
const LIST_COVER_W = 32; // 文字が大きい設定の縦の一覧の表紙（縦 48＋上下 12＝行 72）
// 区切り線は書名の頭から右端まで（DESIGN §5「まとまりの一覧」・HomeScreen.jsx と同じ引き方）
const listDivider = { position: 'absolute', top: 0, right: 0, left: `calc(var(--space-4) + ${LIST_COVER_W}px + var(--space-3))`, borderTop: '1px solid var(--separator)' };
const sectionGap = { display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' };
// 骨組み: 本物と同じ字を透明にして、行ごとに地を敷く（DESIGN §5）
const ghost = { color: 'transparent', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' };
// 「読んできた本から」の引用（本物と骨組みで同じ箱）
const quoteStyle = (large) => ({ margin: 'var(--space-2) 0 0', padding: '0 0 0 var(--space-3)', borderLeft: '2px solid var(--separator)', fontFamily: 'var(--font-read)', fontSize: large ? 'var(--text-body)' : 'var(--text-read)', lineHeight: 1.6, color: 'var(--text)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'keep-all', lineBreak: 'strict', overflowWrap: 'anywhere' });
const meta = { margin: 0, fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' };

// 「読んできた本から」のカードの骨組み（本物と同じ組み・同じ字を透明に・読み込み中と、カードを手が空いたときに作る間）。
function RediscoverSkeleton({ largeText }) {
  return (
          <div style={sectionGap}>
            <h3 style={{ ...groupTitle, margin: 0 }}><span className="skeleton" style={ghost}>読んできた本から</span></h3>
            <div style={{ ...cardBox, padding: 'var(--space-3) var(--space-4) var(--space-1)' }}>
              <p style={meta}><span className="skeleton" style={ghost}>{withPhraseBreaks('3 か月前のあなたも、近いことを考えていました')}</span></p>
              <p style={{ ...quoteStyle(largeText), WebkitLineClamp: 'unset', display: 'block' }}>{/* 本物の一文と同じ 2 行の幅に（読点で改行＝「、」まで／その後・2026-12-02 ui-critic） */}{['人に動いてもらうには、', '命令ではなく質問で。'].map((t) => <span key={t} style={{ display: 'block' }}><span className="skeleton" style={ghost}>{t}</span></span>)}</p>
              <div style={{ minHeight: 'var(--tap-min)', display: 'flex', alignItems: 'center' }}><SkeletonBlock width="45%" height="var(--text-sub)" /></div>
            </div>
          </div>
  );
}

export default function DialogueWorld({ books = [], memoBookIds = null, userId = null, onPickBooks, onPickSeveral, onDraft }) {
  const list = useMemo(() => talkBooks(books, memoBookIds), [books, memoBookIds]);
  const largeText = isLargeText();
  const authors = useMemo(() => talkAuthors(books, memoBookIds, localFavoriteAuthors(userId)), [books, memoBookIds, userId]);
  const { rows, status } = useAllMemoRows({ userId, books, active: list.length > 0 });
  // ⚡ カードの計算（全メモの似たメモ探し）は手が空いたときに（メモが何千件あると相談を開く操作を止めていた・2026-12-16）。
  //   同じメモの一覧・本棚・日の答えは覚えているので、2 回目からはその場で出す。undefined＝作っている間（骨組み）。
  const [card, setCard] = useState(() => (rows ? peekRediscoverCard({ rows, books, now: appNow().getTime() }) : null));
  useEffect(() => {
    if (!rows) { setCard(null); return undefined; }
    const now = appNow().getTime();
    const hit = peekRediscoverCard({ rows, books, now });
    if (hit !== undefined) { setCard(hit); return undefined; }
    setCard(undefined);
    let alive = true;
    const ric = typeof window !== 'undefined' ? window.requestIdleCallback : null;
    const run = () => { rediscoverCardAsync({ rows, books, now }).then((c) => { if (alive) setCard(c); }, () => { if (alive) setCard(null); }); };
    const id = ric ? ric(run, { timeout: 600 }) : setTimeout(run, 30);
    return () => { alive = false; if (ric) window.cancelIdleCallback?.(id); else clearTimeout(id); };
  }, [rows, books]);

  if (!list.length) return null;
  // メモを読み終えるまでは、表紙の列と同じ形の骨組み（あとから区画ごと差し込まれて画面が動かないように・2026-12-01 ui-critic）。
  if (status === 'loading') {
    return (
      <div aria-busy="true" aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', marginTop: 'var(--space-6)' }}>
        {/* 「読んできた本から」のカードの場所も先に取る（読み終えて上に差し込まれ、下の一覧が押し下がっていた・2026-12-02 ui-critic）。
            メモのある本が 2 冊以上のときだけ（カードが出る見込みのあるとき）。 */}
        {list.length >= 2 && <RediscoverSkeleton largeText={largeText} />}
        {/* 本物と同じ組み（表紙は角丸 4・縦横 2/3・書名・「2 冊を選んで…」・著者と話す）で場所を取る＝読み終えても下が動かない（2026-12-02 ui-critic） */}
        <div style={sectionGap}>
        <h3 style={{ ...groupTitle, margin: 0 }}><span className="skeleton" style={ghost}>本と話す</span></h3>
        {largeText ? (
          <div style={{ ...cardBox, padding: 0, overflow: 'hidden' }}>
            {list.slice(0, 4).map((b, i) => (
              <div key={b.id} style={{ position: 'relative', display: 'flex', alignItems: 'stretch', gap: 'var(--space-3)', minHeight: 'var(--tap-min)', padding: '0 var(--space-4)' }}>
                {i > 0 && <span style={listDivider} />}
                {/* 本物の行と同じ組み（行の上下は 0・表紙の包みに上下 12） */}
                <span style={{ display: 'flex', alignItems: 'center', padding: 'var(--space-3) 0', flexShrink: 0 }}><SkeletonBlock width={LIST_COVER_W} height={Math.round(LIST_COVER_W * 1.5)} radius="var(--radius-cover)" /></span>
                {/* 本物と同じ書名・同じ 2 行の組みで字を透明に（行の高さと › の位置が本物と同じ・2026-12-02 ui-critic） */}
                <span style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-body)' }}>
                  <span style={{ flex: 1, minWidth: 0, fontWeight: 600, lineHeight: 1.4, paddingBlock: 'var(--space-2)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'keep-all', lineBreak: 'strict', overflowWrap: 'anywhere' }}><span className="skeleton" style={ghost}>{withPhraseBreaks(shortBookTitle(b.title, 24), { scriptBreaks: true })}</span></span>
                  <ChevronRight size="1.2em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
                </span>
              </div>
            ))}
            {list.length > 4 && (
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 'var(--space-2)', minHeight: 'var(--tap-min)', padding: `var(--space-3) var(--space-4) var(--space-3) calc(var(--space-4) + ${LIST_COVER_W}px + var(--space-3))`, fontSize: 'var(--text-body)' }}>
                <span style={listDivider} />
                <span style={{ flex: 1, minWidth: 0 }}><span className="skeleton" style={ghost}>ほかの本（{list.length - 4} 冊）</span></span>
                <ChevronRight size="1.2em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
              </div>
            )}
          </div>
        ) : (
        <div style={{ display: 'flex', gap: 'var(--space-3)', overflow: 'hidden' }}>
          {list.slice(0, 6).map((b) => (
            <div key={b.id} style={{ flexShrink: 0, width: COVER_W, display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
              <SkeletonBlock width={COVER_W} height={Math.round(COVER_W * 1.5)} radius="var(--radius-cover)" />
              <span style={{ fontSize: 'var(--text-caption)', lineHeight: 1.4, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'keep-all', lineBreak: 'strict', overflowWrap: 'anywhere' }}><span className="skeleton" style={ghost}>{withPhraseBreaks(shortBookTitle(b.title, 16), { scriptBreaks: true })}</span></span>
            </div>
          ))}
        </div>
        )}
        {list.length >= 2 && <SkeletonBlock width={largeText ? '60%' : '55%'} height="var(--tap-min)" radius="var(--radius)" />}
        </div>
        {authors.length > 0 && (
          <div style={sectionGap}>
            <h3 style={{ ...groupTitle, margin: 0 }}><span className="skeleton" style={ghost}>著者と話す</span></h3>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
              {authors.map((au) => <span key={au.key} className="skeleton" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 'var(--tap-min)', padding: '0 var(--space-3)', borderRadius: 'var(--radius)', color: 'transparent', fontSize: 'var(--text-sub)' }}>{au.name}</span>)}
            </div>
          </div>
        )}
      </div>
    );
  }

  const openCard = () => {
    if (!card) return;
    track('dialogue_rediscover', { kind: card.kind });
    if (card.kind === 'reunion') onDraft?.(card.question, card.bookIds);
    else openOverlap({ id: card.memo.id, text: card.memo.text, bookId: card.memo.book_id }, card.other.id);
  };

  return (
    <div data-dialogue-world="" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', marginTop: 'var(--space-6)' }}>
      {card === undefined && list.length >= 2 && <RediscoverSkeleton largeText={largeText} />}
      {card && (
        <section aria-labelledby="dw-rediscover-h" style={sectionGap}>
          <h3 id="dw-rediscover-h" style={{ ...groupTitle, margin: 0 }}>読んできた本から</h3>
          <div style={{ background: 'var(--surface)', border: '1px solid var(--separator)', borderRadius: 'var(--radius)', padding: 'var(--space-3) var(--space-4) var(--space-1)' }}>
            <p style={meta}>{withPhraseBreaks(card.lead)}</p>
            {/* 引用は左の線で示す（「」で包むと、メモの中の「」と二重になる・2026-12-01 ui-critic）。2 行まで＝主役の入力欄より軽く（文字が大きい設定では本文の大きさ＝入力欄より目立たせない・2026-12-02 ui-critic）。 */}
            <p style={quoteStyle(largeText)}>
              {/* 2 行までの短い引用は文節の切れ目で折り返す（「質／問で。」と割れて 2 行目に 3 字だけ残っていた・2026-12-02 ui-critic） */}
              {withPhraseBreaks(card.quote)}
            </p>
            <button type="button" onClick={openCard} style={{ ...btnLink, minHeight: 'var(--tap-min)', gap: 'var(--space-1)', marginLeft: 'calc(-1 * var(--space-1))' }}>
              {card.action}<ChevronRight size="1em" aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      <section aria-labelledby="dw-books-h" style={sectionGap}>
        <h3 id="dw-books-h" style={{ ...groupTitle, margin: 0 }}>本と話す</h3>
        {largeText ? (
          // 文字が大きい設定では、表紙を横に並べず縦の一覧に（小さな表紙＋書名 1 行・高さ 56・相談相手のシートの行と同じ形）。
          //   表紙の下の書名が 2 字＋… になって、文字を大きくした人ほど本を見分けられなかった（2026-12-02 ui-critic）。
          // まとまりの一覧の形（DESIGN §5）: カードの中に行・行の内側 12/16・区切り線は書名の頭から右端まで
          <ul style={{ ...cardBox, listStyle: 'none', margin: 0, padding: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            {list.slice(0, 4).map((b, i) => (
              <li key={b.id} style={{ position: 'relative' }}>
                {i > 0 && <span aria-hidden="true" style={listDivider} />}
                <button
                  type="button"
                  onClick={() => { track('dialogue_pick', { kind: 'book' }); onPickBooks?.([b.id]); }}
                  aria-label={`『${b.title}』と話す`}
                  style={{ display: 'flex', alignItems: 'stretch', gap: 'var(--space-3)', width: '100%', minHeight: 'var(--tap-min)', padding: '0 var(--space-4)', background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', color: 'var(--text)' }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', padding: 'var(--space-3) 0', flexShrink: 0 }}>
                    <MiniCover title={b.title} cover={b.cover} width={LIST_COVER_W} showTitle={false} />
                  </span>
                  <span style={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 'var(--space-2)', fontSize: 'var(--text-body)' }}>
                    {/* 書名は 2 行まで（文節で折り返す・表紙 32 には書名が無いので、書名が本を見分ける手がかり・「イシューからはじ…」と切れていた・2026-12-02 ui-critic） */}
                    <span aria-hidden="true" style={{ flex: 1, minWidth: 0, fontSize: 'var(--text-body)', fontWeight: 600, lineHeight: 1.4, paddingBlock: 'var(--space-2)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'keep-all', lineBreak: 'strict', overflowWrap: 'anywhere' }}>{withPhraseBreaks(shortBookTitle(b.title, 24), { scriptBreaks: true })}</span>
                    <ChevronRight size="1.2em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
                  </span>
                </button>
              </li>
            ))}
            {/* 5 冊目からは相談相手のシートで選ぶ（文字が大きい設定は 4 冊で打ち切るので、行き先を残す・2026-12-02 ui-critic） */}
            {list.length > 4 && (
              <li style={{ position: 'relative' }}>
                <span aria-hidden="true" style={listDivider} />
                {/* 本の行と同じ列（書名の頭）・同じ › の大きさと位置（2026-12-02 ui-critic） */}
                <button type="button" onClick={() => { track('dialogue_pick', { kind: 'more' }); onPickSeveral?.(); }} style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', width: '100%', minHeight: 'var(--tap-min)', padding: `var(--space-3) var(--space-4) var(--space-3) calc(var(--space-4) + ${LIST_COVER_W}px + var(--space-3))`, background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit', color: 'var(--text-2)', fontSize: 'var(--text-body)' }}>
                  <span style={{ flex: 1, minWidth: 0 }}>ほかの本（{list.length - 4} 冊）</span>
                  <ChevronRight size="1.2em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
                </button>
              </li>
            )}
          </ul>
        ) : (
        <ul style={{ listStyle: 'none', margin: '0 calc(-1 * var(--space-4))', padding: '0 var(--space-4)', display: 'flex', gap: 'var(--space-3)', overflowX: 'auto', scrollbarWidth: 'none', ...scrollFade }}>
            {list.map((b) => (
              <li key={b.id} style={{ flexShrink: 0, width: COVER_W }}>
                <button
                  type="button"
                  onClick={() => { track('dialogue_pick', { kind: 'book' }); onPickBooks?.([b.id]); }}
                  aria-label={`『${b.title}』と話す`}
                  style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', width: '100%', minHeight: 'var(--tap-min)', background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}
                >
                  <MiniCover title={b.title} cover={b.cover} width={COVER_W} />
                  {/* 行の頭に「ー」「ッ」を置かない（line-break: strict）。文字が大きいときは出さない（2 字＋… では何も伝わらない・
                      表紙に書名が描いてあり、ボタンにも名前がある・2026-12-02 ui-critic） */}
                  {!largeText && (
                  <span aria-hidden="true" style={{ fontSize: 'var(--text-caption)', color: 'var(--text-2)', lineHeight: 1.4, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'keep-all', overflowWrap: 'anywhere', lineBreak: 'strict' }}>
                    {withPhraseBreaks(shortBookTitle(b.title, 16), { scriptBreaks: true })}
                  </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
        {list.length >= 2 && (
          // 著者のチップと同じ枠のチップ（灰の文字だと節の見出しに見えた・2026-11-26 全体の UX 監査）
          <button type="button" onClick={() => { track('dialogue_pick', { kind: 'several' }); onPickSeveral?.(); }} style={{ display: 'inline-flex', alignItems: 'center', alignSelf: 'flex-start', gap: 'var(--space-1)', minHeight: 'var(--tap-min)', padding: '0 var(--space-3)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', background: 'transparent', color: 'var(--text)', fontSize: 'var(--text-sub)', cursor: 'pointer', fontFamily: 'inherit' }}>
            <BookCopy size="1em" aria-hidden="true" style={{ color: 'var(--text-2)', flexShrink: 0 }} />
            {/* 文字が大きくて 1 行に入らないときは文節で折り返す（「ぶつけ／る」と割れていた・2026-12-02） */}
            <span style={{ wordBreak: 'keep-all', overflowWrap: 'anywhere', textAlign: 'left', paddingBlock: 'var(--space-2)' }}>{largeText ? '2 冊を選んで話す' : withPhraseBreaks('2 冊を選んで、考えをぶつける')}</span>
          </button>
        )}
      </section>

      {authors.length > 0 && (
        <section aria-labelledby="dw-authors-h" style={sectionGap}>
          <h3 id="dw-authors-h" style={{ ...groupTitle, margin: 0 }}>著者と話す</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            {authors.map((a) => (
              <button
                key={a.key}
                type="button"
                onClick={() => { track('dialogue_pick', { kind: 'author', books: a.bookIds.length }); onPickBooks?.(a.bookIds, a.name); }}
                aria-label={`${a.name}さんの本と話す`}
                // 話し相手を選ぶ部品（枠のチップ・人の印）。押すと送る「たとえば」の相談例（塗りの面）と見分ける（2026-11-25 ui-critic）。
                style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', minHeight: 'var(--tap-min)', padding: '0 var(--space-3)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', background: 'transparent', color: 'var(--text)', fontSize: 'var(--text-sub)', cursor: 'pointer', fontFamily: 'inherit' }}
              >
                <UserRound size="1em" aria-hidden="true" style={{ color: 'var(--text-2)', flexShrink: 0 }} />
                {a.name}{a.bookIds.length > 1 && <span style={{ color: 'var(--text-3)', marginLeft: 'var(--space-1)' }}>{a.bookIds.length}&nbsp;冊</span>}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
