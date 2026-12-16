// 汎用ボトムシート — 本棚の「絞り込み / 並び」など、コントロールを画面から
// 隠して必要なときだけ引き出すための iOS 風シート。QuickMemoSheet の見た目
// （backdrop blur + sheet-up + ドラッグハンドル + safe-area）を踏襲し、
// アプリ全体で再利用できるよう最小の API（title / onClose / children / footer）
// に絞った。Esc / 右上の文字 / 背景タップ / 下スワイプ で閉じる（ハンドルは目印だけ）。
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { pushEscape } from '../lib/escapeStack';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useBlockEdgeSwipe } from '../hooks/useEdgeSwipeBack';
import { closeDelayMs, DURATION_FAST_MS } from '../lib/motion';
import { withPhraseBreaks } from './TightBubble';
import { holdOverlay } from '../lib/overlayFlag';

const backdrop = {
  position: 'fixed',
  inset: 0,
  background: 'var(--backdrop)',
  zIndex: 700,
  animation: 'leverage-fade-in var(--duration-fast) var(--ease-out)',
  WebkitBackdropFilter: 'var(--backdrop-blur-strong)',
  backdropFilter: 'var(--backdrop-blur-strong)',
};

const sheetWrap = {
  position: 'fixed',
  left: 0,
  right: 0,
  bottom: 0,
  zIndex: 701,
  background: 'var(--surface)',
  borderTopLeftRadius: 'var(--radius)',
  borderTopRightRadius: 'var(--radius)',
  boxShadow: 'var(--shadow-overlay)',
  display: 'flex',
  flexDirection: 'column',
  maxHeight: '85vh',
  // せり上がりは 0.3 秒・減速（motion-prompt #051 ボトムシート: easeOutCubic・2026-10-28 にトークンへ）
  animation: 'leverage-sheet-up var(--duration-base) var(--ease-out-expo)',
  fontFamily: 'var(--font-ui)',
};

