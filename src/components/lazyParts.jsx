// ⚡ 起動を軽くするための「あとから読む部品」（2026-09-29）。
//
// 最初の画面（ホーム）に要らない重い部品を、使うときに読み込む。App.jsx は import 先を
// ここに替えるだけで、使い方（props）はそのまま。各部品は自分の Suspense を持つので、
// 読み込み中に画面全体が消えることはない（その場所だけ控えめな待ち表示）。
//
// さらに、ログイン済みの人（とネイティブアプリ）には、最初の描画が落ち着いたあと
// 手が空いたときに先読みしておく（タブや本の詳細を開いた瞬間に待たせない）。
import { memo, Suspense } from 'react';
import Spinner from './Spinner';
import { BookMemoListFallback, SkeletonBlock } from './Skeleton';
import { X } from 'lucide-react';
import { btnPrimaryOff, srOnly } from '../styles/ui';
import { isNative } from '../lib/iap';
import { readFoundingOffer } from '../lib/foundingOffer';
import PlanSkeletonRows from './PlanSkeletonRows';
import BilledLineSkeleton from './BilledLineSkeleton';
import { BILLED_SHAPE_FOUNDING, BILLED_SHAPE_ANNUAL } from '../lib/planOffers';
import { isLargeText } from '../lib/largeText';
import PlanCompare from './PlanCompare';
import { isAppStoreLive } from '../lib/appStore';
import { isDemo } from '../lib/supabase';
import { APP_READY_EVENT, isAppReady } from '../lib/appReady';
import { lazySync, preloadPart } from '../lib/lazySync';
import * as parts from './partLoaders';

const loaders = {
  bookMemoList: () => import('./BookMemoList'),
  bookMemoEditor: () => import('./BookMemoEditor'),
  bookSearchModal: () => import('./BookSearchModal'),
  actionList: () => import('./ActionList'),
  authScreen: () => import('./auth/AuthScreen'),
  authCallback: () => import('./auth/AuthCallback'),
  markdownSections: () => import('./MarkdownSections'),
  bookPhases: () => import('./BookPhases'),
  // 本の詳細だけの部品（この本について・この本で学べること・2026-10-11）。
  bookAbout: () => import('./BookAbout'),
  bookBrief: () => import('./BookBrief'),
  // 本の詳細だけの部品（起動のときに読まない・2026-11-29）。手が空いたら先読みする（prefetchAppParts）。
  bookFields: () => import('./BookFields'),
  readingTimeCard: () => import('./ReadingTimeCard'),
  doneReflection: () => import('./DoneReflection'),
  // 読みたいの本の詳細の「図書館で借りる」（カーリル・2026-12-01）
  libraryAvailability: () => import('./LibraryAvailability'),
};

function withSuspense(load, fallback, pick = null) {
  // 読み込み済みなら待つ間の表示を描かずに本物を描く（lib/lazySync.js・2026-12-16）。
  const Impl = lazySync(load, pick);
  function LazyPart(props) {
    return (
      <Suspense fallback={typeof fallback === 'function' ? fallback(props) : fallback}>
        <Impl {...props} />
      </Suspense>
    );
  }
  return LazyPart;
}

// 重ねて開く部品（シート・設定・ヘルプ・本を追加）を読み込んでいる間の待ち表示（2026-09-29）。
// 何も出さない（null）と押しても反応が無いように感じ、Spinner を置くと画面の流れの中に出て下が跳ねる。
// 本物と同じ背景（--backdrop）だけを先に重ねて「押せた」ことを伝える（本物が出たら入れ替わる）。
export function OverlayFallback({ solid = false }) {
  return (
    <div
      aria-busy="true"
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 'var(--z-popover)',
        background: solid ? 'var(--bg)' : 'var(--backdrop)',
        animation: 'lvg-fade-in var(--duration-fast) var(--ease-out) both',
      }}
    />
  );
}

