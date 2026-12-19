import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Trash2, Undo2, AlertTriangle, Info, X } from 'lucide-react';
import { withPhraseBreaks } from './TightBubble';
import { TOAST_SIZE } from '../styles/ui';

// 「元に戻す」つきの知らせの既定の長さ（2026-12-17 オーナー承認で 5 → 8 秒）。
export const UNDO_TOAST_MS = 8000;

const ToastContext = createContext({
  show: () => '',
  success: () => '',
  error: () => '',
  info: () => '',
  undo: () => '',
  dismiss: () => {},
  dismissAll: () => {},
});

// 下部バー（error / undo / info 用）の配色。success は下部バーを使わず、
// 中央の上品な ✓ HUD（toast-hud）で表現する。
const palette = {
  // トーストは画面と反転した色（明るい画面では濃い面・暗い画面では明るい面）。
  info: { bg: 'var(--text)', fg: 'var(--bg)', Icon: Info },
  error: { bg: 'var(--error)', fg: 'var(--accent-ink)', Icon: AlertTriangle },
  // 「元に戻す」つきの知らせ。印はふつう中立の ↶（状態の変更など）で、削除のときだけゴミ箱（2026-09-29）。
  //   以前はいつもゴミ箱で、「読書中に変更しました」まで消したように見えていた。
  undo: { bg: 'var(--text)', fg: 'var(--bg)', Icon: Undo2 },
  undoDelete: { bg: 'var(--text)', fg: 'var(--bg)', Icon: Trash2 },
  // ボタン付きの成功（下のバーで出す）。印は成功と同じ ✓。
  done: { bg: 'var(--text)', fg: 'var(--bg)', Icon: Check },
};