// dismissAccent: 右上の言葉を「完了」と同じ栗色・600 にする（「N 冊を見る」のように決める言葉のとき・既定は「完了」だけ）。
// dismissLabel=null で右上の閉じるボタンを出さない。dismissible=false のあいだは
// 背景タップ・Esc・下スワイプ・ハンドルでも閉じない（取り込み中など、途中で閉じると困るとき）。
// layer='dialog': ほかのシート・設定の上に重ねる（AI に送る前の同意のシート＝メモを書くシート・設定の上から開く・2026-10-01）。
// subheader: 題の行のすぐ下に固定する 1 行（中身と一緒にスクロールしない・選べる数の補足など・2026-10-11）。
// eyebrow: 題の上の小さな 1 行（書名など・メモを書くシートと同じ形・長ければ … で切る・2026-10-11）。
// beforeClose: 閉じる前に確かめる（書きかけの変更があるときの「破棄しますか？」など）。false を返したら閉じない。
//   前は閉じる動きのあとに確かめていたので、「編集を続ける」を選ぶとシートが見えないまま残り、押せなくなっていた（2026-11-20）。
export default function BottomSheet({ title, eyebrow = '', onClose, beforeClose = null, children, footer, subheader = null, dismissLabel = '完了', dismissible = true, layer = null, dismissAccent = null }) {
  // 重なっている間の印（下のタブを畳む動きを省く・lib/overlayFlag.js）。
  useLayoutEffect(() => holdOverlay(), []);
  const onTop = layer === 'dialog';
  // 開いている間は左端スワイプで画面を戻さない（書きかけが確認なしに消えないように）
  useBlockEdgeSwipe(true);
  const sheetRef = useRef(null);
  // ♿ aria-modal の宣言どおり Tab を内部に閉じ込め、閉じたら元へ復帰。
  const trapRef = useFocusTrap(true);
  const dragStartYRef = useRef(null);
  const draggingRef = useRef(false);
  // 閉じは slide-down を経由（入りだけ滑らかで出が瞬間消滅、の非対称を解消）。
  const [closing, setClosing] = useState(false);
  const askingRef = useRef(false);
  const animateClose = async () => {
    if (closing || !dismissible || askingRef.current) return;
    if (beforeClose) {
      askingRef.current = true;
      let ok = true;
      try { ok = (await beforeClose()) !== false; } catch { ok = false; } finally { askingRef.current = false; }
      if (!ok) return;
    }
    // 動きを減らす設定では待たずに閉じる（2026-09-30）。
    const wait = closeDelayMs(DURATION_FAST_MS);
    if (!wait) { onClose?.(); return; }
    setClosing(true);
    setTimeout(() => onClose?.(), wait);
  };

  // Escape はいつも最新の animateClose を呼ぶ（前は開いたときの関数を掴み、書いたあとでも確かめずに閉じていた・2026-11-21）。
  const animateCloseRef = useRef(animateClose);
  animateCloseRef.current = animateClose;
  //   Escape はいちばん上に開いている層だけ（下のシート・設定まで一緒に閉じない・lib/escapeStack.js・2026-11-26 点検）。
  useEffect(() => pushEscape(() => animateCloseRef.current()), []);

  // 掴んで下に振ると閉じる（iOS シートの標準所作。ハンドル/ヘッダー起点のみ）。
  const onDragStart = (e) => {
    if (closing || !dismissible) return;
    dragStartYRef.current = e.touches?.[0]?.clientY ?? null;
  };
  const onDragMove = (e) => {
    if (dragStartYRef.current == null || !sheetRef.current) return;
    const dy = (e.touches?.[0]?.clientY ?? 0) - dragStartYRef.current;
    if (dy <= 0) return;
    draggingRef.current = true;
    sheetRef.current.style.transition = 'none';
    sheetRef.current.style.transform = `translateY(${dy}px)`;
  };
  const onDragEnd = (e) => {
    const startY = dragStartYRef.current;
    dragStartYRef.current = null;
    if (!draggingRef.current || !sheetRef.current || startY == null) return;
    draggingRef.current = false;
    const dy = Math.max(0, (e.changedTouches?.[0]?.clientY ?? startY) - startY);
    const el = sheetRef.current;
    el.style.transition = 'transform var(--duration-fast) var(--ease-out-quart)';
    if (dy > 110 && dismissible) {
      if (beforeClose) {
        // 確かめてから閉じる。閉じないなら元の位置へ戻す。
        el.style.transform = '';
        animateClose();
        return;
      }
      el.style.transform = 'translateY(100%)';
      setTimeout(() => onClose?.(), DURATION_FAST_MS);
    } else {
      el.style.transform = '';
    }
  };

  // 指の操作が打ち切られたら（通知・ほかの手の動き）元の位置へ戻す（途中の位置で止まったままだった・2026-11-21）。
  const onDragCancel = () => {
    dragStartYRef.current = null;
    if (!draggingRef.current || !sheetRef.current) return;
    draggingRef.current = false;
    const el = sheetRef.current;
    el.style.transition = 'transform var(--duration-fast) var(--ease-out-quart)';
    el.style.transform = '';
  };

  return (
    <>
      <div
        style={{ ...backdrop, ...(onTop ? { zIndex: 'var(--z-dialog)' } : {}), ...(closing ? { opacity: 0, transition: 'opacity var(--duration-fast) var(--ease-out)' } : {}) }}
        onClick={animateClose}
        aria-hidden="true"
      />
      <div
        ref={(el) => { sheetRef.current = el; trapRef.current = el; }}
        style={{
          ...sheetWrap,
          ...(onTop ? { zIndex: 'calc(var(--z-dialog) + 1)' } : {}),
          // 下の安全域は 1 回だけ: 決定ボタンの欄（footer）があればそちらが持つ。
          paddingBottom: footer ? 0 : 'env(safe-area-inset-bottom, 0px)',
          animation: closing
            ? 'leverage-sheet-down var(--duration-fast) var(--ease-in-out-cubic) forwards'
            : sheetWrap.animation,
        }}
        role="dialog"
        aria-modal="true"
        aria-label={title || 'シート'}
      >
        {/* 掴む所はページを動かさない（下に引いている間に、後ろの画面やシートの外が一緒に動いていた・2026-11-21）。 */}
        <div onTouchStart={onDragStart} onTouchMove={onDragMove} onTouchEnd={onDragEnd} onTouchCancel={onDragCancel} style={{ touchAction: 'none' }}>
          {/* ハンドルは押す部品ではなく「掴んで下へ」の目印（押せる範囲が 44 に満たないボタンにしない）。
              閉じるのは右上の文字・背景・Esc・下スワイプ。 */}
          <div style={{ padding: 'var(--space-2) 0 var(--space-1)' }}>
            <div className="lvg-sheet-handle" aria-hidden="true" />
          </div>
          {title && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', columnGap: 'var(--space-3)', rowGap: 0, flexWrap: 'wrap-reverse', minHeight: 'var(--tap-min)', padding: 'var(--space-1) var(--space-4) var(--space-2)', borderBottom: subheader ? 'none' : '1px solid var(--separator)' }}>
              {/* 文字を大きくしたとき: 題は文節の切れ目で折り返し、右の「キャンセル」「完了」は 1 行のまま
                  （「キャン／セル」と割れていた・2026-10-04）。題が 9 字ぶんの幅も取れないほど大きいときは、
                  「キャンセル」「完了」を題の上の行の右へ回し、題は全幅で折り返す（題が 1 行 3〜4 字に縮まない・
                  wrap-reverse なので回った行が上に来る・ふだんの大きさでは 1 行のまま）。 */}
              {eyebrow ? (
                <div style={{ flex: '1 1 0', minWidth: 'min(100%, 9em)' }}>
                  {/* 上の行の組み方（メモを書くシート・メモの全画面・読む前のシートで共通）: 小さな 1 行＝書名（13/--text-2・文字最大でも
                      --text-bar-max まで＝題より大きくならない）、題＝操作の名前（17/600）。 */}
                  <p style={{ margin: 0, fontSize: 'min(var(--text-meta), var(--text-bar-max))', color: 'var(--text-2)', lineHeight: 1.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{eyebrow}</p>
                  <h3 style={{ fontSize: 'var(--text-body)', fontWeight: 600, color: 'var(--text)', margin: 0, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{typeof title === 'string' ? withPhraseBreaks(title) : title}</h3>
                </div>
              ) : (
                <h3 style={{ flex: '1 1 0', minWidth: 'min(100%, 9em)', fontSize: 'var(--text-body)', fontWeight: 600, color: 'var(--text)', margin: 0, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{typeof title === 'string' ? withPhraseBreaks(title) : title}</h3>
              )}
              {/* 既定は「完了」（変更がその場で効くシート）。下に決定ボタンがあるシートは
                  dismissLabel="キャンセル" を渡す（決定の入口を 2 つにしない・iOS で「完了」は決定の意味）。 */}
              {/* 閉じられない間（取り込み中など）も場所は残して隠す（見出しの行の高さを変えない）。 */}
              {dismissLabel && (
                <button
                  type="button"
                  onClick={animateClose}
                  disabled={!dismissible}
                  aria-hidden={!dismissible || undefined}
                  tabIndex={dismissible ? undefined : -1}
                  // 押せる範囲は 44 のまま、文字の右端を画面の余白 16 にそろえる（右寄せ）。
                  style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', background: 'none', border: 'none', color: (dismissAccent ?? dismissLabel === '完了') ? 'var(--accent)' : 'var(--text-2)', fontSize: 'var(--text-body)', fontWeight: (dismissAccent ?? dismissLabel === '完了') ? 600 : 400, cursor: 'pointer', fontFamily: 'inherit', minHeight: 44, minWidth: 44, padding: 0, flexShrink: 0, marginLeft: 'auto', whiteSpace: 'nowrap', visibility: dismissible ? 'visible' : 'hidden' }}
                >
                  {dismissLabel}
                </button>
              )}
            </div>
          )}
        </div>
        {subheader && (
          <div data-sheet-subheader="" style={{ padding: '0 var(--space-4) var(--space-2)', borderBottom: '1px solid var(--separator)' }}>
            {subheader}
          </div>
        )}
        <div style={{ overflowY: 'auto', WebkitOverflowScrolling: 'touch', overscrollBehavior: 'contain', padding: 'var(--space-4)' }}>
          {children}
        </div>
        {footer && (
          // data-sheet-footer: ui-shots が iPhone の下の安全域（34）をまねて足す目印（scripts/ui-shots.mjs の SAFE_BOTTOM）。
          // data-toast-above: 知らせ（Toast）はこの欄の上端より上に浮かべる（ボタンが 2〜3 つの欄に重ねない・2026-10-04）。
          <div data-sheet-footer="" data-toast-above="" style={{ borderTop: '1px solid var(--separator)', padding: 'var(--space-3) var(--space-4) calc(var(--space-3) + var(--safe-bottom-kb))' }}>
            {footer}
          </div>
        )}
      </div>
    </>
  );
}