// 有料プランの画面を読み込んでいる間の形（2026-12-01 ui-critic: スピナーだけで、閉じる × も題も無かった）。
//   右上の ×（すぐ閉じられる）→ 題 2 行 → 表紙 4 冊 → プランのカード 2 枚 → 下に固定の欄（押せない主ボタン）。
//   ダイアログの名前（aria-labelledby="paywall-title"）が指す見出しも先に置く（読み上げで名前の無いダイアログにしない）。
const skRow = { display: 'flex', alignItems: 'center' };
// Paywall.jsx の COMPACT_TEXT と同じ（大きな文字のときの下の欄の字）
const COMPACT_TEXT = 'min(var(--text-body), calc(var(--text-bar-max) + var(--space-1)))';
// reason は本物の Paywall と同じ（開いた入口）。入口で増える行（写真から書き起こしの「今月の 10 回を…」・さっきの相談の 2 行）の場所も取る（2026-12-02 ui-critic）。
export function PaywallFallback({ onClose, reason = null }) {
  // 余白・× の位置・題の上の間・表紙の間・幅は Paywall.jsx の本物と同じ（読み終えて跳ねない・2026-12-01 ui-critic）
  // 創業メンバー価格の期間中は、選択肢の下の注記 2 行・請求額 2 行・ボタンの下の注記の場所も取る（本物と同じ）。
  let founding = false;
  try { founding = !!readFoundingOffer().active; } catch { founding = false; }
  // Web（iPhone のアプリではない）は本物と同じく 1 枚のカードに 2 行・下の欄はボタンだけ（お試しの &native=1 は iPhone の形）
  // 文字が大きい設定のときは、本物（Paywall.jsx の compactFooter）と同じく下の欄を小さく組む
  const large = isLargeText();
  let native = isNative;
  try { native = isNative || (import.meta.env.DEV && new URLSearchParams(window.location.search).get('native') === '1'); } catch { /* ignore */ }
  return (
    <div aria-busy="true" style={{ position: 'relative', minHeight: '100%', background: 'var(--bg)', padding: 'calc(var(--space-8) + env(safe-area-inset-top, 0px)) var(--space-4) 0', boxSizing: 'border-box' }}>
      <div style={{ maxWidth: '36em', margin: '0 auto' }}>
        <h1 id="paywall-title" style={srOnly}>プラン</h1>
        <div style={{ display: 'flex', justifyContent: 'flex-end', minHeight: 44 }}>
          <button type="button" onClick={onClose} aria-label="閉じる" style={{ width: 44, height: 44, marginRight: 'calc(-1 * var(--space-3))', display: 'grid', placeItems: 'center', background: 'none', border: 'none', color: 'var(--text-2)', cursor: 'pointer', padding: 0 }}>
            <X size={22} aria-hidden="true" />
          </button>
        </div>
        <div aria-hidden="true">
          <div style={{ height: 'calc(var(--text-title) * 1.3)', display: 'flex', alignItems: 'center', marginTop: 'var(--space-2)' }}>
            <SkeletonBlock width="80%" height="var(--text-title)" radius="var(--radius)" />
          </div>
          <div style={{ height: 'calc(var(--text-title) * 1.3)', display: 'flex', alignItems: 'center' }}>
            <SkeletonBlock width="55%" height="var(--text-title)" radius="var(--radius)" />
          </div>
          {reason === 'free_ocr_used' && (
            <span style={{ ...skRow, height: 'calc(var(--text-sub) * 1.5)', marginTop: 'var(--space-2)' }}><SkeletonBlock width="85%" height="var(--text-sub)" /></span>
          )}
          <div style={{ display: 'flex', gap: 'var(--space-3)', marginTop: 'var(--space-6)' }}>
            {[0, 1, 2, 3].map((i) => <SkeletonBlock key={i} width={60} height={85} radius="var(--radius-cover)" />)}
          </div>
          {(reason === 'free_used' || reason === 'first_answer') && (
            // さっきの相談の 1 行（22 字で切る＝ふつうは 2 行・Paywall.jsx の lastAsk の骨組みと同じ）
            <span style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 'calc(var(--text-sub) * 0.5)', minHeight: 'calc(var(--text-sub) * 1.5 * 2)', marginTop: 'var(--space-2)' }}>
              <SkeletonBlock width="100%" height="var(--text-sub)" radius="var(--radius)" />
              <SkeletonBlock width="60%" height="var(--text-sub)" radius="var(--radius)" />
            </span>
          )}
          {/* プランの選択肢（名前 15×1.3 → 金額 17×1.5 → 補足 13×1.5＝Paywall.jsx の planName・billedAmount・planNote の行の高さ） */}
          {native ? (
            <>
          {[0, 1].map((i) => (
            <div key={i} style={{ marginTop: i ? 'var(--space-3)' : 'var(--space-6)', border: '1px solid var(--separator)', borderRadius: 'var(--radius)', background: 'var(--surface)', padding: 'var(--space-3) var(--space-4)', display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
              <SkeletonBlock width={24} height={24} radius="50%" style={{ flexShrink: 0 }} />
              {/* 年額の補足は期間外 2 行（月あたり・お得）／期間中 1 行（2 年目から）・月額は補足なし（本物の行の数） */}
              <PlanSkeletonRows notes={i === 0 ? (founding ? 1 : 2) : 0} />
            </div>
          ))}
            </>
          ) : (
            // Web の形（Paywall.jsx の Web の分岐）: 1 枚のカードに年額・月額の 2 行
            <div style={{ marginTop: 'var(--space-6)', border: '1px solid var(--separator)', borderRadius: 'var(--radius)', background: 'var(--surface)' }}>
              {[0, 1].map((i) => (
                <div key={i} style={{ padding: 'var(--space-3) var(--space-4)', borderTop: i ? '1px solid var(--separator)' : 'none', display: 'flex' }}>
                  <PlanSkeletonRows notes={i === 0 ? (founding ? 2 : 1) : 0} />
                </div>
              ))}
            </div>
          )}
          {native && founding && (
            <div style={{ marginTop: 'var(--space-3)' }}>
              <span style={{ ...skRow, height: 'calc(var(--text-meta) * 1.6)' }}><SkeletonBlock width="90%" height="var(--text-meta)" /></span>
              <span style={{ ...skRow, height: 'calc(var(--text-meta) * 1.6)' }}><SkeletonBlock width="70%" height="var(--text-meta)" /></span>
            </div>
          )}
          {/* 比べる表は決まった文だけなので本物をそのまま描く（PlanCompare.jsx・高さが跳ねない） */}
          <PlanCompare />
        </div>
      </div>
      <div aria-hidden="true" style={{ position: 'fixed', left: 0, right: 0, bottom: 0, padding: 'var(--space-3) var(--space-4) calc(var(--space-3) + env(safe-area-inset-bottom))', background: 'var(--bg)', borderTop: '1px solid var(--separator)' }}>
        <div style={{ maxWidth: '36em', margin: '0 auto' }}>
          {/* 請求額の行は本物と同じ字の形（BilledLineSkeleton・文字最大で 3 行になっても、部品が届いて欄が伸びない・2026-12-02 ui-critic） */}
          {native && <BilledLineSkeleton shape={founding ? BILLED_SHAPE_FOUNDING : BILLED_SHAPE_ANNUAL} fontSize={large ? COMPACT_TEXT : 'var(--text-body)'} margin={large ? '0 0 var(--space-2)' : '0 0 var(--space-3)'} />}
          <button type="button" disabled tabIndex={-1} style={{ ...btnPrimaryOff, ...(native && large ? { fontSize: COMPACT_TEXT, height: 'auto', minHeight: 'var(--btn-h)', paddingTop: 'var(--space-2)', paddingBottom: 'var(--space-2)' } : null) }}>{!native ? (isAppStoreLive ? 'App Store で入手' : 'App Store で近日公開') : '年額プランで始める'}</button>
          {native && founding && !large && (
            <span style={{ ...skRow, justifyContent: 'center', marginTop: 'var(--space-2)', minHeight: 'calc(var(--text-meta) * 1.5)' }}><SkeletonBlock width="60%" height="var(--text-meta)" /></span>
          )}
        </div>
      </div>
    </div>
  );
}

