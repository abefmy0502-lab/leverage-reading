import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { btnPrimary, btnDanger } from '../styles/ui';
import { withPhraseBreaks } from './TightBubble';

const ConfirmContext = createContext({ confirm: async () => false });

const overlayStyle = {
  position: 'fixed',
  inset: 0,
  zIndex: 'var(--z-confirm)',
  background: 'var(--backdrop)',
  backdropFilter: 'var(--backdrop-blur)',
  WebkitBackdropFilter: 'var(--backdrop-blur)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 'var(--space-4)',
};

const cardStyle = {
  background: 'var(--c-card)',
  borderRadius: 'var(--radius)',
  padding: 'var(--space-6)',
  width: 'min(380px, 100%)',
  boxShadow: 'var(--shadow-overlay)',
  fontFamily: "var(--font-app)",
};

// 題と本文は文節の切れ目でだけ折り返す（「入っていま／せん」と語の途中で割れていた・2026-10-04）。
const titleStyle = {
  wordBreak: 'keep-all',
  overflowWrap: 'anywhere',
  fontSize: 'var(--text-body)',
  color: 'var(--text)',
  fontWeight: 600,
  margin: '0 0 var(--space-2)',
};

const messageStyle = {
  fontSize: 'var(--text-sub)',
  color: 'var(--text-2)',
  lineHeight: 1.6,
  margin: '0 0 var(--space-6)',
  whiteSpace: 'pre-line',
  // 文節の切れ目でだけ折り返す（「タグな／ど」「この操／作」と語の途中で切らない・2026-10-04）。
  wordBreak: 'keep-all',
  overflowWrap: 'anywhere',
};

const rowStyle = {
  display: 'flex',
  gap: 'var(--space-3)',
};
// 横に並べる 2 つは、収まらなければ折り返して縦に（2026-11-23 ui-critic・文字がいちばん大きいと「キャン／セル」
//   「共有す／る」と割れていた）。wrap-reverse なので、落ちたときは決める操作が上・やめるが下（縦に積むときと同じ順）。
//   ボタンの中は 1 行（nowrap）＝自動の最小幅が文字の幅になり、並べて収まらないときだけ折り返す。
//   flex-basis 0 で、並んでいるあいだは今までどおり半分ずつ。
const rowFitStyle = { ...rowStyle, flexWrap: 'wrap-reverse' };
const fitBtn = { flex: '1 1 0', whiteSpace: 'nowrap', fontSize: 'var(--text-body)' };

const cancelBtnStyle = {
  flex: 1,
  wordBreak: 'keep-all',
  overflowWrap: 'anywhere',
  minHeight: 48,
  // 縦に積んだときも文字がボタンの縁に付かないよう、左右にも余白（2026-09-29）。
  padding: 'var(--space-3) var(--space-4)',
  borderRadius: 'var(--radius)',
  border: '1px solid var(--border)',
  background: 'transparent',
  color: 'var(--text)',
  cursor: 'pointer',
  fontFamily: 'inherit',
  fontSize: 'var(--text-body)',
  fontWeight: 600,
};

// 主・破壊のボタンは ui.js の正典（btnPrimary / btnDanger）から作る（2026-11-15 アプリ全体の統一・同じ見た目を二重に書かない）。
//   ダイアログの 2 つ並びでは幅を分け合う（flex: 1・width は auto）。
const confirmBtnStyle = (danger) => ({
  ...(danger ? btnDanger : btnPrimary),
  flex: 1,
  width: 'auto',
});