// 下のタブバー（またはシートの決定ボタンの欄）が出ているときは、その上に浮かべる（タブを隠さない）。
// どちらも無い画面（ログイン・キーボード表示中など）は下端から 16。
// タブの高さは実際の値（--tabbar-live-h・文字を大きくするとタブが高くなる・BottomNav が入れる）。
const BOTTOM_WITH_BAR = 'calc(var(--tabbar-live-h, var(--tabbar-h)) + var(--space-2) + env(safe-area-inset-bottom, 0px))';
const BOTTOM_PLAIN = 'calc(var(--space-4) + env(safe-area-inset-bottom, 0px))';
// 閉じている途中のシート（data-closing・QuickMemoSheet / 設定）は、もう無いものとして扱う
// （閉じ終わってから位置が 110px ほど跳ねていた・2026-09-29）。
const OPEN_DIALOG = '[role="dialog"][aria-modal="true"]:not([data-closing])';
const CLOSING_DIALOG = '[role="dialog"][aria-modal="true"][data-closing]';
function hasBottomBar() {
  if (typeof document === 'undefined') return false;
  // 閉じている途中のシートがあれば、閉じ終わるとキーボードも下りてタブが戻る。はじめからタブの上に出す
  // （キーボードが下りたあとに下端からタブの上へ跳ねていた・2026-09-30）。
  if (!document.querySelector(OPEN_DIALOG) && document.querySelector(CLOSING_DIALOG)) return true;
  if (document.body?.classList.contains('keyboard-open')) return false;
  return !!document.querySelector(`.bottom-nav:not(.is-hidden), ${OPEN_DIALOG}`);
}
// 右下に浮いたボタン（本の詳細の「メモを書く」＝data-fab）が見えているときは、その上に浮かべる
// （保存の知らせが 2 行になってボタンに重なり、押せなくなっていた・2026-09-29）。シートなどが開いている間は、
// ボタンはその下に隠れているので気にしない。
// data-toast-above: 下に固定した欄が決定ボタンの欄より高いとき（初日クイックスタートの「選んだ本」の列＋「次へ」）や、
// タブの上に浮いた新しい版の知らせ（UpdateBanner）は、その上端より上に浮かべる（重なって読めなかった・2026-10-04）。
// シートが開いている間は、いちばん上のシートの中の印だけを見る。
// 下のタブが無い画面（本の編集＝下に固定の保存の欄）でも、印があればその上に浮かべる（保存のボタンに重なっていた・2026-10-09）。
function barBottom() {
  if (typeof document === 'undefined') return BOTTOM_PLAIN;
  // キーボードが出ていても、開いているシートの下の欄（保存）に印があればその上に浮かべる
  //   （状態を変えてすぐメモのシートを開くと「元に戻す」の知らせが「保存」に約 4 秒重なっていた・2026-11-17 点検）。
  const kbOpen = document.body?.classList.contains('keyboard-open');
  const topDialog = [...document.querySelectorAll(OPEN_DIALOG)].pop();
  const dialogMark = !!topDialog?.querySelector('[data-toast-above]');
  if (!hasBottomBar() && ((kbOpen && !dialogMark) || !document.querySelector('[data-toast-above]'))) return BOTTOM_PLAIN;
  const dialogs = document.querySelectorAll(OPEN_DIALOG);
  const marks = dialogs.length
    ? [...dialogs[dialogs.length - 1].querySelectorAll('[data-toast-above]')]
    : [...document.querySelectorAll('[data-fab], [data-toast-above]')];
  let top = Infinity;
  let fab = false;
  for (const el of marks) {
    const r = el.getBoundingClientRect();
    if (r.height <= 0) continue;
    // 浮いた「メモを書く」は、出てくる動き（transform）の途中で測ると低い位置になる。決まった位置
    // （タブ＋12＋ボタンの実際の高さ --fab-live-h）の上 8 に置く（2026-10-11 ui-critic）。
    if (el.hasAttribute('data-fab')) { fab = true; continue; }
    if (r.top < top) top = r.top;
  }
  const FAB_TOP = 'calc(var(--tabbar-live-h, var(--tabbar-h)) + var(--space-3) + var(--fab-live-h, 48px) + var(--space-2) + env(safe-area-inset-bottom, 0px))';
  const rectBottom = top < Infinity ? `calc(${Math.max(0, Math.round(window.innerHeight - top))}px + var(--space-2))` : null;
  if (fab && rectBottom) return `max(${FAB_TOP}, ${rectBottom})`;
  if (fab) return FAB_TOP;
  if (rectBottom) return rectBottom;
  return hasBottomBar() ? BOTTOM_WITH_BAR : BOTTOM_PLAIN;
}

// 高さの位置は bottom ではなく transform で動かす（bottom を動かすと毎フレーム配置し直しになり、カクついていた・2026-09-30）。
const containerStyle = {
  position: 'fixed',
  left: '50%',
  bottom: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-2)',
  zIndex: 'var(--z-toast)',
  width: `min(${TOAST_SIZE.barMax}px, calc(100vw - 2 * var(--space-4)))`,
  pointerEvents: 'none',
};