// タブの中身（振り返りの行動・記録／相談・AI 選書）を読み込んでいる間の形（2026-09-29）。
// スピナーだけの画面にしない（DESIGN §5「空・エラー・読み込み」）: 見出しの行＋カード 3 枚（枠 --separator）。
export function TabPanelSkeleton() {
  return (
    <div role="status" aria-label="読み込み中" aria-busy="true" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', padding: 'var(--space-3) var(--space-4) var(--space-8)' }}>
      <SkeletonBlock width="55%" height={24} radius="var(--radius)" style={{ marginBottom: 'var(--space-3)' }} />
      {[0, 1, 2].map((i) => (
        <div key={i} aria-hidden="true" style={{ background: 'var(--surface)', border: '1px solid var(--separator)', borderRadius: 'var(--radius)', padding: 'var(--space-4)', display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          <SkeletonBlock width="88%" height={16} />
          <SkeletonBlock width={i === 1 ? '64%' : '72%'} height={16} />
          <SkeletonBlock width={96} height={12} />
        </div>
      ))}
    </div>
  );
}

// 本の詳細のメモ一覧（＋メモカード・一文をシェア・シェア画像づくり）。待つ間は一覧と同じ骨組み。
export const BookMemoList = withSuspense(loaders.bookMemoList, (p) => <BookMemoListFallback afterList={p.afterList} withSummary={!!p.onSaveSummary} />);
// 全画面のメモ編集（画面の上に重ねて開くので、待つ間は何も出さない）。
export const BookMemoEditor = withSuspense(loaders.bookMemoEditor, null);
// 本を検索するシート（シートの中に待ち表示）。
export const BookSearchModal = withSuspense(loaders.bookSearchModal, <Spinner />);
// 振り返り › 行動（となりのサブタブと同じ待ち表示＝カードの形の骨組み）。
export const ActionList = withSuspense(loaders.actionList, <TabPanelSkeleton />);
// ログイン画面・ログインのリンクから戻ったとき（ログイン済みの人には要らない）。
export const AuthScreen = withSuspense(loaders.authScreen, null);
export const AuthCallback = withSuspense(loaders.authCallback, <Spinner />);
// ロゴ長押しのお礼（隠し機能）。
// AI の読書計画・解析などの Markdown 表示（本の詳細）。元が memo なので包みも memo のまま。
// 待つ間は文の行の骨組み 3 行（何も出さずに後から押し下げない）。
const markdownFallback = (
  <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
    <SkeletonBlock width="100%" height={16} />
    <SkeletonBlock width="92%" height={16} />
    <SkeletonBlock width="60%" height={16} />
  </div>
);
export const MarkdownSections = memo(withSuspense(loaders.markdownSections, markdownFallback));

// この本について・この本で学べること（本の詳細だけ）。待つ間は同じ場所にカード 1 枚ぶんの骨組み
// （本の詳細は先読みしているので、ふつうは出ない）。
export const BookAbout = withSuspense(loaders.bookAbout, (p) => (
  p.variant === 'fold'
    ? <SkeletonBlock width="100%" height={48} radius="var(--radius)" style={p.style} />
    : <SkeletonBlock width="100%" height={p.variant === 'compact' ? 64 : 120} radius="var(--radius)" style={p.style} />
));
export const BookBrief = withSuspense(loaders.bookBrief, (p) => <SkeletonBlock width="100%" height={48} radius="var(--radius)" style={p.style} />);

// 本の追加・編集画面の各段階（読みたい／積読／読書中／読了）と、下に固定する保存ボタン。
// 待つ間は欄の形の骨組み（小さな見出し 12 ＋ 入力欄 48 を 3 組・組の間 24＝Field と同じ）。
const phaseFallback = (
  <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
    {[0, 1, 2].map((i) => (
      <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
        <SkeletonBlock width={80} height={12} />
        <SkeletonBlock width="100%" height={48} radius="var(--radius)" />
      </div>
    ))}
  </div>
);
// 保存の欄は BookPhases の EditSaveBar と同じ形・同じ高さで、押せない主ボタンを置いておく。
const saveBarFallback = (
  <div data-toast-above="" style={{ flexShrink: 0, borderTop: '1px solid var(--separator)', background: 'var(--bg)', padding: 'var(--space-3) var(--space-4) calc(var(--space-3) + env(safe-area-inset-bottom, 0px))' }}>
    <button type="button" disabled aria-busy="true" style={btnPrimaryOff}>保存</button>
  </div>
);
const phase = (name, fallback = phaseFallback) => withSuspense(loaders.bookPhases, fallback, name);
export const WantPhase = phase('WantPhase');
export const BeforePhase = phase('BeforePhase');
export const ReadingPhase = phase('ReadingPhase');
export const DonePhase = phase('DonePhase');
export const EditSaveBar = phase('EditSaveBar', saveBarFallback);

// 本の詳細の分野・フォルダの行、読書の時間の行、読了の問い（2026-11-29・起動の本体から外した）。
//   ふつうは手が空いたときに先読みが済んでいるので、待つ形は出さない（null）。
const named = (load, name, fallback = null) => withSuspense(load, fallback, name);
export const BookFieldLinks = named(loaders.bookFields, 'BookFieldLinks');
export const BookFolderLinks = named(loaders.bookFields, 'BookFolderLinks');
export const BookFieldsSheet = named(loaders.bookFields, 'BookFieldsSheet');
export const BookReadingTime = named(loaders.readingTimeCard, 'BookReadingTime');
export const DoneQuestions = named(loaders.doneReflection, 'DoneQuestions');
export const BeforeAfter = named(loaders.doneReflection, 'BeforeAfter');
export const LibraryAvailability = withSuspense(loaders.libraryAvailability, null);

// 手が空いたときに先読みする（ログイン済み・ネイティブだけ。LP を見に来た人の通信は増やさない）。
function looksSignedIn() {
  try {
    if (isNative || isDemo) return true;
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i) || '';
      if (k.startsWith('sb-') && k.endsWith('-auth-token')) return true;
    }
  } catch { /* storage が使えないときは先読みしない */ }
  return false;
}