export function ConfirmProvider({ children }) {
  const [pending, setPending] = useState(null);
  const trapRef = useFocusTrap(!!pending);
  const cancelRef = useRef(null);
  const confirmRef = useRef(null);
  // 最初に触れるボタン: ふつうは「決める」、消す操作（danger）は取り消せないので「やめる」側
  // （Enter の押し間違いで消さない・iOS のアラートと同じ・2026-09-29）。
  // フォーカストラップ（先頭のボタンへ移す）のあとに走るよう、このフックの後ろに置く。
  useEffect(() => {
    if (!pending) return;
    const el = pending.options.danger ? cancelRef.current : confirmRef.current;
    try { el?.focus({ preventScroll: true }); } catch { /* ignore */ }
  }, [pending]);

  const confirm = useCallback((options) => {
    return new Promise((resolve) => {
      // 前のダイアログが答えを待っているまま次が来たら、前のは閉じた扱いで終える（待ちが残らない・2026-12-18 点検）。
      setPending((prev) => {
        if (prev) { try { prev.resolve(prev.dismissValue); } catch { /* ignore */ } }
        return {
        options: {
          title: options.title || '確認',
          message: options.message || '',
          confirmLabel: options.confirmLabel || 'OK',
          cancelLabel: options.cancelLabel || 'キャンセル',
          danger: options.danger ?? false,
        },
        // 外側のタップ / Esc で閉じたときに返す値（既定 false＝キャンセルと同じ）。
        // キャンセル側のボタンが「それでも追加」のように何かを実行するときは null を渡し、
        // 閉じただけなら何もしないようにする（2026-09-29）。
        dismissValue: options.dismissValue === undefined ? false : options.dismissValue,
        resolve,
        };
      });
    });
  }, []);

  const finish = useCallback(
    (result) => {
      if (!pending) return;
      pending.resolve(result);
      setPending(null);
    },
    [pending]
  );

  // Allow Escape to cancel
  useEffect(() => {
    if (!pending) return undefined;
    const onKey = (e) => {
      // IME 変換中の Escape は「変換キャンセル」であってダイアログを閉じる意図ではない。
      if (e.key !== 'Escape' || e.isComposing || e.nativeEvent?.isComposing) return;
      // いちばん先（capture）で受けて止める: 下のシート・設定・モーダルの Esc まで届いて、
      // 確かめるダイアログと一緒に閉じていた（2026-09-30）。
      e.preventDefault();
      e.stopImmediatePropagation();
      finish(pending.dismissValue);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [pending, finish]);

  const stacked = !!pending && Math.max(String(pending.options.confirmLabel).length, String(pending.options.cancelLabel).length) >= 7;
  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}
      {pending && (
        // 出るときは、ほかのダイアログと同じ .modal / .modal-backdrop（components.css）。
        <div className="modal-backdrop" style={overlayStyle} onClick={() => finish(pending.dismissValue)} role="dialog" aria-modal="true" aria-labelledby="confirm-dialog-title" aria-describedby={pending.options.message ? 'confirm-dialog-message' : undefined}>
          <div ref={trapRef} className="modal" style={cardStyle} onClick={(e) => e.stopPropagation()}>
            <h2 id="confirm-dialog-title" style={titleStyle}>{typeof pending.options.title === 'string' ? withPhraseBreaks(pending.options.title) : pending.options.title}</h2>
            {pending.options.message && <p id="confirm-dialog-message" style={messageStyle}>{typeof pending.options.message === 'string' ? withPhraseBreaks(pending.options.message) : pending.options.message}</p>}
            {/* ボタンの文字が長い（8 字以上）ときは横に並べると語の途中で折り返すので、縦に積む
                （決める操作を上・やめるを下・iOS のアラートと同じ・2026-09-29）。 */}
            {/* 横に並べたときのボタンの中は 1 行に 6 字ほど（390 幅）。7 字以上は縦に積む（「選んだ本を消／す」と割れていた・2026-10-04）。 */}
            {/* 6 字までは並べ、収まらないときだけ折り返す（rowFitStyle・2026-11-23）。 */}
            <div style={stacked ? { ...rowStyle, flexDirection: 'column-reverse' } : rowFitStyle}>
              <button
                ref={cancelRef}
                type="button"
                style={stacked ? cancelBtnStyle : { ...cancelBtnStyle, ...fitBtn }}
                onClick={() => finish(false)}
                autoFocus={!!pending.options.danger}
              >
                {withPhraseBreaks(String(pending.options.cancelLabel))}
              </button>
              <button
                type="button"
                style={stacked ? confirmBtnStyle(pending.options.danger) : { ...confirmBtnStyle(pending.options.danger), ...fitBtn }}
                onClick={() => finish(true)}
                ref={confirmRef}
                autoFocus={!pending.options.danger}
              >
                {withPhraseBreaks(String(pending.options.confirmLabel))}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  return useContext(ConfirmContext).confirm;
}