// 読み上げの入れ物（エラー用・いつもの用）。並べ方は外の入れ物と同じ。
const regionStyle = { display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' };

// 文字を大きくして文とボタンが 1 行に収まらないときは、ボタン（と ×）を文の下の行へ回す（flex-wrap）。
// 以前は文の欄が縮みきって 1 字ずつ縦に割れていた（2026-10-08 ui-critic）。
const toastStyleBase = {
  pointerEvents: 'auto',
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  columnGap: 'var(--space-2)',
  rowGap: 0,
  // 右は閉じるボタン（押せる範囲 44）の内側の空きで足りるので詰める。
  padding: 'var(--space-1) var(--space-1) var(--space-1) var(--space-4)',
  minHeight: 'calc(var(--btn-h) + var(--space-1))', // 52
  borderRadius: 'var(--radius)',
  fontSize: 'var(--text-sub)',
  fontFamily: 'var(--font-app)',
  lineHeight: 'var(--leading-base)',
  boxShadow: 'var(--shadow-overlay)',
};

const closeBtnStyle = {
  background: 'none',
  border: 'none',
  color: 'inherit',
  cursor: 'pointer',
  padding: 0,
  minWidth: 'var(--tap-min)',
  minHeight: 'var(--tap-min)',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontFamily: 'inherit',
  flexShrink: 0,
};

const actionBtnStyle = {
  background: 'transparent',
  border: '1px solid currentColor',
  color: 'inherit',
  padding: 'var(--space-2) var(--space-3)',
  minHeight: 'var(--tap-min)',
  borderRadius: 'var(--radius)',
  fontSize: 'var(--text-sub)',
  fontWeight: 600,
  fontFamily: 'inherit',
  cursor: 'pointer',
  flexShrink: 0,
};

// 約物の空きを詰める（書体の palt に頼らない＝どの書体でも同じ幅・2026-09-30）。
//   閉じ括弧・句読点（」』）。、）は後ろの半分の空きを、文頭の開き括弧（「『（）は前の半分の空きを除く
//   （行頭の開き括弧の墨を左端にそろえる・DESIGN §5-1 と同じ考え）。
// 開き括弧を詰めるのは文の最初の 1 字だけ（折り返して行頭に来た「 は詰められない＝どこで折り返すかは描くまで分からない）。
//   なので、行頭に括弧が来やすい文（「設定 → orime → 「カメラ」…」など）は文の側で避ける。
const PUNCT_CLOSE = '」』）。、';
const PUNCT_OPEN = '「『（';
const tightStyle = { close: { marginRight: '-0.5em' }, open: { marginLeft: '-0.5em' } };
// 閉じの約物を詰めるのは文の最後の 1 字だけ（文の途中の「。」を詰めると、書体によっては次の字に重なった
//   ＝「フォローしました。相手の…」の「。」が「相」に食い込んだ・2026-11-23 ui-critic）。途中の約物は前の字とつなぐだけ。
function tightenPunct(nodes) {
  const list = Array.isArray(nodes) ? nodes : [nodes];
  let lastStr = -1;
  list.forEach((node, ni) => { if (typeof node === 'string' && node) lastStr = ni; });
  let first = true;
  const out = [];
  list.forEach((node, ni) => {
    if (typeof node !== 'string') { out.push(node); return; }
    let buf = '';
    const chars = Array.from(node);
    chars.forEach((ch, ci) => {
      const kind = PUNCT_CLOSE.includes(ch) ? 'close' : (first && ci === 0 && PUNCT_OPEN.includes(ch) ? 'open' : null);
      if (!kind) { buf += ch; return; }
      const isEnd = ni === lastStr && ci === chars.length - 1;
      const mark = <span key={`p${ni}-${ci}`} style={kind === 'open' || isEnd ? tightStyle[kind] : undefined}>{ch}</span>;
      if (kind === 'open') { if (buf) out.push(buf); buf = ''; out.push(mark); return; }
      // 閉じの約物は前の 1 字とつないで、行の頭に来させない（「開始できませんでした／。少し…」・2026-10-11 ui-critic）。
      //   文節の切れ目（<wbr>）が約物の直前に入っていたら外す。
      if (buf) { out.push(buf); buf = ''; }
      while (out.length && out[out.length - 1]?.type === 'wbr') out.pop();
      const last = out[out.length - 1];
      if (typeof last === 'string' && last) {
        const chars = Array.from(last);
        const tail = chars.pop();
        out[out.length - 1] = chars.join('');
        out.push(<span key={`g${ni}-${ci}`} style={{ whiteSpace: 'nowrap' }}>{tail}{mark}</span>);
      } else {
        out.push(mark);
      }
    });
    if (buf) out.push(buf);
    if (node) first = false;
  });
  return out;
}

const stripLeadingEmoji = (m) => String(m || '').replace(/^[←-⯿\u{1F000}-\u{1FAFF}️‍\s]+/u, '');

// 下部バー（error / undo / info）。success はここには来ない。
function ToastItem({ toast, onDismiss, onAction, onHold }) {
  // 完了など「やり終えた」知らせの取り消し（success）は ✓（「行動を完了しました」に ↶ が付いて、戻したように見えていた・2026-09-30）。
  const p = (toast.type === 'undo' && toast.destructive ? palette.undoDelete
    : toast.type === 'undo' && toast.success ? palette.done
    : palette[toast.type]) || palette.info;
  const Icon = p.Icon;
  return (
    <div
      className="toast-enter"
      style={{ ...toastStyleBase, background: p.bg, color: p.fg }}
      // 指・マウスが乗っている間と、中のボタンにフォーカスがある間は消える時間を止める（2026-10-11・WCAG 2.2.1）。
      onPointerEnter={() => onHold(toast.id, 'pointer', true)}
      onPointerLeave={() => onHold(toast.id, 'pointer', false)}
      onPointerCancel={() => onHold(toast.id, 'pointer', false)}
      onFocus={() => onHold(toast.id, 'focus', true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) onHold(toast.id, 'focus', false); }}
      // 読み上げは外側の入れ物（いつもある live region）に任せる。ここにも role を付けると
      // 入れ子になって 2 回読まれていた（2026-09-29）。
    >
      {Icon && <Icon size={16} aria-hidden="true" style={{ flexShrink: 0 }} />}
      {/* 左のアイコンがあるので、文の先頭の絵文字は外す（DESIGN §3-2・中央の ✓ と同じ）。 */}
      {/* 折り返すときは文節の切れ目で（「保存しまし／た。」と切らない・TightBubble と同じ BudouX）。 */}
      {/* 約物（」。、の後ろ・文頭の「の前）の空きを詰める（ボタンと並ぶ短い知らせが 390 幅で 1 行に収まるように・2026-09-30）。 */}
      {/* quote: 書名など長さの読めない名前。『』で囲み、入りきらない分は … で切って 1 行に収める（ボタンと並ぶ知らせは 1 行・
          「『数値化の鬼』を／削除しました。」と 2 行に折れていた・2026-10-04 ui-critic）。文の残り（message）は折り返さない。 */}
      {toast.quote ? (
        <span style={{ flex: '1 1 7em', minWidth: 0, display: 'flex', padding: 'var(--space-2) 0', whiteSpace: 'nowrap' }}>
          <span style={{ minWidth: '2.5em', overflow: 'hidden', textOverflow: 'ellipsis' }}><span style={{ marginLeft: '-0.5em' }}>『</span>{toast.quote}</span>
          <span style={{ flexShrink: 0 }}>』{stripLeadingEmoji(toast.message)}</span>
        </span>
      ) : (
      <span style={{ flex: '1 1 7em', minWidth: 0, whiteSpace: 'pre-line', wordBreak: 'keep-all', overflowWrap: 'anywhere', padding: 'var(--space-2) 0' }}>{tightenPunct(withPhraseBreaks(stripLeadingEmoji(toast.message)))}</span>
      )}
      {toast.action && (
        // 下の行に回ったときは右へ寄せる（× と並べる）。
        <button type="button" style={{ ...actionBtnStyle, marginLeft: 'auto' }} onClick={() => onAction(toast)}>
          {toast.action.label}
        </button>
      )}
      <button
        type="button"
        // ボタンと並ぶときは、× の押せる範囲（44）の内側の空きがあるので間（8）を詰める
        // （ボタンの枠と × の間は見た目 13 のまま・文の幅を 8 広げる・2026-09-30）。
        style={toast.action ? { ...closeBtnStyle, marginLeft: 'calc(-1 * var(--space-2))' } : closeBtnStyle}
        onClick={() => onDismiss(toast.id, { byUser: true })}
        aria-label="閉じる"
      >
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  );
}