const idle = (fn, timeout) => (
  typeof window.requestIdleCallback === 'function'
    ? window.requestIdleCallback(fn, { timeout })
    : window.setTimeout(fn, 1)
);

// 振り返り › メモ・相談は App.jsx 側ですでに lazy。同じモジュールを先に温めておくだけ。
export function prefetchAppParts() {
  if (typeof window === 'undefined' || !looksSignedIn()) return;
  // オフラインでは先読みしない（読めないと main.jsx の vite:preloadError で再読み込みになるため）。
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const queue = [
    loaders.actionList,
    parts.loadMyBookBrain,
    parts.loadReview,
    loaders.bookMemoList,
    loaders.markdownSections,
    loaders.bookAbout,
    loaders.bookBrief,
    loaders.bookPhases,
    loaders.bookMemoEditor,
    loaders.bookSearchModal,
    loaders.bookFields,
    loaders.readingTimeCard,
    loaders.doneReflection,
    loaders.libraryAvailability,
    // 押したら重ねて開く部品（待つ間は何も出さない＝null なので、読めていないと押しても
    // しばらく何も起きないように感じる・2026-09-29）。よく押す順に温めておく。
    parts.loadHomeQuickMemo,
    parts.loadQuickMemoSheet,
    parts.loadAddBookModal,
    parts.loadActionEditModal,
    parts.loadCoverFixModal,
    parts.loadShareSheet,
    parts.loadAccountSettings,
    parts.loadTokenSheet,
    parts.loadPaywall,
    parts.loadReadingRecord,
    parts.loadBookAdvisor,
  ];
  // 指で触れている間・触れた直後は読まない（読み込んだ部品を組み立てる間は手がふさがり、押した形や
  // 次の画面が遅れて出ていた・2026-09-29）。触れてから 800ms たってから続きを読む。
  let lastInput = -Infinity;
  window.addEventListener('pointerdown', () => { lastInput = performance.now(); }, { capture: true, passive: true });
  const next = () => {
    const wait = 800 - (performance.now() - lastInput);
    if (wait > 0) { window.setTimeout(() => idle(next, 2000), wait); return; }
    const load = queue.shift();
    if (!load || navigator.onLine === false) return;
    preloadPart(load).catch(() => { /* 先読みの失敗は無視（使うときにもう一度読む） */ }).finally(() => idle(next, 2000));
  };
  // 最初の画面ができてから（ホームの本を描いた＝appReady のあと 1.2 秒・さらに手が空いたとき）。
  //   前は load の 1.5 秒後に始めていて、本の読み込みが遅い端末ではホームが出る前に部品の組み立てが重なっていた（2026-12-16）。
  //   最初の画面の知らせが来ないとき（ログインの画面など）は load の 4 秒後。
  let started = false;
  const begin = () => {
    if (started) return;
    started = true;
    window.setTimeout(() => idle(next, 3000), 1200);
  };
  const afterLoad = () => {
    if (isAppReady()) { begin(); return; }
    window.addEventListener(APP_READY_EVENT, begin, { once: true });
    window.setTimeout(begin, 4000);
  };
  if (document.readyState === 'complete') afterLoad();
  else window.addEventListener('load', afterLoad, { once: true });
}