// 中央の ✓ HUD（成功時）。下からせり上がるバーではなく、画面中央に一瞬だけ
// 上品に出して消える iOS 風の確認表示。アクションした手応えを邪魔せず伝える。
const hudContainerStyle = {
  position: 'fixed',
  inset: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 'var(--z-toast)',
  pointerEvents: 'none',
};

function ToastHud({ toast }) {
  // HUD 自体が ✓ を出すので、メッセージ先頭の絵文字（✅ / 💾 / 🎯 等）は除去。
  const message = stripLeadingEmoji(toast.message);
  return (
    <div
      className={toast.duration > 1150 ? 'toast-hud toast-hud-long' : 'toast-hud'}
      // 読み上げは外側の入れ物（いつもある live region）に任せる（入れ子で 2 回読まれていた・2026-09-30）。
      style={{
        '--hud-dur': `${toast.duration}ms`,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 'var(--space-3)',
        padding: 'var(--space-6)',
        minWidth: TOAST_SIZE.hudMin,
        maxWidth: `min(${TOAST_SIZE.hudMax}px, calc(100vw - 2 * var(--space-6)))`,
        background: 'var(--text)',
        color: 'var(--bg)',
        borderRadius: 'var(--radius)',
        boxShadow: 'var(--shadow-overlay)',
      }}
    >
      <span
        className="toast-hud-check"
        style={{
          width: TOAST_SIZE.hudIcon,
          height: TOAST_SIZE.hudIcon,
          borderRadius: '50%',
          border: '2px solid currentColor',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'inherit',
        }}
      >
        <Check size={28} strokeWidth={2.4} aria-hidden="true" />
      </span>
      {message && (
        <span style={{ fontSize: 'var(--text-sub)', fontWeight: 600, textAlign: 'center', lineHeight: 'var(--leading-base)', whiteSpace: 'pre-line', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
          {/* 文節の切れ目で折り返す（下のバーと同じ・「コピーし／ました。」と語の途中で割れていた・2026-12-19 ui-critic） */}
          {tightenPunct(withPhraseBreaks(message))}
        </span>
      )}
    </div>
  );
}

let counter = 0;
function makeId() {
  counter += 1;
  return `t-${Date.now().toString(36)}-${counter}`;
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [barPos, setBarPos] = useState(BOTTOM_PLAIN);
  const [barHold, setBarHold] = useState(false);
  const timersRef = useRef(new Map());
  const toastsRef = useRef([]);

  useEffect(() => {
    toastsRef.current = toasts;
  }, [toasts]);

  // timersRef: id → { t: タイマー, remaining: 残りの ms, startedAt, holds: 止めている理由の集まり }
  const clearTimer = useCallback((id) => {
    const rec = timersRef.current.get(id);
    if (rec) {
      clearTimeout(rec.t);
      timersRef.current.delete(id);
    }
  }, []);

  const dismiss = useCallback(
    (id, opts = {}) => {
      const toast = toastsRef.current.find((t) => t.id === id);
      clearTimer(id);
      setToasts((arr) => arr.filter((t) => t.id !== id));
      if (toast && !opts.skipExpire && opts.byUser !== true) {
        try {
          toast.onExpire?.();
        } catch {
          /* swallow */
        }
      }
    },
    [clearTimer]
  );

  const show = useCallback(
    (raw) => {
      // 文字だけを渡されても中身の無い知らせにしない（2026-11-16 読書計画で空の知らせが出ていた）。
      const opts = typeof raw === 'string' ? { message: raw } : (raw || {});
      const id = makeId();
      // ボタン（取消・行動にする・開く など）付きの成功は、押せない中央の ✓ ではなく
      // 下のバーで出す（中央の ✓ はボタンを持てず、押せる操作が黙って消えていた・2026-09-27）。
      // 印は成功と同じ ✓（palette.done）。
      const type = opts.type === 'success' && opts.action ? 'done' : (opts.type || 'info');
      const duration =
        typeof opts.duration === 'number'
          ? opts.duration
          : type === 'success'
          ? 1150 // ✓ HUD は一瞬で消える
          : type === 'undo'
          // 「元に戻す」は 8 秒（読んで考えている間に消えて戻せなかった・2026-12-17 オーナー承認・前は 5 秒）
          ? UNDO_TOAST_MS
          : type === 'error'
          ? 5000
          : 3500;
      const toast = {
        id,
        type,
        message: opts.message,
        quote: opts.quote || null,
        action: opts.action || null,
        destructive: !!opts.destructive,
        success: !!opts.success,
        onExpire: opts.onExpire,
        duration,
      };
      if (type !== 'success') {
        // 位置は次のフレームで決め直す（保存してすぐシートを閉じる所作では、知らせを出した瞬間はまだシートが開いて
        // キーボードも出ている＝下端に出て、閉じたあとタブの上へ跳ねていた・2026-09-30）。決まるまでの 1 フレームは透明。
        setBarPos(barBottom());
        setBarHold(true);
        requestAnimationFrame(() => { setBarPos(barBottom()); setBarHold(false); });
      }
      setToasts((arr) => [...arr, toast]);
      if (duration > 0) {
        const t = setTimeout(() => {
          dismiss(id);
        }, duration);
        timersRef.current.set(id, { t, remaining: duration, startedAt: Date.now(), holds: new Set() });
      }
      return id;
    },
    [dismiss]
  );

  // 消える時間を止める・続ける（下のバーに指・マウスが乗っている／フォーカスがある間・2026-10-11）。
  // 止めた時点の残りを覚え、離れたら残りの分だけ待つ（ゼロからやり直さない）。
  const hold = useCallback((id, reason, on) => {
    const rec = timersRef.current.get(id);
    if (!rec) return;
    const wasHeld = rec.holds.size > 0;
    if (on) rec.holds.add(reason); else rec.holds.delete(reason);
    const isHeld = rec.holds.size > 0;
    if (!wasHeld && isHeld) {
      clearTimeout(rec.t);
      rec.t = null;
      rec.remaining = Math.max(0, rec.remaining - (Date.now() - rec.startedAt));
    } else if (wasHeld && !isHeld) {
      // 離れてすぐ消えないよう、少なくとも 1.5 秒は残す。
      rec.remaining = Math.max(rec.remaining, 1500);
      rec.startedAt = Date.now();
      rec.t = setTimeout(() => dismiss(id), rec.remaining);
    }
  }, [dismiss]);

  const handleAction = useCallback(
    (toast) => {
      // User-initiated action: skip the on-expire callback so undo doesn't run delete.
      try {
        toast.action?.onClick?.();
      } finally {
        clearTimer(toast.id);
        setToasts((arr) => arr.filter((t) => t.id !== toast.id));
      }
    },
    [clearTimer]
  );

  // 値は作り直さない（知らせを出す・消すたびに、useToast を使う画面がすべて描き直されていた。
  // 行動の「元に戻す」など、知らせと一緒に動く操作が遅い端末で重くなっていた・2026-09-29）。
  const value = useMemo(() => ({
    show,
    success: (message, opts = {}) => show({ ...opts, type: 'success', message }),
    error: (message, opts = {}) => show({ ...opts, type: 'error', message }),
    info: (message, opts = {}) => show({ ...opts, type: 'info', message }),
    // destructive: 削除の取り消しならゴミ箱の印。省くと文面（「削除」「消しました」）から決める。
    // success: 完了の取り消し（「行動を完了しました」）なら ✓ の印（2026-09-30）。
    undo: ({ message, quote, onUndo, onExpire, duration = UNDO_TOAST_MS, destructive, success }) =>
      show({
        type: 'undo',
        message,
        quote,
        duration,
        onExpire,
        destructive: typeof destructive === 'boolean' ? destructive : /削除|消しました/.test(String(message || '')),
        success: !!success,
        action: { label: '元に戻す', onClick: onUndo },
      }),
    dismiss,
    // 下のバーの知らせを全部閉じる（全画面に近いシートを開くとき＝知らせがシートの中身とボタンに重なっていた・2026-11-27 点検）。
    //   元に戻すなどの処理は走らせない（閉じるだけ）。エラーは残す（何が起きたかを読めるように）。
    dismissAll: ({ keepErrors = true } = {}) => {
      toastsRef.current.filter((t) => t.type !== 'success' && !(keepErrors && t.type === 'error')).forEach((t) => dismiss(t.id, { skipExpire: true }));
    },
  }), [show, dismiss]);

  const hudToasts = toasts.filter((t) => t.type === 'success');
  const barToasts = toasts.filter((t) => t.type !== 'success');

  // 下部バーの高さ位置は、出ている間だけ見直す（シートが閉じた・キーボードが下りた・浮いたボタンが出たなどで変わる。
  // 出した瞬間の位置のままだと、タブやボタンに重なったまま残っていた）。出す瞬間の位置は show() で決める。
  // 動かすのは出たあとだけ（出る瞬間に前の位置から滑ってこないように）。
  const hasBar = barToasts.length > 0;
  const [barAnim, setBarAnim] = useState(false);
  useEffect(() => {
    if (!hasBar) { setBarAnim(false); return undefined; }
    const raf = requestAnimationFrame(() => setBarAnim(true));
    const recheck = () => setBarPos((cur) => { const next = barBottom(); return next === cur ? cur : next; });
    // 見直しは 0.5 秒ごと（2026-11-20 に 0.2 秒から＝打っている・スクロールしている間に、画面の測り直しを
    //   何度もさせていた）。画面の大きさ・キーボードの開閉はその場で見直す。
    const id = setInterval(recheck, 500);
    const vv = window.visualViewport;
    // 右下の「メモを書く」が出た・消えたときは、待たずにすぐ位置を見直す（MemoFab が知らせる・2026-09-30）。
    window.addEventListener('orime:fab', recheck);
    window.addEventListener('resize', recheck);
    if (vv) vv.addEventListener('resize', recheck);
    return () => {
      cancelAnimationFrame(raf); clearInterval(id);
      window.removeEventListener('orime:fab', recheck);
      window.removeEventListener('resize', recheck);
      if (vv) vv.removeEventListener('resize', recheck);
    };
  }, [hasBar]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* 中央 ✓ HUD（成功） */}
      <div style={hudContainerStyle} role="status" aria-live="polite">
        {hudToasts.slice(-1).map((toast) => (
          <ToastHud key={toast.id} toast={toast} />
        ))}
      </div>
      {/* 下部バー（エラー / 削除取消 / 情報）。読み上げの入れ物はエラー用（alert・assertive）と
          いつもの用（status・polite）に分けて、いつもある（中身が入ったときに読まれる）。
          以前は 1 つの入れ物の role を出し分けていたため、エラーが出た瞬間に入れ物ごと変わり読まれないことがあった（2026-10-11）。 */}
      {(() => {
        const errorToasts = barToasts.filter((t) => t.type === 'error');
        const otherToasts = barToasts.filter((t) => t.type !== 'error');
        const item = (toast) => <ToastItem key={toast.id} toast={toast} onDismiss={dismiss} onAction={handleAction} onHold={hold} />;
        return (
          <div style={{ ...containerStyle, gap: errorToasts.length && otherToasts.length ? 'var(--space-2)' : 0, transform: `translate(-50%, calc(-1 * (${barPos})))`, opacity: barHold ? 0 : 1, transition: barAnim ? 'transform var(--duration-fast) var(--ease-out)' : 'none' }}>
            <div role="status" aria-live="polite" style={regionStyle}>{otherToasts.map(item)}</div>
            <div role="alert" aria-live="assertive" style={regionStyle}>{errorToasts.map(item)}</div>
          </div>
        );
      })()}
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
