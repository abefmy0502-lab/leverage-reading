// 💬 相談（旧称「マイ読書脳」・コード識別子は MyBookBrain のまま）— 自分のメモを根拠に答える AI。
//
// SPEC §3: 画面の中は会話だけ。上部は 1 行（何を根拠に答えるか＋履歴の時計＋「…」）。
//   会話（既定）/ 過去の相談（時計）/ 学びを書く・根拠にできる情報（「…」）
// 答えは「結論 → 明日からできる一歩（行動に追加）→ 根拠を見る（畳む）」の順に組み替えて見せる。
//
// chat_messages live in Supabase; book_memos with source_type='personal'
// are written for personal learnings and surface in the Review tab too.

import CareNote from './CareNote';
import { needsCareLine } from '../lib/advisorInterview';
import { useChatImmersive, userScrollingNow } from '../hooks/useChatImmersive';
import { useKeepScrollAnchored } from '../hooks/useKeepScrollAnchored';
import { Fragment, cloneElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { markActivation } from '../lib/activation';
import { supabase, isSupabaseConfigured, isDemo, demoScenario } from '../lib/supabase';
import { useAuth } from '../hooks/useAuth';
import { useAllActions } from '../hooks/useAllActions';
import { useToast } from './Toast';
import { useConfirm } from './ConfirmDialog';
import { setConsultBackGuard } from '../lib/consultBack';
import { toMessage, toSaveMessage, OFFLINE_SAVE_MESSAGE } from '../lib/errors';
import { streamMyBookBrain, prewarmKnowledge, invalidateKnowledgeCache, EVIDENCE_PREFIX, consultAgoLabel } from '../lib/ai';
import { ensureAiConsent } from '../lib/aiConsent';
import { btnPrimary as uiBtnPrimary, btnPrimaryOff as uiBtnPrimaryOff, btnGhost as uiBtnGhost, btnGhostOff as uiBtnGhostOff, btnText as uiBtnText, btnLink as uiBtnLink, btnLinkQuiet as uiBtnLinkQuiet, groupTitle, fieldNote, input as uiInput, scrollFade } from '../styles/ui';
import { track, EVENTS } from '../lib/analytics';
import { LIMITS } from '../lib/limits';
import { answerActionStatus, rememberAnswerActionAdded, forgetAnswerActionAdded } from '../lib/consultActionAdded';
import KnowledgeManager from './KnowledgeManager';
import PullToRefresh from './PullToRefresh';
import EmptyState from './EmptyState';
import DialogueWorld from './DialogueWorld';
import KeepInsightSheet from './KeepInsightSheet';
import ErrorMessage from './ErrorMessage';
import TightBubble, { withPhraseBreaks, glueShortTitles } from './TightBubble';
import { isLargeText } from '../lib/largeText';
import { createSendGuard } from '../lib/sendGuard';
import TokensOutCard, { trialCancelLineStyle } from './TokensOutCard';
import PoolOutCard from './PoolOutCard';
import { SkeletonBlock } from './Skeleton';
import { consultShareMessage, shareReferral } from '../lib/referral';
import { isAppStoreLive, storeLinkFor } from '../lib/appStore';
import { SITE_URL } from '../lib/legalLinks';
import { X, MessageCircle, History, BookOpenCheck, Target, Check, RotateCw, MoreHorizontal, ChevronLeft, ChevronDown, ChevronRight, PencilLine, Share as ShareIcon, ArrowUp, Square, Plus, Minus, Sprout, Trash2, SlidersHorizontal, FileText } from 'lucide-react';
import PromptMakerSheet from './PromptMakerSheet';
import { rememberConsultAsk } from '../lib/lastConsultAsk';
import ContextMenu from './ContextMenu';
import { usePaywall } from '../state/PaywallContext';
import { nextResetLabelJa, isFreePoolOut, FREE_POOL_EVENT } from '../lib/freeTrial';
import { TOKEN_COSTS, monthDayLabelJa, remainingAnswersLabel } from '../lib/tokens';
import { showFreeTokenCount, answerCountLabel, TRIAL_TOKENS, PAID_TOKENS as PLAN_TOKENS } from '../lib/tokenAmounts';
import { isLowTokens } from '../lib/tokenUsage';
import TokenUsageSheet from './TokenUsageSheet';
import { shouldShowTrialNudge, trialNudgeCopy, isTrialNudgeDone, markTrialNudgeDone, normalizeTrialLabel, trialCancelShortLine } from '../lib/trialNudge';
import { getIntroOffer } from '../lib/iap';
import { firstAnswerTrialGroup, isFirstAnswerTrialMoment, canOfferFirstAnswerTrial, holdGrownNudge, firstAnswerTrialText, isFirstAnswerTrialDone, markFirstAnswerTrialDone } from '../lib/firstAnswerTrial';
import { shouldAskForReview, markReviewAsked, askForReview } from '../lib/reviewRequest';
import { isNotifyOptInDone, canOfferNotify, notifyPromptedWithin } from '../lib/notifyOptIn';
import { growthMeterText, firstAnswerEvidence, takeFirstConsult, takeMemosReached, getOnboardPath } from '../lib/firstDay';
import { earlyShelfUsedCount } from '../lib/earlyShelf';
import { composerChrome, answerEndScrollTop, isTouchUi } from '../lib/composerView';
import { useComposerHeight } from '../hooks/useComposerHeight';
import { NATIVE_KEYBOARD_EVENT } from '../lib/native';
import { encodeThreadRef, isThreadRef, threadRootOf, groupConsults, threadScopeOf, threadTitleOf, lastConsultThread } from '../lib/consultThreads';
import { scopeKind, scopeHeading, scopeNote, scopeQuestions } from '../lib/dialogueWorld';
import { buildConsultExamples, standaloneAction, shortTitle, hasSummaryMemo, countSummaryMemos, fmtTokens, consultsLeft, memoSearchQuery, answerStepToAction, stripScenePrefix, selectThreadTurns, isCompletedAnswer, parseAskSection, nextStepChips, wantsAction, isBookLookup, lookupTerm, shouldDecide, isLastAnswer, countAsks, askProgressText, answerAsks, DECIDE_CHIP, DECIDE_REQUEST, lensOf, usedLenses, isWorkConsult, LENS_NEXT_LINE, advisorDraftFromConsult, askLimitFor } from '../lib/consultHelpers';
import { advisorExamplesFor } from '../lib/advisorExamples';
import { openOverlap } from '../lib/overlap';
import LibrarySearchHit from './LibrarySearchHit';
import { buildSnippet, compileTerms, splitQuery } from '../lib/librarySearch';
import { tomorrowLocal } from '../lib/dates';
import { QUOTE_PREFIX, decodeQuoteRefs, stripQuotes, stripPageRefs } from '../lib/evidenceCheck';
import NotifyOptInCard from './NotifyOptInCard';
import MemoAnswer from './MemoAnswer';
import { runMemoAnswer } from '../lib/memoAnswerRun';
import { loadAllMemoRows, peekAllMemoRows, withCachedMemos } from '../hooks/useAllMemoRows';
import { useAppDataCache } from '../state/AppDataCache';

// ホーム・本の詳細・すべての本の検索から渡される「最初の一手」（preset）は、App 側では
// 消えずに残る。相談タブを開き直すと MyBookBrain が作り直されるので、使い終わった
// preset の nonce をここ（画面の作り直しでも消えない場所）に覚えて、二度と実行しない。
// （覚えておかないと、開き直すたびに同じ質問が送られて AI の回数を消費していた）
const consumedPresets = new Set();
const consumePreset = (kind, nonce) => {
  if (nonce == null) return false;
  const key = `${kind}:${nonce}`;
  if (consumedPresets.has(key)) return false;
  consumedPresets.add(key);
  return true;
};

import BottomSheet from './BottomSheet';
import RoadmapReflectSheet from './RoadmapReflectSheet';
import { useGoals } from '../hooks/useGoals';
import { roadmapHorizons } from '../lib/goalRoadmap';
import PartnerAvatar, { PartnerRow, PartnerBooksSheet, AVATAR_SIZE, AVATAR_SIZE_SMALL, partnerRowStacked } from './PartnerAvatar';
import { unreadBooksInAnswer } from '../lib/unreadBooks';
import { consultPartner, partnerFromScope, bookForRef, shelfBookForTitle, withVoice, decodeVoice, encodeVoice, perbookSummaryPartner, VOICE_PREFIX } from '../lib/consultPartner';
import { fetchAllRows } from '../lib/fetchAllRows';
import { nestQuotes } from '../lib/nestQuotes';
import { revealInScroller } from '../lib/motion';
import { cmpStr } from '../lib/cmpStr';

// 相談を送るときのオフラインの文（上の行に「オフラインです。」が出ているので、次にすることだけ・2026-10-10）。
const OFFLINE_SEND_MESSAGE = 'オフラインです。つながってから、もう一度送ってください。';

// 1 文字も出る前に「止める」を押したときの答え（履歴にもこの文で残る）。
const STOPPED_EMPTY = '答えを止めました。';
// 前の版で保存した「回答を中止しました。」も、止めた答えとして見る（2026-11-28 言い換え）
const isStoppedText = (c) => c === STOPPED_EMPTY || c === '回答を中止しました。';
// 送った直後の「中止」を数えない時間（送るボタンの 2 度押しで答えを止めない・2026-11-26）。
const STOP_GRACE_MS = 700;
// 💬 メモが答える相談（AI を使わない答え・2026-10-01）のやりとりは、画面の上だけに置く（local: true・id は memo-）。
//   chat_messages には保存しない＝過去の相談・続きの相談の文脈（threadBlock）・相談例の「前に相談した…」に入れない。
//   「新しい相談をはじめる」で消える（アプリを開いている間は、ほかのタブへ移って戻っても残る）。
const isLocalMsg = (m) => !!(m && (m.local || /^memo-/.test(String(m.id))));

// 答えを作っている途中で相談の画面を離れても、答えは最後まで作って履歴に残す
// （以前は離れた瞬間に止めていたため、原価だけかかって答えは途中で切れていた）。
// 戻ってきたら、その質問と答えを会話に出す。画面を作り直しても消えない場所に覚えておく。
// text: 書けたところまでの答え（戻った画面の待ちの吹き出しに出す）・onText: 戻った画面が続きを受け取る（2026-11-26）。
let backgroundAsk = null; // { questionAt, done, finishedAt, leftWhileRunning, promise, controller, text, onText }

// 相談の画面を離れて（下のタブ・上のサブタブを切り替えて）戻ってきたときは、同じ会話と
// 同じ相談相手のまま続ける。新しい会話になるのは、アプリを開き直したとき（再読み込み）と
// 「新しい相談をはじめる」を押したときだけ。画面を作り直しても消えない場所に覚えておく。
// { userId, clearedAt, scopeIds, answerMode, messages, scrollTop }
let session = null;

// 📚 答え方（2026-09-27）: 'fused'＝まとめて（選んだ本の考え方を合わせて 1 つの答えに・既定）/
//   'perbook'＝本ごとに（本ごとの視点を並べてくらべる）。見る人ごとの好みなので端末にも覚える。
const ANSWER_MODE_KEY = 'brain-answer-mode';
const ANSWER_MODES = [
  { id: 'fused', label: 'まとめて', sub: '1 つの答えに' },
  { id: 'perbook', label: '本ごとに', sub: '本ごとに並べてくらべる' },
];
const answerModeLabel = (id) => (ANSWER_MODES.find((m) => m.id === id) || ANSWER_MODES[0]).label;
const loadAnswerMode = () => {
  try { return localStorage.getItem(ANSWER_MODE_KEY) === 'perbook' ? 'perbook' : 'fused'; } catch { return 'fused'; }
};
// 境界（clearedAt）が決まる前に離れたときは、覚えていないのと同じ扱い（初めて開いたときと同じ手順）。
const sessionFor = (userId) => (session && userId && session.userId === userId && session.clearedAt !== undefined ? session : null);
const rememberSession = (userId, patch) => {
  if (!userId) return;
  if (!session || session.userId !== userId) session = { userId, clearedAt: undefined, scopeIds: [], messages: [], scrollTop: 0 };
  Object.assign(session, patch);
};

// ⚡ 過去の相談の先読み（起動して手が空いたとき・App.jsx・2026-12-16）。はじめて相談を開いたとき、読み込み中の
//   1 段目の描画を飛ばして過去の相談の入った画面から描く（2 回目に開いたときと同じ速さにする）。開いたあとの読み直しは今までどおり。
//   読んでから 3 分を過ぎた控えは使わない（ほかの端末で相談していたら古い）。
let historyPrefetch = null; // { userId, at, rows | null, promise }
const HISTORY_PREFETCH_TTL_MS = 3 * 60 * 1000;
const fetchHistoryRows = (userId) => fetchAllRows(() => supabase
  .from('chat_messages')
  .select('*')
  .eq('user_id', userId)
  .order('created_at', { ascending: false })
  .order('id', { ascending: false }), { maxPages: 3 });
export function prefetchConsultHistory(userId) {
  if (!userId || !isSupabaseConfigured) return;
  if (sessionFor(userId)) return; // もう開いた（覚えている会話から出す）
  if (historyPrefetch && historyPrefetch.userId === userId) return;
  const entry = { userId, at: 0, rows: null, promise: null };
  entry.promise = fetchHistoryRows(userId).then(({ data, error }) => {
    if (!error) { entry.rows = data || []; entry.at = Date.now(); }
  }).catch(() => {});
  historyPrefetch = entry;
}
// 先読みが済んでいて新しければ、その行（新しい順）を 1 回だけ渡す。
function takePrefetchedHistory(userId) {
  const e = historyPrefetch;
  if (!e || e.userId !== userId || !e.rows || Date.now() - e.at > HISTORY_PREFETCH_TTL_MS) return null;
  historyPrefetch = null;
  return e.rows;
}

// 相談の上の「あなたのメモ N 件」の数の端末の控え（利用者ごと・2026-11-20）。
export const CONSULT_STATS_PREFIX = 'orime.consultStats.v1:';
function readCachedMemoStats(userId) {
  if (!userId) return null;
  try {
    const v = JSON.parse(localStorage.getItem(CONSULT_STATS_PREFIX + userId) || 'null');
    if (!v || typeof v !== 'object') return null;
    const n = (k) => (Number.isFinite(Number(v[k])) && Number(v[k]) >= 0 ? Math.floor(Number(v[k])) : 0);
    return { cards: n('cards'), personal: n('personal'), summaries: n('summaries'), summaryBooks: n('summaryBooks') };
  } catch { return null; }
}
function writeCachedMemoStats(userId, stats) {
  if (!userId || !stats) return;
  try { localStorage.setItem(CONSULT_STATS_PREFIX + userId, JSON.stringify(stats)); } catch { /* ignore */ }
}

// 相談の上の「あなたのメモ N 件」の数を数える（相談を開いたとき・起動して手が空いたときの先読みで共通・2026-12-16）。
//   メモの件数（カード式＋学び）は book_memos の全件を 1 回で数え、「この本のまとめ」の入っている本を 1 冊 1 件として足す。
async function countConsultStats(userId) {
  const [cardsRes, personalRes, booksFieldsRes] = await Promise.all([
    supabase
      .from('book_memos')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId),
    supabase
      .from('book_memos')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('source_type', 'personal'),
    // 選書理由（book_reason）も根拠にできる情報に並ぶので数える（上部の件数と一覧の件数を揃える）。
    // 列の無い古い DB では外して数え直す。
    supabase
      .from('books')
      .select('leverage_memo, invest_purpose, current_challenge, hypothesis, book_reason, ai_summary, roi_summary, ai_strategy')
      .eq('user_id', userId)
      .then((r) => (r.error
        ? supabase.from('books').select('leverage_memo, invest_purpose, current_challenge, hypothesis, ai_summary, roi_summary, ai_strategy').eq('user_id', userId)
        : r)),
  ]);
  // 埋まっている (非 null + 空文字でない) フィールドだけ数える
  const isFilled = (v) => typeof v === 'string' && v.trim().length > 0;
  const summariesCount = (booksFieldsRes.data || []).reduce((sum, b) => {
    let n = 0;
    if (isFilled(b.leverage_memo)) n += 1;
    if (isFilled(b.invest_purpose)) n += 1;
    if (isFilled(b.current_challenge)) n += 1;
    if (isFilled(b.hypothesis)) n += 1;
    if (isFilled(b.book_reason)) n += 1;
    if (isFilled(b.ai_summary)) n += 1;
    if (isFilled(b.roi_summary)) n += 1;
    if (isFilled(b.ai_strategy)) n += 1;
    return sum + n;
  }, 0);
  if (cardsRes.error || personalRes.error) return { error: true };
  const stats = {
    cards: Math.max(0, (cardsRes.count || 0) - (personalRes.count || 0)),
    personal: personalRes.count || 0,
    summaries: summariesCount,
    summaryBooks: booksFieldsRes.error ? 0 : (booksFieldsRes.data || []).filter(hasSummaryMemo).length,
  };
  return { stats };
}
// ⚡ 起動して手が空いたときに数えて、端末に控える（この端末ではじめて相談を開いたときも「読み込み中」を挟まずに描く）。
export function prefetchConsultStats(userId) {
  if (!userId || !isSupabaseConfigured || readCachedMemoStats(userId)) return;
  countConsultStats(userId).then((r) => { if (r && r.stats) writeCachedMemoStats(userId, r.stats); }).catch(() => {});
}


// AI tab の .ai-page-body (flex 1, overflow hidden) の中にぴったり
// 収める flex column。chat 時は内側 .chat-scroll + .ai-input-area で
// LINE 風レイアウト、それ以外 (learning/history/knowledge) は普通の
// 縦スクロールフォーム / リスト。padding は各 view 内側で管理する。
const wrap = { display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' };
// chat 以外の view 共通: ヘッダ/pill 下にスクロール可能な領域を提供。
const viewScroll = { flex: 1, minHeight: 0, overflowY: 'auto', WebkitOverflowScrolling: 'touch', padding: 'var(--space-2) var(--space-4) var(--space-6)' };
// ── 相談画面の部品（DESIGN.md のトークンのみ） ──
// 左右の余白は 16。右端のアイコン（押せる範囲 44）は負の余白で外へ出し、見た目の右端を 16 に揃える。
// 答えが返らなかったときの題と説明（ErrorMessage で出す・2026-09-29）。
const ANSWER_FAILED_TITLE = '答えを書けませんでした';
const ANSWER_FAILED_DESC = '少し時間をおいて、送り直してください。';
const topRow = { flexShrink: 0, display: 'flex', alignItems: 'center', gap: 'var(--space-1)', minHeight: 52, paddingTop: 'var(--space-1)', paddingBottom: 'var(--space-1)', paddingLeft: 'var(--space-4)', paddingRight: 'var(--space-4)' }; // 押し込まれた画面で paddingTop だけ上書きするので、個別の指定で書く（padding と混ぜない＝React の警告）
const iconBtn = { width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', borderRadius: 999, color: 'var(--text-2)', cursor: 'pointer', padding: 0, fontFamily: 'inherit', flexShrink: 0 };
// 🧯 全体の予算が尽きたときの案内（components/PoolOutCard.jsx）の、戻る日のあとの 1 文
const POOL_NOTE = 'それまでは、あなたのメモから探して答えます。';
const cardStyle = { background: 'var(--surface)', border: '1px solid var(--separator)', borderRadius: 'var(--radius)', padding: 'var(--space-4)' };
const headingStyle = { fontSize: 'var(--text-heading)', fontWeight: 600, color: 'var(--text)', margin: 0, lineHeight: 1.3 };
// 相談例＝チップ（--fill 面・枠なし。入力欄と見分けがつくように。ホームと同じ）。
// 深掘りのチップ（入力欄の上の 1 行・DESIGN §5 操作のチップ＝高さ 44・15/--text・--fill・枠なし）。
// 1 行で横に送る（入力欄のまとまりを低く・2026-10-10 ui-critic。2026-10-09 の折り返しから戻した）。
const followupChip = { flexShrink: 0, minHeight: 44, padding: 'var(--space-2) var(--space-3)', background: 'var(--fill)', border: 'none', borderRadius: 'var(--radius)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 'var(--text-sub)', color: 'var(--text)', lineHeight: 1.5, whiteSpace: 'nowrap' };
const decideChip = { ...followupChip, display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)' };
// チップのまとまり（上に区切り線・上 8）と、1 行で横に送る行（左右 16・間 8・2026-10-10）。
const followupGroup = { flexShrink: 0, paddingTop: 'var(--space-2)', borderTop: '1px solid var(--separator)' };
// 右の空き 16 は行の最後の幅 8 の空き（横に送る箱では右の内側余白が効かない）＋右端のフェード（2026-10-11 点検）。
const followupScroll = { display: 'flex', alignItems: 'center', gap: 'var(--space-2)', padding: '0 0 0 var(--space-4)', overflowX: 'auto', overscrollBehaviorX: 'contain', WebkitOverflowScrolling: 'touch', ...scrollFade };
// 選んだ相談例（初日の下書き・DESIGN §5 の操作のチップの選択中＝--accent-soft の面＋--accent の文字 600）。
const chipPicked = { background: 'var(--accent-soft)', color: 'var(--accent)', fontWeight: 600 };
const chipStyle = { display: 'block', width: '100%', minHeight: 44, padding: 'var(--space-3)', textAlign: 'left', wordBreak: 'keep-all', overflowWrap: 'anywhere', background: 'var(--fill)', border: 'none', borderRadius: 'var(--radius)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 'var(--text-sub)', color: 'var(--text)', lineHeight: 1.5 };
// 答え＝読むカード（全幅）。ユーザーの相談は右寄せの --fill 吹き出し。
const answerCard = { ...cardStyle, wordBreak: 'break-word' };
const readText = { fontFamily: 'var(--font-read)', fontSize: 'var(--text-read)', lineHeight: 1.6, color: 'var(--text)' };
const rowBtn = { display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', minHeight: 44, padding: 'var(--space-2) var(--space-3)', borderRadius: 'var(--radius)', border: '1px solid var(--border)', background: 'transparent', color: 'var(--text)', fontSize: 'var(--text-sub)', fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' };
// 一歩の箱（--fill の面）の中の押せない「行動に追加」（DESIGN §5 押せないボタン）。薄くしない＝opacity 1 で
// 全体の button:disabled{opacity:.4} を打ち消し、文字は --text-2（--fill の上では --text-3 が 4.5:1 に届かない・DESIGN §6）。
const rowBtnOffOnFill = { color: 'var(--text-2)', borderColor: 'var(--separator)', opacity: 1, cursor: 'default' };
// 畳む見出し（DESIGN §5: 高さ 48・17/600/--text・右端にシェブロン 20）。
const summaryStyle = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)', minHeight: 48, fontSize: 'var(--text-body)', fontWeight: 600, color: 'var(--text)', cursor: 'pointer', listStyle: 'none' };
// 書いている間の「根拠を見る」（同じ場所・同じ形で見せ、押せないことは --text-3 で示す）。
// 押したときの縮み（全体の button:active）もさせない。
const evidencePending = { ...summaryStyle, width: '100%', marginTop: 'var(--space-3)', padding: 0, background: 'none', border: 'none', fontFamily: 'inherit', textAlign: 'left', color: 'var(--text-3)', cursor: 'default', opacity: 1, transform: 'none' };
// 明日からできる一歩の箱（書いている途中の形と、でき上がりの形で同じ）。
// 書いている途中の「明日からできる一歩」の本文の高さ（ふつうの一歩の 3 行ぶん）。骨組みと書いている途中の両方で使う。
const STEP_SKELETON_LINES = 3;
const STEP_SKELETON_HEIGHT = `calc(var(--text-read) * 1.6 * ${STEP_SKELETON_LINES})`;
// 内側は上下左右 12（カードの内側 16 の中にもう一段 16 を取ると、一歩の文が 1 行 10 字ほどで折り返して短すぎた・2026-09-30 ui-critic）。
const nextStepBox = { background: 'var(--fill)', borderRadius: 'var(--radius)', padding: 'var(--space-3)' };
// 🎯 あなたに聞きたいこと（2026-09-30）: 問いはふつう 1〜2 行。書いている間は 2 行ぶんを取っておく（行動の箱と同じ考え方）。
const ASK_SKELETON_LINES = 2;
const ASK_SKELETON_HEIGHT = `calc(var(--text-read) * 1.6 * ${ASK_SKELETON_LINES})`;
const ASK_LABEL = 'あなたに聞きたいこと';
// 問いの文字: ふつうは読む文字（--text-read）。文字が最大のとき、箱の幅に 1 行 10 字ほど入る大きさまで縮める
//   （「報告が／遅れるのは、」のように 3 字で折り返していた・2026-10-10 ui-critic）。箱の幅は containerType で測る。
const askQuestionSize = { fontSize: 'min(var(--text-read), 9.6cqi)' };
// 骨組みの色は .skeleton の既定（--separator ↔ --fill）で、--fill の面の上でも見える（2026-12-01 に既定へまとめた）。
// 行動を決めた答えか（「心に残るもの」は行動ではない）。「行動を決める」のチップを出すかの判断に使う。
const isActionAnswer = (p) => !!(p && p.action) && !/心に残る/.test(p.actionLabel || '');
// 根拠の中の小さな見出し（DESIGN §5 groupTitle: 12/600/--text-2）。
const subLabel = { ...groupTitle, margin: '0 0 var(--space-1)' };
// 根拠の本文（参照したメモ・解釈）も答えの一部＝読む文章（明朝 18・行間 1.6・DESIGN §2/§7）。
// 2026-10-21: 根拠は結論より 1 段小さく（15 の明朝・結論の下のメモの欄と同じ級＝「結論 > 根拠」の階層・ui-critic）。
const subText = { fontFamily: 'var(--font-read)', fontSize: 'var(--text-sub)', color: 'var(--text)', lineHeight: 1.6 };
const refBtn = { width: '100%', display: 'flex', alignItems: 'center', gap: 'var(--space-2)', minHeight: 44, padding: 'var(--space-2) 0', background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', fontSize: 'var(--text-sub)', color: 'var(--text)', lineHeight: 1.5 };
// 学びを書くの入力欄は ui.js の input（高さ 48）をそのまま使う。
const inp = uiInput;
// 学びの本文＝読む文章（明朝 18・行間 1.6）。display:block で下の余白のずれ（inline のベースライン分）を消す。
const ta = { ...uiInput, display: 'block', resize: 'none', minHeight: 160, fontFamily: 'var(--font-read)', fontSize: 'var(--text-read)', lineHeight: 1.6 };

// 🌿 答えの下の「前の相談から メモ +N 件」（2026-09-29）。refs の先頭側に目印つきで残す（表を増やさずに履歴にも残す）。
const GROWTH_PREFIX = '🌿 ';
// 🪙 関係するメモが無かったので、サーバーがトークンを返した（streamClaude の orime_token_refund）。答えの下に一行。
const REFUND_PREFIX = '🪙 ';
const REFUND_NOTE = '関係するメモが無かったので、トークンは使っていません';
// 🎯 相談の材料（あなたの歩み）に入れた「最近完了した行動」の件数（2026-09-29）。「根拠を見る」の中に
//   「踏まえたこと: 完了した行動 N 件」と一行。refs に目印つきで残す（履歴から開いても出る）。
const ACTED_PREFIX = '🎯 ';
// refs のうち、AI が挙げた本（📚 📖 💡）ではない、画面用の目印つきの行（使ったメモ・前の相談から・引用の照合）。
const isMetaRef = (r) => {
  const s = String(r || '');
  return s.startsWith(EVIDENCE_PREFIX) || s.startsWith(GROWTH_PREFIX) || s.startsWith(QUOTE_PREFIX) || s.startsWith(REFUND_PREFIX) || s.startsWith(ACTED_PREFIX) || s.startsWith(VOICE_PREFIX) || isThreadRef(s);
};

// 関係するメモが無かった答え（トークンを返した答え・返金の回数の上限を超えたときは決まり文句で見分ける）。
// この答えには「別の角度で答えて」「行動に追加」を出さず、「本を追加」「学びを書く」へ案内する（2026-09-29）。
// 決まり文句は api/_aiAccess.js の NO_INFO_RE と同じ。
const NO_INFO_TEXT_RE = /情報[がは]\s*まだ\s*(?:ありません|ない)|該当するメモ[がは]\s*(?:ありません|ない|見つかりません)/;
function isNoInfoAnswer(m) {
  if (!m || m.role !== 'assistant' || m.streaming || m.error || m.notice) return false;
  const refs = Array.isArray(m.refs) ? m.refs : [];
  if (refs.some((r) => String(r).startsWith(REFUND_PREFIX))) return true;
  if (refs.some((r) => !isMetaRef(r))) return false; // 本を挙げている答えは、ふつうの答え
  return NO_INFO_TEXT_RE.test(String(m.content || '').slice(0, 200));
}

const CATEGORIES = ['会話', '経験', '観察', '気づき', 'その他'];

// 答えの吹き出しの列の左端（相手のアイコン 32 ＋ 間 8）。答えの下の文字ボタン・注記もこの列にそろえる（2026-09-30）。
//   文字が大きいとき（ルートの文字 22px 以上）は列を外す（アイコンは名前の行に・答えの枠は全幅・2026-10-11 リリース前の採点 3 回目）。
const ANSWER_COLUMN_WIDE = `calc(${AVATAR_SIZE}px + var(--space-2))`;
//   値は画面のいちばん外の箱が --answer-col に入れる（描くたびに文字の大きさを見る）。
const ANSWER_COLUMN = `var(--answer-col, ${ANSWER_COLUMN_WIDE})`;
// メモの答えの下の「AI に答えてもらう（プラン）」と「新しい相談をはじめる」の文字と文字の間を 24 に（どちらも押せる範囲 44 の
//   文字ボタンなので、44 − 1 行の高さ ぶんを引く・2026-10-10 ui-critic: 約 68 空いていた）。
const MEMO_PLAN_GAP = 'max(0px, calc(var(--space-6) - 44px + var(--text-sub) * 1.5))';
// 語り口の答えの最後にいつも出す一行（13/--text-3）。名前の行の「（本の語り口で・AI）」と合わせて、閉じられる案内は置かない（2026-09-30 オーナー判断）。
const VOICE_FOOT_TEXT = 'AI が本とあなたのメモから語り口をまねた答えです';

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  // 過去の相談の日時は「M月D日 HH:mm」（ほかの画面の日付と同じ書き方・今年でなければ年を前に・2026-09-30）。
  const year = d.getFullYear() !== new Date().getFullYear() ? `${d.getFullYear()}年` : '';
  return `${year}${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function transformMessage(row) {
  return {
    id: row.id,
    role: row.role,
    content: row.content || '',
    refs: Array.isArray(row.refs) ? row.refs : [],
    createdAt: row.created_at,
  };
}

// ============================================================================
// Personal Learning Inline Form
// ============================================================================
// 旧: position: fixed のボトムシート (z-index 700 / backdrop blur) で表示
// していたが、iOS Safari で上端が見切れる + 下に元画面が透ける問題が
// あった。タブ画面なのでモーダルにする必然性も薄く、インライン展開に
// 変更。
// onDirtyChange: 書きかけ（本文かタグがある）かどうかを親に知らせる（「‹ 相談」・戻るで黙って消さない・2026-09-30）。
// initialDraft / onDraftChange: 書きかけの控え（下のタブを移って戻っても残す＝相談の session に置く・2026-11-26）。
function LearningInline({ onSaved, onDirtyChange, initialTags = null, initialDraft = null, onDraftChange = null }) {
  const { user } = useAuth();
  const toast = useToast();
  const d0 = initialDraft && typeof initialDraft === 'object' ? initialDraft : null;
  const [text, setText] = useState(() => (typeof d0?.text === 'string' ? d0.text : ''));
  const textRef = useRef(null);
  // 開いたらすぐ書けるように、本文の欄にカーソルを置く（描き終えた次のフレームで・画面は動かさない）。
  useEffect(() => {
    const raf = requestAnimationFrame(() => { try { textRef.current?.focus({ preventScroll: true }); } catch { /* ignore */ } });
    return () => cancelAnimationFrame(raf);
  }, []);
  // ＋ 分類・タグ（最初は閉じる＝本文と保存だけを見せる。QuickMemoSheet の「＋ 詳しく」と同じ）。
  const [moreOpen, setMoreOpen] = useState(() => (d0 ? !!d0.moreOpen : !!initialTags?.length));
  const [category, setCategory] = useState(() => (CATEGORIES.includes(d0?.category) ? d0.category : CATEGORIES[0]));
  const [tagInput, setTagInput] = useState(() => (typeof d0?.tagInput === 'string' ? d0.tagInput : ''));
  const [tags, setTags] = useState(() => (Array.isArray(d0?.tags)
    ? d0.tags.filter(Boolean)
    : (Array.isArray(initialTags) ? initialTags.filter(Boolean) : [])));
  const [busy, setBusy] = useState(false);
  const draftCbRef = useRef(onDraftChange);
  useEffect(() => { draftCbRef.current = onDraftChange; });
  useEffect(() => {
    draftCbRef.current?.({ text, category, tags, tagInput, moreOpen });
  }, [text, category, tags, tagInput, moreOpen]);
  const dirty = text.trim().length > 0 || tagInput.trim().length > 0;
  const dirtyCbRef = useRef(onDirtyChange);
  useEffect(() => { dirtyCbRef.current = onDirtyChange; });
  useEffect(() => { dirtyCbRef.current?.(dirty); }, [dirty]);
  useEffect(() => () => { dirtyCbRef.current?.(false); }, []);

  const addTag = () => {
    const t = tagInput.trim();
    if (!t) return;
    if (!tags.includes(t)) setTags([...tags, t]);
    setTagInput('');
  };

  const save = async () => {
    if (!text.trim()) {
      toast.error('学んだ内容を入力してください。');
      return;
    }
    if (!user || !isSupabaseConfigured) {
      toast.error('ログインが必要です。');
      return;
    }
    setBusy(true);
    try {
      // タグの欄に書いたまま「追加」を押さずに保存しても、そのタグを落とさない（黙って消えていた・2026-10-04）。
      const pending = tagInput.trim();
      const allTags = pending && !tags.includes(pending) ? [...tags, pending] : tags;
      const tagsWithCategory = [`@${category}`, ...allTags];
      const { error } = await supabase.from('book_memos').insert([
        {
          user_id: user.id,
          book_id: null,
          source_type: 'personal',
          page_number: null,
          text: text.trim(),
          tags: tagsWithCategory,
          photo_path: null,
        },
      ]);
      if (error) throw error;
      invalidateKnowledgeCache(); // 直後の相談でこの学びを使えるように
      toast.success('学びを記録しました。次の相談から使います。');
      dirtyCbRef.current?.(false);
      onSaved?.();
    } catch (e) {
      toast.error(toMessage(e, '保存できませんでした。'));
    } finally {
      setBusy(false);
    }
  };

  // 上の「‹ 相談」と題名「学びを書く」は親の上部の行が出す（ここでは戻るを重ねない）。
  const label = { fontSize: 'var(--text-caption)', fontWeight: 600, color: 'var(--text-2)', display: 'block', margin: '0 0 var(--space-2)' };
  // 選ぶチップ（DESIGN §5）: 押して選ぶ操作なので、見た目も押せる範囲も高さ 44・15px（負の余白で重ねない）。
  const chip = (on) => ({
    display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: 'var(--space-2) var(--space-3)', borderRadius: 'var(--radius)',
    border: 'none', cursor: 'pointer', fontFamily: 'inherit', lineHeight: 1.3,
    background: on ? 'var(--accent-soft)' : 'var(--fill)', color: on ? 'var(--accent)' : 'var(--text)',
    fontSize: 'var(--text-sub)', fontWeight: on ? 600 : 400,
  });
  const canSave = !busy && text.trim().length > 0;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      <div>
        <label htmlFor="learning-text" style={label}>学んだこと</label>
        <textarea
          id="learning-text"
          ref={textRef}
          data-font-lg=""
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault();
          }}
          placeholder="例：先輩との会話で「相手の関心軸を聞く」が刺さった"
          style={ta}
          maxLength={LIMITS.memoText}
        />
      </div>

      {/* ＋ 分類・タグ — 閉じていても分類は既定（会話）で保存される。 */}
      <div>
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          aria-expanded={moreOpen}
          aria-controls="learning-more"
          style={{ ...uiBtnLink, padding: 0, gap: 'var(--space-1)' }}
        >
          {moreOpen ? <Minus size={16} aria-hidden="true" /> : <Plus size={16} aria-hidden="true" />}
          {/* 「分類」は GLOSSARY で避ける語（分野と紛れる）。学びの種類（会話・経験…）とタグ（2026-10-30 点検） */}
          種類・タグ
          {!moreOpen && (
            <span style={{ fontWeight: 400, color: 'var(--text-2)' }}>
              （{[category, ...tags].join('・')}）
            </span>
          )}
        </button>
        {moreOpen && (
          <div id="learning-more" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', margin: 'var(--space-2) 0 var(--space-3)' }}>
            <div>
              {/* 見出しは「学び」— 選択肢の「気づき」と意味が重ならないように。保存値（@会話 など）は不変。 */}
              <span style={label}>どこで得た学びか</span>
              <div role="radiogroup" aria-label="どこで得た学びか" style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
                {CATEGORIES.map((c) => (
                  <button key={c} type="button" role="radio" aria-checked={category === c} onClick={() => setCategory(c)} style={chip(category === c)}>
                    {c}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="learning-tag" style={label}>タグ<span style={fieldNote}>（任意）</span></label>
              {tags.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', marginBottom: 'var(--space-2)' }}>
                  {tags.map((t, i) => (
                    <span key={`${t}-${i}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', minHeight: 32, padding: '0 0 0 var(--space-3)', borderRadius: 'var(--radius)', background: 'var(--fill)', color: 'var(--text)', fontSize: 'var(--text-meta)' }}>
                      {t}
                      <button type="button" onClick={() => setTags(tags.filter((_, j) => j !== i))} aria-label={`「${t}」を削除`} style={{ width: 44, height: 44, margin: 'calc(-1 * var(--space-2)) 0', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', color: 'var(--text-2)', cursor: 'pointer', padding: 0 }}>
                        <X size={16} aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                <input
                  id="learning-tag"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      addTag();
                    }
                  }}
                  placeholder="タグを追加"
                  style={{ ...inp, flex: 1, minWidth: 0, width: 'auto' }}
                  maxLength={LIMITS.tag}
                />
                {/* 入力欄（48）の隣なので、副ボタンの標準（48・17/600）。 */}
                <button type="button" onClick={addTag} style={{ ...uiBtnGhost, width: 'auto', flexShrink: 0 }}>追加</button>
              </div>
            </div>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={save}
        disabled={!canSave}
        style={canSave ? uiBtnPrimary : uiBtnPrimaryOff}
      >
        {busy ? '保存中…' : '保存'}
      </button>
    </div>
  );
}

// ============================================================================
// Main MyBookBrain component
// ============================================================================
// barSlot: App のサブタブ（相談｜AI 選書）の行の右端の要素。会話の 🕒・… はそこへ出す（上の操作を 3 段に積まない・2026-10-01 ui-critic）。
// 🔁 「いまのメモで、もう一度相談する」を出す古さ（最後のやりとりから 14 日・2026-10-20）。
const REASK_AFTER_DAYS = 14;
function isOldConsult(group, now = Date.now()) {
  const last = group[group.length - 1]?.createdAt || group[0]?.createdAt;
  const t = Date.parse(last || '');
  return Number.isFinite(t) && now - t >= REASK_AFTER_DAYS * 86400000;
}

export default function MyBookBrain({ onOpenBook, books = [], onAddAction, onBooksMutated, onAddActionPickBook, onGoBookshelf, onQuickstart, onAddBook, onOpenActions, askPreset, scopePreset, onPushedViewChange, onSearchMemos, onFindBooks = null, onOpenGoals = null, barSlot = null, onScrolledChange = null, onRemoveAction = null }) {
  const { user } = useAuth();
  // 文字の大きさの設定が大きいとき（ルートの文字 22px 以上・ImportSheet と同じ目安）。入力欄の案内を短くする。
  const [largeText] = useState(() => {
    try { return parseFloat(getComputedStyle(document.documentElement).fontSize) >= 22; } catch { return false; }
  });
  // ⚡ タブを開いた瞬間に知識スキャン（gatherKnowledge）を裏で開始 — 最初の質問時には
  // キャッシュ済みで、RAG 構築の待ち時間（数百ms〜数秒）が消える。
  useEffect(() => { prewarmKnowledge(user?.id); }, [user?.id]);
  const toast = useToast();
  const confirm = useConfirm();
  const cache = useAppDataCache();
  // 🪙 プランと残りのトークン（src/lib/tokens.js・止めるのはサーバー）。上部に 1 行「今月の残り N トークン」。
  //    無料プラン（相談だけ）で使い切ったら、答えの下で静かに案内＋有料プランの画面へ。
  const { plan, freeMode, trialEndsAt, tokensRemaining, tokenAllowance, freeFirstMonth, tokenNextAllowance, purchasedTokens, tokensAvailable, canBuyTokens, openTokenSheet, refreshTokens, openPaywall, hadPlan } = usePaywall();
  // 🪙📊 トークンの使い方のシート（上の行の残りの数から開く・2026-10-11）。残りが枠の 20% 以下で上の行を --warning に。
  const [usageOpen, setUsageOpen] = useState(false);
  const tokensLow = isLowTokens(tokensRemaining, tokenAllowance, purchasedTokens);
  // 上の行の残りの数の「›」は、最後の行の文のすぐ後ろに置く（2 行のとき 1 行目の横に浮かない・2026-10-11 ui-critic）。
  // プランの人にも回数を添える（「800 トークン」だけでは何ができる量か伝わらない・2026-10-21 ui-critic）。
  const tokenAnswersShown = tokensRemaining != null && tokensRemaining + (purchasedTokens || 0) > 0;
  const tokenChevron = <ChevronRight size="1.2em" aria-hidden="true" style={{ verticalAlign: '-0.25em', marginLeft: '0.15em' }} />;
  const [monthLimitHit, setMonthLimitHit] = useState(false); // トークンの上限に達した（サーバーの 429）
  // 🪙➕ トークンを買い足したら、上限の状態を解く（送れるように戻す）。
  useEffect(() => { if (purchasedTokens > 0) setMonthLimitHit(false); }, [purchasedTokens]);
  const freeUsedUp = freeMode && tokensAvailable != null && tokensAvailable <= 0;
  // 🧯 無料の AI の全体の予算が今月は尽きた（サーバーの 402＋free_pool・lib/freeTrial.js）: 本人のトークンは残っているので
  //   「使い切った」の案内は出さず、相談はメモから答える（毎回 AI を呼んで 402 を重ねない・2026-11-26 点検）。
  const [poolOut, setPoolOut] = useState(() => isFreePoolOut());
  useEffect(() => {
    const on = () => setPoolOut(isFreePoolOut());
    window.addEventListener(FREE_POOL_EVENT, on);
    return () => window.removeEventListener(FREE_POOL_EVENT, on);
  }, []);
  const memoOnly = freeUsedUp || (freeMode && poolOut);
  // 使い切った案内を、この月にもう見たか（開いた時点で決める＝見ている間に縮まない）。
  const [outSeenBefore] = useState(readOutSeen);
  // 無料プランは、相談例を押しても送らず入力欄に入れる（2026-11-22 点検: 30 トークンのうち 10 を、試しに押しただけで使っていた）。
  //   プランの人も、残りが少ない（この相談が今月の最後）ときは入れるだけ（2026-10-21）。
  const examplesDraftOnly = freeMode || isLastAnswer({ freeMode, plan, tokensRemaining, purchasedTokens });
  // 上部の 1 行の言葉: 無料のトークンを使い切ったら AI ではなくメモから探す（メモが答える相談）ので「から探します」。
  const answerVerb = memoOnly ? 'から探します' : 'から答えます';
  // （プランの人が使い切ったときは planOut の後ろで上書き）
  // プランの人（有料・無料期間）がトークンを使い切った（サーバーの 429 か、残りが 0）。
  const planOut = canBuyTokens && (monthLimitHit || (tokensAvailable != null && tokensAvailable <= 0));
  useEffect(() => { if (freeUsedUp || planOut) markOutSeen(); }, [freeUsedUp, planOut]);
  const outOfTokens = monthLimitHit || planOut;
  const answerVerbNow = outOfTokens ? 'から探します' : answerVerb;
  // 会話が始まったあとの「相談相手と答え方」の入口のメニュー（入力欄の左の 44 のボタン・2026-10-11）。
  const [scopeMenu, setScopeMenu] = useState(null);
  // 無料期間が終わる日（「◯月◯日から、毎月 800 トークン使えます」）。分からなければ空。
  const trialEndLabel = plan === 'trial' ? monthDayLabelJa(trialEndsAt) : '';
  const trialCancelLine = plan === 'trial' ? trialCancelShortLine(trialEndsAt) : '';
  // 学びを書く画面を開いたまま下のタブを移ったときは、戻ったときもその画面から（書きかけは session の learningDraft・2026-11-26）。
  const [view, setView] = useState(() => (sessionFor(user?.id)?.view === 'learning' ? 'learning' : 'chat')); // 'chat' | 'learning' | 'history' | 'knowledge'
  // 学びを書く画面を離れたら（保存・破棄・ほかの画面へ）書きかけの控えを捨てる。タブを移る（この画面ごと消える）ときは残す。
  useEffect(() => {
    rememberSession(user?.id, view === 'learning' ? { view } : { view, learningDraft: null });
  }, [view, user?.id]);
  // 押し込まれた画面（過去の相談・学びを書く・根拠にできる情報）のあいだは、親がサブタブを隠せるように知らせる
  // （見出しが 3 段に重ならないように）。離れるときは必ず false に戻す。
  const pushedCbRef = useRef(onPushedViewChange);
  useEffect(() => { pushedCbRef.current = onPushedViewChange; });
  const isPushed = view !== 'chat';
  useEffect(() => { pushedCbRef.current?.(isPushed); }, [isPushed]);
  useEffect(() => () => { pushedCbRef.current?.(false); }, []);
  // 学びを書く画面の書きかけ（LearningInline が知らせる）。離れる前に「編集を続ける／破棄する」を確かめる
  // （「‹ 相談」・ブラウザの戻る・左端スワイプのどれでも黙って消さない・2026-09-30・2026-11-23 にアプリ全体の「破棄する」へ）。
  const learningDirtyRef = useRef(false);
  const viewRef = useRef(view);
  useEffect(() => { viewRef.current = view; }, [view]);
  const leaveLearning = useCallback(async () => {
    if (viewRef.current !== 'learning' || !learningDirtyRef.current) return true;
    const ok = await confirm({
      title: '書きかけの学びがあります',
      message: '破棄すると、元に戻せません。',
      confirmLabel: '破棄する',
      cancelLabel: '編集を続ける',
      danger: true,
    });
    if (ok) learningDirtyRef.current = false;
    else {
      // 「編集を続ける」: 本文の欄にカーソルを戻す（ダイアログを閉じたあと・画面は動かさない・2026-09-30）。
      setTimeout(() => {
        try { document.getElementById('learning-text')?.focus({ preventScroll: true }); } catch { /* ignore */ }
      }, 0);
    }
    return !!ok;
  }, [confirm]);
  // App の左端スワイプ・ブラウザの戻るは、戻る前にここで確かめる（lib/consultBack.js）。
  useEffect(() => setConsultBackGuard(leaveLearning), [leaveLearning]);
  const backToChat = useCallback(async () => {
    if (await leaveLearning()) setView('chat');
  }, [leaveLearning]);
  // ブラウザ / Android の「戻る」（App の useHistoryBack）は「‹ 相談」と同じく会話へ戻す。
  useEffect(() => {
    const onBack = () => { backToChat(); };
    window.addEventListener('orime:consult-back', onBack);
    return () => window.removeEventListener('orime:consult-back', onBack);
  }, [backToChat]);
  // 💬 無料のトークンを使い切ったら、メモが答える相談のために自分のメモを先に読んでおく（送ったらすぐ答える）。
  useEffect(() => { if (freeUsedUp && user?.id) loadAllMemoRows(user.id); }, [freeUsedUp, user?.id]);
  // 同じアプリの起動中に戻ってきたら、前の会話と相談相手をそのまま出す（上の session）。
  const resumed = useRef(sessionFor(user?.id)).current;
  // 覚えている会話が無い（この起動ではじめて開いた）ときは、先読みした過去の相談から描く（読み込み中の段を飛ばす）。
  const prefetchedRef = useRef(undefined);
  if (prefetchedRef.current === undefined) prefetchedRef.current = resumed ? null : takePrefetchedHistory(user?.id);
  // 変換は最初の 1 回だけ（描き直すたびに全件を変換し直さない）
  const prefetchedHistRef = useRef(undefined);
  if (prefetchedHistRef.current === undefined) prefetchedHistRef.current = prefetchedRef.current ? prefetchedRef.current.slice().reverse().map(transformMessage) : null;
  const prefetchedHist = prefetchedHistRef.current;
  const [messages, setMessages] = useState(() => (resumed
    ? resumed.messages
      // 保存を待っている相談の吹き出し（sending-q-・2026-11-27）も戻さない（保存できていれば履歴から読み直す・二重に出さない）。
      .filter((m) => !m.streaming && !/^(streaming|bg-wait|sending-q)-/.test(String(m.id)))
      // メモの答えを探している途中で離れたときは「もう一度」を出す（探す処理は画面と一緒に終わっている）
      .map((m) => (m.memoAnswer?.status === 'loading' ? { ...m, memoAnswer: { ...m.memoAnswer, status: 'error' } } : m))
    : (prefetchedHist || [])));
  useEffect(() => { rememberSession(user?.id, { messages }); }, [messages, user?.id]);
  // 過去の相談の「この相談の続きを聞く」（2026-09-29）: 持ってきた前の相談を会話のいちばん上に出し、
  // 次の相談にだけ文脈として渡す（streamMyBookBrain の prior）。{ id, question, answer, at, used }
  const [carry, setCarry] = useState(() => (resumed?.carry || null));
  useEffect(() => { rememberSession(user?.id, { carry }); }, [carry, user?.id]);
  // 🧵 過去の相談の「この続きを相談する」（2026-10-08）: その会話のやりとり（相談と答えの id）を今の会話として並べる。
  //   { ids, title }。「新しい相談をはじめる」・入力欄の上の × で外す。続けて送ると直前の会話を最大 3 往復渡す（threadBlock）。
  const [resumeThread, setResumeThread] = useState(() => (resumed?.resumeThread || null));
  const focusOnResumeRef = useRef(false);
  useEffect(() => { rememberSession(user?.id, { resumeThread }); }, [resumeThread, user?.id]);
  // 書きかけの相談は、タブを移って戻っても残す（AI 選書と同じ・2026-11-20）。
  const [input, setInput] = useState(() => (typeof resumed?.input === 'string' ? resumed.input : ''));
  useEffect(() => { rememberSession(user?.id, { input }); }, [user?.id, input]);
  // 🧾 「…」の「AI への指示文をつくる」（2026-10-21・PromptMakerSheet）
  const [promptMaker, setPromptMaker] = useState(false);
  // 送れなかったときの 1 行（会話の場所のいちばん下に出す・入力欄に重なる赤い帯にしない・2026-10-10）。次に送るときに消す。
  const [sendNotice, setSendNotice] = useState('');
  // 🤝 AI に送る同意を「今はやめる」で閉じた（2026-10-10 第 9 回 総点検）: 黙って何も起きないのではなく、送れない理由と
  //   同意を開き直す文字ボタンを会話の場所のいちばん下に出す。次に送れたら消す。
  const [consentDeclined, setConsentDeclined] = useState(false);
  useEffect(() => {
    if (!sendNotice) return;
    revealInScroller(messagesEndRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sendNotice]);
  // 🎯 相談相手（2026-09-26）: [] = すべての本（＋学びログ）/ [id] = その 1 冊だけ /
  //   [id, id, …] = 選んだ数冊だけ。質問ごとに streamMyBookBrain へ bookIds で渡す。
  const [scopeIds, setScopeIds] = useState(() => (resumed ? resumed.scopeIds : []));
  // 著者の名前から開いたときの印（本が 1 冊でも「〈著者〉さんの本と話す」にする）。範囲を替えると scopeKind が外す。
  const [scopeAuthor, setScopeAuthor] = useState(null);
  // 話し相手を変えるのはここだけ（著者を渡さない変更では著者を外す＝前の著者の見出しが残らない・2026-11-26 点検）。
  const setScope = useCallback((ids, author = null) => { setScopeAuthor(author); setScopeIds(ids); }, []);
  useEffect(() => { rememberSession(user?.id, { scopeIds }); }, [scopeIds, user?.id]);
  // false＝閉じている / true＝誰に相談しますか？ / 'pair'＝「2 冊を選んで、考えをぶつける」の 2 冊を選ぶ（2026-11-26）
  const [scopeSheetOpen, setScopeSheetOpen] = useState(false);
  const [insightFor, setInsightFor] = useState(null); // ✍️ 気づきを書き残すの相談の文（null＝閉じている）
  // ✍️ 気づきを残した答え（同じ答えから同じ気づきを重ねて残さない・残したことが分かる・2026-11-27 点検）。
  const [insightSavedFor, setInsightSavedFor] = useState(null);
  // 📚 答え方（まとめて / 本ごとに）。相談相手が 1 冊のときは「まとめて」で答える（並べる本が無い）。
  const [savedAnswerMode, setAnswerMode] = useState(() => (resumed?.answerMode === 'perbook' || resumed?.answerMode === 'fused' ? resumed.answerMode : loadAnswerMode()));
  // 🌐 選んだ数冊と話すあいだだけの答え方（端末の好みは書き換えない・すべての本に戻したら元の好み・2026-11-26 点検）。
  const [scopeModeOverride, setScopeModeOverride] = useState(null);
  const answerMode = scopeModeOverride || savedAnswerMode;
  useEffect(() => {
    rememberSession(user?.id, { answerMode: savedAnswerMode });
    try { localStorage.setItem(ANSWER_MODE_KEY, savedAnswerMode); } catch { /* ignore */ }
  }, [savedAnswerMode, user?.id]);
  const [modeSheetOpen, setModeSheetOpen] = useState(false);
  // 絞った本のメモの件数（上部の「〜件から答えます」を相談相手に合わせる）。
  // カード式＋「この本のまとめ」（1 冊 1 件）＝ほかの画面の「メモ N 件」と同じ数え方（lib/consultHelpers.js）。
  const [scopeCardCount, setScopeCardCount] = useState(null);
  // 数えている途中（上部の行を、数が出るまで見えない形で取っておく＝文が入れ替わって見えないように）。
  const [scopeCountPending, setScopeCountPending] = useState(() => scopeIds.length > 0 && !!user?.id && isSupabaseConfigured);
  useEffect(() => {
    if (!scopeIds.length || !user?.id || !isSupabaseConfigured) { setScopeCardCount(null); setScopeCountPending(false); return undefined; }
    let alive = true;
    setScopeCountPending(true);
    (async () => {
      let count = null;
      try {
        ({ count } = await supabase.from('book_memos').select('id', { count: 'exact', head: true })
          .eq('user_id', user.id).in('book_id', scopeIds));
      } catch { /* 数えられなければ「選んだ本のメモから答えます」 */ }
      if (alive) { setScopeCardCount(typeof count === 'number' ? count : null); setScopeCountPending(false); }
    })();
    return () => { alive = false; };
  }, [scopeIds, user?.id]);
  const scopeMemoCount = scopeCardCount == null ? null : scopeCardCount + countSummaryMemos(books, scopeIds);
  // 本詳細の「この本に相談する」から来たら、相談相手をその本に絞って質問画面へ。
  useEffect(() => {
    if (!scopePreset?.bookIds || !consumePreset('scope', scopePreset.nonce)) return;
    setScope(scopePreset.bookIds, scopePreset.author || null);
    setView('chat');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopePreset?.nonce]);
  const [busy, setBusy] = useState(false);
  // 🔔 はじめて「行動に追加」した答えの id（その下に、思い出しの通知の案内を 1 回だけ出す）
  const [optinAfterId, setOptinAfterId] = useState(null);
  // 「行動に追加」した答えの id（会話が一区切りついたことを見せる・2026-10-08）。
  const [addedActionIds, setAddedActionIds] = useState([]);
  // 🧪 はじめての相談の答えのあとの 7 日間無料（lib/firstAnswerTrial.js・2026-10-08・実験）。
  //   組はユーザー ID から決まる（'show' ＝ 見せる・'hold' ＝ 見せない＝比べる側）。お試しモードは &trialab=on|off のときだけ
  //   （付けなければ実験に入れない＝ほかの撮影を変えない）。
  const trialAbGroup = useMemo(() => {
    if (isDemo) {
      const v = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('trialab');
      return v === 'on' ? 'show' : v === 'off' ? 'hold' : null;
    }
    return firstAnswerTrialGroup(user?.id);
  }, [user?.id]);
  // カードを出す答えの id（その答えの下に 1 回だけ）と、この画面で一度出したか（出した画面では ③ を出さない）。
  const [firstTrialId, setFirstTrialId] = useState(null);
  const [firstTrialSeen, setFirstTrialSeen] = useState(false);
  // 答えが出きったときに読む、そのときの値（askOnce は送ったときの描画の値を持つので ref で最新を読む）。
  const firstTrialRef = useRef({});
  // 🎯 相談の答えから行動を追加した直後（2026-10-08・マーケ戦略 §6-5）:
  //   ①その答えの下に、思い出しの通知の案内を 1 回だけ（NotifyOptInCard）
  //   ②はじめての 1 回だけ、App Store のレビューを頼む（lib/reviewRequest.js・iOS は Apple の仕組みだけ・一度だけ）。
  //     「自分の相談から、やることが決まった」＝価値を感じた直後（前は思い出しカードの「覚えた」の直後）。
  //     追加の印（「行動に追加しました」）が見えてから頼む。
  const onConsultActionAdded = (answerId) => {
    setOptinAfterId((cur) => cur || answerId);
    //   通知の案内（と許可の確認）と同じ時には頼まない（2026-10-10）: この答えの下に案内が出る／この 1 分に案内を出した・
    //   許可を聞いたときは見送り、次に行動を追加したときに頼む（頼んだ印は、頼んだときだけ付ける）。
    if (shouldAskForReview() && !notifyPromptedWithin()) {
      (async () => {
        let optinNow = false;
        try { optinNow = !isNotifyOptInDone() && await canOfferNotify(); } catch { optinNow = false; }
        if (optinNow) return;
        setTimeout(() => {
          if (notifyPromptedWithin() || !shouldAskForReview()) return;
          markReviewAsked();
          askForReview(toast);
        }, 1500);
      })();
    }
  };
  // 🧠→🎯 回答の行動を、紐づく本の行動リストへ追加。
  const handleAnswerToAction = useCallback(async (bookId, text) => {
    if (!onAddAction || !bookId || !text) return false;
    // 相談の「明日からできる…」なので期限は明日を既定にする（期限なしだと一覧の最後に沈む）。
    // 「〜してみてください」の呼びかけは、行動リストの言い切りの形に直す。
    const tomorrow = tomorrowLocal();
    //   「残してください」→「残す」・「確認してください」→「確認する」（lib/consultHelpers.js の answerStepToAction）。
    //   長い一歩の頭の「「上司への報告」の場面で、」は外す（行動の一覧で 2〜3 行に伸びて、肝心の一歩が埋もれる・2026-09-29）。
    const plain = stripScenePrefix(answerStepToAction(text));
    // 追加できたことは答えの中の「行動に追加しました」で伝える（同じ文をトーストで重ねない）。
    return onAddAction(bookId, { text: plain, sourceMemoId: null, sourcePage: null, deadline: tomorrow, source: 'consult' });
  }, [onAddAction]);
  // 段階的ステータス表示: 'search' = 過去のメモを取得中, 'generate' = Claude が回答生成中,
  // null = 未送信 or ストリーミング中で本文が出始めた。
  const [stage, setStage] = useState(null);
  // 「✅ 解決した」をタップした時刻 (ISO 文字列)。chat view ではこの時刻
  // 以降のメッセージのみ表示する。history view は全件表示。localStorage に
  // 永続化して mount/unmount を跨いでも保持。
  const [clearedAt, setClearedAt] = useState(() => {
    if (resumed && resumed.clearedAt !== undefined) return resumed.clearedAt;
    // ⚡ 先読みした過去の相談から描くときは、境界（読み込んだ履歴の最新）を最初の描画から付ける（下の useLayoutEffect と
    //   同じ決め方）。付けないと、境界を決めるまでの最初の 1 回に過去の相談を全部描いていた（600 件で約 0.4 秒・2026-12-16）。
    if (prefetchedHist) return prefetchedHist.length ? prefetchedHist[prefetchedHist.length - 1].createdAt : '1970-01-01T00:00:00.000Z';
    try {
      if (typeof localStorage === 'undefined') return null;
      return localStorage.getItem('brain-cleared-at') || null;
    } catch { return null; }
  });
  // 「解決しましたか？」プロンプトを今のターンで dismiss したか
  // (= 「💬 続けて質問する」を押したか)。dismiss されたら次の AI 回答までは
  // プロンプトを再表示しない。
  const [promptDismissed, setPromptDismissed] = useState(false);
  // 戻ってきたときは覚えていた会話をすぐ出す（読み直しは裏で行い、出ている会話は消さない）。
  const [historyLoaded, setHistoryLoaded] = useState(() => !!resumed || !!prefetchedHist);
  // この起動ではじめて開いた（新しい会話から始まる＝過去の相談は境界より前で、会話には出ない）。
  const freshStart = !resumed;
  const [historyError, setHistoryError] = useState(false);
  // learningOpen state は廃止 — view === 'learning' で表現する。
  // cards＝カード式 / personal＝学び / summaryBooks＝「この本のまとめ」の入っている本（1 冊 1 件）/
  // summaries＝根拠にできる情報の合計（読書準備なども含む・件数の表示には使わない）
  // 戻ってきたときは前に数えた件数をすぐ出す（上部の「あなたのメモ N 件から答えます」が数え直すまで空かないように）。
  // ⚡ アプリを開き直したあとも、前に数えた件数を端末の控えから先に出す（2026-11-20 オーナー「相談への立ち上げが遅い」）。
  //   数え直した数で静かに直す。ログアウト・データの初期化で消す（useAuth・lib/deviceData.js）。
  const [memoStats, setMemoStats] = useState(() => resumed?.memoStats || readCachedMemoStats(user?.id) || { cards: 0, summaries: 0, personal: 0, summaryBooks: 0 });
  const [memoStatsLoaded, setMemoStatsLoaded] = useState(() => !!(resumed?.memoStats || readCachedMemoStats(user?.id)));
  const memoStatsLoadedRef = useRef(memoStatsLoaded);
  memoStatsLoadedRef.current = memoStatsLoaded;
  // メモの件数を数えられなかった（通信断など）。0 件と取り違えて「まだメモがありません」を出さない。
  const [memoStatsFailed, setMemoStatsFailed] = useState(false);
  // 自分のメモの件数（はじめての相談の計測 first_consult_sent に添える・数えている途中は -1）。
  const ownMemoTotalRef = useRef(-1);
  // 🌱 初日の「相談してみる」で入力欄に入れた相談（2026-10-02・askPreset.from === 'firstDay'）。送るまでは、見出しと
  //   「たとえば」を出したまま、入れた相談を選んだ状態で見せる（ふだんの下書きは入力欄だけを主役にする）。
  const [firstDayDraft, setFirstDayDraft] = useState(null);
  // 📗 読了の「答えは見つかった？」から入れた下書き（2026-10-11・askPreset.from === 'beforeAfter'）。下書きが入力欄にあるあいだ、
  //   会話のいちばん上に見出し「読む前の問いに、答えは見つかった？」と「送るまでトークンは使いません」（初日の相談と同じ組み立て）。
  const [beforeAfterDraft, setBeforeAfterDraft] = useState(null);
  const [statsTick, setStatsTick] = useState(0);
  const messagesEndRef = useRef(null);
  // ストリーミング中の AbortController。送信ごとに作り直し、「中止」ボタンで
  // abort() する。abort 後は streamMyBookBrain が途中までの内容で正常終了する
  // ので、その時点の本文をそのまま確定 (DB 保存) する。
  const abortRef = useRef(null);
  // 「中止」を押した瞬間に true。trailing なエラートーストを抑止し、
  // ボタン表示 (中止中…) の即時フィードバックに使う。
  const [aborting, setAborting] = useState(false);
  // chat-scroll を直接掴んで scrollHeight ベースのオートスクロールを使う
  // (messagesEndRef.scrollIntoView だと document も巻き込んで動くため)。
  const chatScrollRef = useRef(null);
  // 答えを書いている間に、自分で会話を動かしたか（指・ホイール・つまんで動かす）。
  // 動かしたら、書き終わったときの自動の送りをしない（読んでいる場所を奪わない）。次に送るときに戻す。
  const userScrolledRef = useRef(false);
  const sentAtRef = useRef(0);
  // 📏 送ったら、相談の吹き出しを会話欄の上端へ 1 回のなめらかな送りで揃えるための「下の余白」（2026-09-29）。
  //   答えが短いうちは欄の下に届かず、上端まで送れない（途中で止まって、答えが伸びるたびに追いかけて 2 段で動いていた）。
  //   会話のいちばん下に余白を置き、「相談の吹き出しから下」が欄の高さ（−上の余白 16）に満たない分だけ埋める。
  //   答えが伸びた分だけ余白が縮むので全体の高さは変わらない（書き終わっても縮んで跳ねない）。次に送るまで残す。
  //   新しい会話（「新しい相談をはじめる」）で外す。
  const reserveRef = useRef(!!resumed?.reserve);
  // 行動を決める回を書き終えたら、一歩の箱（行動に追加まで）を見せる（ask が立て、書き終えた描画のあとで送る）。
  const revealStepRef = useRef(false);
  const spacerRef = useRef(null);
  // 📏 チップの行（返事の候補）を押して送ったとき、答えを書いている間も行の高さを空けておく（2026-11-27）。
  //   前は送ると行が消えて入力欄が下がり、書き終えるとまた行が出て上がっていた（入力欄が上下に動く）。
  const chipRowRef = useRef(null);
  const [chipHoldH, setChipHoldH] = useState(0);
  const messagesColRef = useRef(null);
  const sizeSpacer = useCallback(() => {
    const el = chatScrollRef.current;
    const sp = spacerRef.current;
    if (!el || !sp) return;
    // 空けていないときは読まずに外すだけ（開いた瞬間に高さを読むと、画面全体の組み立てを強いていた・2026-12-16）。
    if (!reserveRef.current) {
      if (sp.style.height && sp.style.height !== '0px') sp.style.height = '0px';
      return;
    }
    const cur = sp.offsetHeight;
    const target = alignTarget(el);
    let need = 0;
    if (target) {
      const gap = parseFloat(getComputedStyle(el).getPropertyValue('--space-4')) || 16;
      const targetTop = target.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
      need = Math.max(0, Math.ceil(targetTop - gap + el.clientHeight - (el.scrollHeight - cur)));
    }
    if (need !== cur) sp.style.height = need > 0 ? `${need}px` : '0px';
  }, []);
  // 答えを待つ時間が長いとき（8 秒たっても 1 文字も来ない）に、静かな 1 行を出す（2026-09-29・15 秒 → 8 秒）。
  const [slowWait, setSlowWait] = useState(false);
  const gotTextRef = useRef(false);
  // 入力欄は書いた量に合わせて伸びる（空は 1 行 44・5 行を超えたら中を送る＝上限は CSS の max-height・2026-10-08）。
  const inputRef = useRef(null);
  // ⌨️ 入力欄にカーソルがある間（2026-10-08）: 深掘りのチップの行と相談相手・答え方の行を隠し、答えと自分の文に場所を譲る。
  //   以前は「文字が入っている間」だけ隠していたので、カーソルを置いただけの間はチップが出たままだった（オーナーの iPhone）。
  const [inputFocused, setInputFocused] = useState(false);
  // 指で使う端末（キーボードが画面に出る）だけ、カーソルがある間に上の行を隠す。マウスの端末は文字がある間だけ（今までどおり）。
  const touchUi = useMemo(() => isTouchUi(), []);
  // iOS のアプリでは、キーボードが本当に開いているか（lib/native.js の知らせ）。知らせが来るまでは null＝カーソルだけで決める。
  //   カーソルを置いてもキーボードが出ない（画面を開いたときに置いたカーソル）間に、チップを隠したままにしない。
  const [nativeKb, setNativeKb] = useState(null);
  useEffect(() => {
    const on = (e) => setNativeKb(!!e?.detail?.open);
    window.addEventListener(NATIVE_KEYBOARD_EVENT, on);
    return () => window.removeEventListener(NATIVE_KEYBOARD_EVENT, on);
  }, []);
  const blurTimerRef = useRef(0);
  // 入力欄の高さは composerPlaceholder を決めたあと（return の直前）で合わせる。

  const historyLatestRef = useRef(prefetchedHist && prefetchedHist.length ? prefetchedHist[prefetchedHist.length - 1].createdAt : null);
  const fetchHistory = useCallback(async () => {
    if (!user || !isSupabaseConfigured) {
      setHistoryLoaded(true);
      return;
    }
    // 新しい順に最大 3,000 行（相談と答えで約 1,500 件・何年使っても過去の相談が黙って欠けないように・2026-11-17。
    //   前は 300 行＝約 150 件で、古い相談が消えて件数も半分に見えていた）。1 回 1,000 行ずつ読む。
    let data = null;
    let error = null;
    try {
      ({ data, error } = await fetchHistoryRows(user.id));
    } catch (e) {
      error = e;
    }
    // 読み込めなかったことを「まだ相談していません」と見分けて出す（過去の相談の画面）。
    setHistoryError(!!error);
    // 読み込み中に送られた質問・回答（まだ履歴に無い行）は消さずに後ろへ残す。
    // 以前は履歴で丸ごと上書きしていたため、開いた直後に送ると質問も答えも消えていた。
    const hist = error ? [] : (data || []).reverse().map(transformMessage);
    if (error) console.warn('chat history fetch error:', error);
    historyLatestRef.current = hist.length > 0 ? hist[hist.length - 1].createdAt : null;
    setMessages((prev) => {
      const ids = new Set(hist.map((m) => m.id));
      // 画面の上だけで持っている「相談相手：〇〇」の札は、読み直しても消さない。
      const labels = new Map(prev.filter((m) => m.scopeLabel).map((m) => [m.id, m.scopeLabel]));
      // 答えを送ったときの相談相手（アイコン用・画面の上だけで持つ）も消さない。
      const scopes = new Map(prev.filter((m) => Array.isArray(m.scopeIds)).map((m) => [m.id, m.scopeIds]));
      const merged = (labels.size || scopes.size)
        ? hist.map((m) => ({ ...m, ...(labels.has(m.id) ? { scopeLabel: labels.get(m.id) } : null), ...(scopes.has(m.id) ? { scopeIds: scopes.get(m.id) } : null) }))
        : hist;
      const rest = prev.filter((m) => !ids.has(m.id));
      const all = [...merged, ...rest];
      // メモが答える相談（画面の上だけのやりとり）があるときは、時刻の順に並べ直す（読み直した履歴の後ろに回さない）。
      return rest.some(isLocalMsg) ? all.sort((x, y) => cmpStr(x.createdAt, y.createdAt)) : all;
    });
    setHistoryLoaded(true);
  }, [user]);

  // Load history once on user change.
  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  // 別のタブへ移っても（この画面が消えても）答えは止めない。原価はもう払っているので
  // 最後まで作って履歴に残し、戻ったときに会話へ出す（上の backgroundAsk）。
  useEffect(() => () => {
    if (backgroundAsk && !backgroundAsk.done) {
      backgroundAsk.leftWhileRunning = true;
      backgroundAsk.onText = null; // 消えた画面へは送らない（次に開いた画面がつなぎ直す）
    }
  }, []);

  // アプリを開いて最初に相談を開いたときは「新しい会話」から始める（過去のやりとりは
  // 過去の相談にすべて残る）。同じ起動中にほかのタブから戻ってきたときは、前の会話の
  // まま（上の session の境界を使う・2026-09-27）。
  // クロックずれ対策で、クライアント時刻ではなく「読み込んだ最新メッセージの
  // 作成時刻(サーバ時刻)」を境界にする → 以降に送る質問(サーバ now() で必ず
  // 後)は確実に chat に表示される。
  // 境界は描く前（useLayoutEffect）に決める。useEffect だと、履歴が届いた最初の 1〜3 コマだけ
  // 前の会話（端末に残っていた古い境界より後のやりとり）が見えてから消えていた（2026-09-29）。
  const freshOnMountRef = useRef(false);
  useLayoutEffect(() => {
    if (freshOnMountRef.current || !historyLoaded) return;
    freshOnMountRef.current = true;
    // 境界は「読み込んだ履歴の最新（サーバ時刻）」。読み込み中に送った質問は境界より
    // 後なので表示される。履歴が空なら隠すものは無い（端末の時計は使わない＝時計が
    // 進んでいる端末で初回の相談が隠れる不具合の防止）。
    // 同じアプリの起動中に戻ってきたときは、前の境界をそのまま使う（会話を空にしない）。
    let cut = resumed && resumed.clearedAt !== undefined
      ? resumed.clearedAt
      : (historyLatestRef.current || '1970-01-01T00:00:00.000Z');
    // 答えを待っている途中で画面を離れていたら、その質問から会話に出す。
    const bg = backgroundAsk && backgroundAsk.leftWhileRunning
      && (!backgroundAsk.done || Date.now() - (backgroundAsk.finishedAt || 0) < 10 * 60 * 1000)
      ? backgroundAsk : null;
    if (bg?.questionAt) {
      const before = new Date(Date.parse(bg.questionAt) - 1).toISOString();
      if (before < cut) cut = before;
      if (!bg.done) {
        // まだ作っている途中なら、終わるまで「作っています」を出し、終わったら履歴を読み直す。
        const waitId = `bg-wait-${Date.now()}`;
        setBusy(true);
        if (bg.controller) abortRef.current = bg.controller;
        // 書けたところまでを出し、続きもここで受け取る（前は「答えを準備しています…」に戻っていた・2026-11-26）。
        setMessages((arr) => [...arr, { id: waitId, role: 'assistant', content: bg.text || '', refs: [], createdAt: new Date().toISOString(), streaming: true, ...(bg.row || null) }]);
        bg.onText = (t) => setMessages((arr) => arr.map((m) => (m.id === waitId ? { ...m, content: t } : m)));
        bg.promise.then(async () => {
          bg.onText = null;
          if (abortRef.current === bg.controller) abortRef.current = null;
          setAborting(false);
          if (bg.notice?.text && !bg.failed && !bg.aborted) {
            if (bg.notice.monthlyLimit) setMonthLimitHit(true);
            setMessages((arr) => arr.map((m) => (m.id === waitId ? { id: `notice-${Date.now()}`, role: 'assistant', content: bg.notice.text, refs: [], createdAt: new Date().toISOString(), notice: true } : m)));
          } else if (bg.failed || bg.aborted) {
            // 失敗・中止は「もう一度」つきの吹き出しで（答えの無い質問だけを残さない）。
            setMessages((arr) => arr.map((m) => (m.id === waitId ? {
              id: `err-${Date.now()}`,
              role: 'assistant',
              content: bg.aborted ? STOPPED_EMPTY : `${ANSWER_FAILED_TITLE}。${bg.failed?.notCharged ? 'トークンは使っていません。' : ''}${ANSWER_FAILED_DESC}`,
              refs: [],
              createdAt: new Date().toISOString(),
              error: !bg.aborted,
            } : m)));
          } else {
            setMessages((arr) => arr.filter((m) => m.id !== waitId));
            await fetchHistory();
          }
          setBusy(false);
        });
      }
      // 離れている間に失敗・中止まで済んでいたら、質問の下に「もう一度」つきの吹き出しを出す
      //   （送った直後に離れて早く失敗すると、質問だけが残っていた・2026-11-25 点検）。
      if (bg.done && bg.notice?.text && !bg.failed && !bg.aborted) {
        if (bg.notice.monthlyLimit) setMonthLimitHit(true);
        setMessages((arr) => [...arr, { id: `notice-${Date.now()}`, role: 'assistant', content: bg.notice.text, refs: [], createdAt: new Date().toISOString(), notice: true }]);
      }
      if (bg.done && (bg.failed || bg.aborted)) {
        setMessages((arr) => [...arr, {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: bg.aborted ? STOPPED_EMPTY : `${ANSWER_FAILED_TITLE}。${bg.failed?.notCharged ? 'トークンは使っていません。' : ''}${ANSWER_FAILED_DESC}`,
          refs: [],
          createdAt: new Date().toISOString(),
          error: !bg.aborted,
        }]);
      }
      // 一度出したら忘れる（次に開いたときは、いつもどおり新しい会話から）。
      if (bg.done) backgroundAsk = null;
      else bg.leftWhileRunning = false;
    }
    setClearedAt(cut);
    rememberSession(user?.id, { clearedAt: cut });
    try { localStorage.setItem('brain-cleared-at', cut); } catch { /* ignore */ }
  }, [historyLoaded, messages]); // eslint-disable-line react-hooks/exhaustive-deps

  // 📚 メモのある本（相談例に「メモの無い本」を出さないため。新しいメモから最大 1000 件で十分）。
  //   ⚡ 全メモの控えがあれば、そこから先に決めて描く（読み直しは裏で・2026-12-16）。
  const [memoBookIds, setMemoBookIds] = useState(() => {
    const rows = user?.id ? peekAllMemoRows(user.id) : null;
    return rows ? new Set(rows.filter((r) => r.book_id).map((r) => r.book_id)) : null;
  }); // Set<bookId> | null（読み込み前）
  // ⚡ 最初の画面（本と話す・読んできた本から）が使う全メモを、メモのある本と同時に読み始める
  //   （メモのある本が届いてから読むと 2 往復待っていた・2026-12-16）。
  useEffect(() => { if (user?.id && isSupabaseConfigured) loadAllMemoRows(user.id).catch(() => {}); }, [user?.id]);
  useEffect(() => {
    if (!user || !isSupabaseConfigured) return undefined;
    let alive = true;
    (async () => {
      try {
        // メモのある本（何年分でも・1 回 1,000 行ずつ・2026-11-17）。
        const { data, error } = await fetchAllRows(() => supabase
          .from('book_memos')
          .select('book_id')
          .eq('user_id', user.id)
          .not('book_id', 'is', null)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false }), { maxPages: 10 });
        if (alive && !error) setMemoBookIds(new Set((data || []).map((r) => r.book_id)));
      } catch { /* 取れなければ従来どおり（本の状態で選ぶ） */ }
    })();
    return () => { alive = false; };
  }, [user?.id, view, statsTick]); // eslint-disable-line react-hooks/exhaustive-deps

  // Knowledge counts for the header (cards / summaries / personal)。
  // summaries は books の 7 フィールド (leverage_memo + invest_purpose +
  // current_challenge + hypothesis + ai_summary + roi_summary + ai_strategy)
  // を「いずれかが入っている本の数」ではなく「埋まっているフィールドの合計
  // 件数」で数える。AI が参照する knowledge の厚みを正しく示すため。
  // ⚡ 過去の相談が届いて messages の数が変わっただけでは数え直さない（相談タブを開くたびに件数の問い合わせが
  //   2 往復になっていた・2026-12-16）。数え直すのは、届いたあとに会話が増えたとき（気づきを残した・行動に追加など）。
  const msgBaseRef = useRef(null);
  if (historyLoaded && msgBaseRef.current == null) msgBaseRef.current = messages.length;
  const statsMsgDelta = msgBaseRef.current == null ? 0 : Math.max(0, messages.length - msgBaseRef.current);
  useEffect(() => {
    if (!user || !isSupabaseConfigured) return undefined;
    let cancelled = false;
    (async () => {
     try {
      // メモの件数（カード式＋学び）は book_memos の全件を 1 回で数え、「この本のまとめ」の入っている本を
      // 1 冊 1 件として足す（ホーム・初日クイックスタート・記録と同じ数え方＝「メモ N 件」を画面をまたいで
      // 同じ数にする・2026-09-29）。
      // （source_type が空の古いメモも数える。neq('source_type', 'personal') だと空の行が落ちていた）
      const res = await countConsultStats(user.id);
      // 読み直しが重なって古い方になっても、まだ 1 度も数え終わっていなければ使う（前は相談の履歴が届いたところで
      //   数え直しになり、件数と相談例が 2 往復ぶん遅れて出ていた・2026-11-20）。
      if (cancelled && memoStatsLoadedRef.current) return;
      if (res.error) {
        // 控えで描けているなら、読み直しの失敗で「数えられませんでした」にしない。
        if (!readCachedMemoStats(user.id)) setMemoStatsFailed(true);
        return;
      }
      setMemoStatsFailed(false);
      const nextStats = res.stats;
      setMemoStats(nextStats);
      rememberSession(user?.id, { memoStats: nextStats });
      writeCachedMemoStats(user.id, nextStats);
     } catch (e) {
      console.warn('memo stats fetch error:', e?.message || e);
      if (!cancelled) setMemoStatsFailed(true);
     } finally {
      // 数え終わるまで空の画面（相談例 / 初日の入口）を出さない（出してから入れ替わるちらつきの防止）。
      if (!cancelled || !memoStatsLoadedRef.current) setMemoStatsLoaded(true);
     }
    })();
    return () => {
      cancelled = true;
    };
  // view が learning から戻った時に統計を再フェッチしたい → view を deps に
  }, [user, view, statsMsgDelta, statsTick]);

  // Strict auto-scroll: only when a true append happens *from a non-zero
  // baseline*. The `prev > 0` guard is the second line of defence — even
  // if React schedules an unexpected effect run during initial hydration,
  // we will not scroll the page. Combined with historyHydratedRef this
  // makes the chat window feel inert on tab open and never yank the
  // viewport down to the latest message.
  // 送ったら、自分の相談の吹き出しを会話欄の上端へ（questionAlignTop）。答えはその下に書かれていくので、
  // 書いている間も見えたまま・書き終わっても動かさずに済む（2026-09-29。以前は送ると最下部へ送り、
  // 書き終わってから上へ戻していた＝2 回動いていた）。
  // 書いている間に自分で会話を動かしたら（userScrolledRef）、自動では送らない。
  useEffect(() => {
    if (!busy || view !== 'chat') return undefined;
    const el = chatScrollRef.current;
    if (!el) return undefined;
    const mark = () => { userScrolledRef.current = true; };
    let startY = null;
    const onPointerDown = (e) => { if (e.pointerType === 'mouse') startY = e.clientY; };
    const onPointerMove = (e) => { if (startY != null && Math.abs(e.clientY - startY) > 4) mark(); };
    const onPointerUp = () => { startY = null; };
    el.addEventListener('touchstart', mark, { passive: true });
    el.addEventListener('wheel', mark, { passive: true });
    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      el.removeEventListener('touchstart', mark);
      el.removeEventListener('wheel', mark);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [busy, view]);
  // 答えが出来上がったとき: 相談の吹き出しが上端にあれば何もしない（ふつうはもう揃っている）。
  // 相談が短くて上端まで届かなかったときだけ、揃える。自分で動かしていたら何もしない。
  const prevBusyRef = useRef(false);
  useEffect(() => {
    const wasBusy = prevBusyRef.current;
    prevBusyRef.current = busy;
    if (!wasBusy || busy || view !== 'chat') return;
    setTimeout(() => {
      // 行動を決める回は、相談の吹き出しを揃え直す代わりに、一歩の箱（行動に追加まで）を見せる
      // （揃え直しのなめらかな送りが、見せる送りを打ち消していた・2026-09-30 ui-critic）。
      const reveal = revealStepRef.current;
      revealStepRef.current = false;
      if (userScrolledRef.current) return;
      const el = chatScrollRef.current;
      if (!el) return;
      if (reveal) { revealLastNextStep(el); return; }
      const top = questionAlignTop(el);
      if (top == null || Math.abs(top - el.scrollTop) < 2) return;
      el.scrollTo({ top, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }, 60);
  }, [busy, view]);
  // 書いている間: 答えが伸びて相談の吹き出しがまだ上端に届いていなければ、届くところまでついていく
  // （答えの書かれている行が欄の下に隠れないように）。上端に届いたらそこで止まる。
  useEffect(() => {
    if (!busy || view !== 'chat' || userScrolledRef.current) return;
    // 下の余白（reserveRef）で上端まで送れるときは、送った直後の 1 回で揃っている（追いかけない＝2 段で動かさない）。
    if (reserveRef.current) return;
    if (Date.now() - sentAtRef.current < 500) return; // 送った直後のなめらかな送りを邪魔しない
    const el = chatScrollRef.current;
    if (!el) return;
    const top = questionAlignTop(el);
    if (top != null && top > el.scrollTop + 1) el.scrollTop = top;
  }, [messages, busy, view]);
  // 書き終えたら、空けておいたチップの行の高さを外す（チップが出ればそのまま入れ替わる・出なければ少し待ってから）。
  useEffect(() => {
    if (busy || chipHoldH === 0) return undefined;
    const t = setTimeout(() => setChipHoldH(0), 700);
    return () => clearTimeout(t);
  }, [busy, chipHoldH]);
  // 8 秒たっても 1 文字も来なければ、静かな 1 行（止めるボタンは入力欄の右にそのまま）。
  useEffect(() => {
    if (!busy) { setSlowWait(false); return undefined; }
    const t = setTimeout(() => { if (!gotTextRef.current) setSlowWait(true); }, 8000);
    return () => clearTimeout(t);
  }, [busy]);
  // 余白は描く前に測り直す（送った直後の送りより先に、上端まで送れる高さにしておく）。
  useLayoutEffect(() => {
    if (view === 'chat') sizeSpacer();
  }, [messages, busy, view, sizeSpacer]);
  // 答えの中を開いた（根拠を見る）・欄の高さが変わった（キーボード）ときも測り直す。
  useEffect(() => {
    if (view !== 'chat' || typeof ResizeObserver === 'undefined') return undefined;
    const el = chatScrollRef.current;
    const col = messagesColRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => sizeSpacer());
    ro.observe(el);
    if (col) ro.observe(col);
    return () => ro.disconnect();
  }, [view, sizeSpacer]);
  // 📌 会話の欄の上の行が出たり消えたりしても、読んでいる文を動かさない（hooks/useKeepScrollAnchored.js・2026-11-27）。
  //   キーボードを開いたときの「問いの箱を見せる」合わせ（keepAnswerEnd）はこのあとに走る（観察の順）。
  useKeepScrollAnchored(chatScrollRef, view === 'chat', [view]);
  // 📌 欄の下の端が上がったとき（キーボードを閉じて返事の候補の行が出た・下のタブが戻った）、それまで見えていた
  //   いちばん新しい問いの箱・一歩の箱（「行動に追加」まで）を下に隠さない（2026-11-27 点検）。隠れた分だけ送る（箱の上端は出さない）。
  //   本人が動かしている途中・書いている間（keepAnswerEnd が受け持つ）は触らない。
  useEffect(() => {
    if (view !== 'chat' || typeof ResizeObserver === 'undefined') return undefined;
    const el = chatScrollRef.current;
    if (!el) return undefined;
    let lastBottom = el.getBoundingClientRect().bottom;
    const ro = new ResizeObserver(() => {
      const c = el.getBoundingClientRect();
      const prevBottom = lastBottom;
      lastBottom = c.bottom;
      if (c.bottom >= prevBottom - 1 || userScrollingNow() || document.activeElement === inputRef.current) return;
      const boxes = el.querySelectorAll('[data-next-step], [data-ask-box]');
      const box = boxes[boxes.length - 1];
      if (!box) return;
      const r = box.getBoundingClientRect();
      const gap = parseFloat(getComputedStyle(el).getPropertyValue('--space-4')) || 16;
      if (r.bottom > prevBottom + 1 || r.bottom + gap <= c.bottom) return; // 前から隠れていた・いまも余白つきで見えている
      // 箱の下に 16 の余白まで見せる（角丸が線の下に入っていた・2026-11-27 ui-critic）。箱の上端は出さない。
      let delta = Math.min(r.bottom + gap - c.bottom, Math.max(0, r.top - c.top - gap));
      // 箱が欄より高い（小さな画面で文字が大きい）ときは、小さな見出し（あなたに聞きたいこと）を上に隠して、
      //   問いの文と「ここで答えと行動を」を見せる（箱の下が返事の候補の行の下に入っていた・2026-11-28 提出前の点検）。
      const over = r.bottom + gap - c.bottom;
      if (over > delta && r.height + gap * 2 > c.height) {
        // 見出しの下の端を欄の上の端に合わせる（見出しの字の切れ端を残さない）
        const q = box.querySelector('[data-ask-text]');
        const label = q?.previousElementSibling;
        const toQ = label ? Math.ceil(label.getBoundingClientRect().bottom - c.top) : 0;
        if (toQ >= over) delta = toQ;
      }
      if (delta > 0) el.scrollTop += delta;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [view]);
  // ⌨️ 書いている間も、読みたい答えの終わりが見えるように（2026-10-08）。
  //   カーソルを置いたら最新の答えの終わりまで送る。キーボードが上がって欄が縮んだとき・入力欄が伸びたときは、
  //   その前に答えの終わりが見えていたときだけ見えたままにする（自分で上へ戻して読んでいる場所は奪わない）。
  const forceEndUntilRef = useRef(0);
  // 最後の答えが問いで終わっているか（描くたびに入れる）。
  const lastAsksRef = useRef(false);
  const keepAnswerEnd = useCallback((prevClientHeight) => {
    const el = chatScrollRef.current;
    const end = messagesEndRef.current;
    if (!el || !end) return;
    const forcedNow = Date.now() < forceEndUntilRef.current;
    // 最後の答えが問い（あなたに聞きたいこと）なら、返事を書く相手＝問いの箱の上端を欄の上 8 に合わせる
    //   （答えの終わりに合わせると、問いの箱が上へ押し出されて見えなかった・2026-10-08 ui-critic）。
    //   欄が縮んでも上端の位置は変わらないので、合わせるのはカーソルを置いたとき（とキーボードが上がりきるまで）だけ。
    if (lastAsksRef.current) {
      const boxes = el.querySelectorAll('[data-ask-box]');
      const box = boxes[boxes.length - 1];
      if (box) {
        if (!forcedNow && prevClientHeight != null) return;
        const gap = parseFloat(getComputedStyle(el).getPropertyValue('--space-2')) || 8;
        const want = Math.max(0, Math.round(box.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - gap));
        if (Math.abs(want - el.scrollTop) > 1) el.scrollTop = want;
        return;
      }
    }
    const endOffset = end.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop;
    if (!forcedNow && prevClientHeight != null && endOffset > el.scrollTop + prevClientHeight + 2) return;
    const top = answerEndScrollTop({ scrollTop: el.scrollTop, clientHeight: el.clientHeight, endOffset, pad: 8 });
    if (top != null) el.scrollTop = top;
  }, []);
  useEffect(() => {
    if (view !== 'chat' || !inputFocused || typeof ResizeObserver === 'undefined') return undefined;
    const el = chatScrollRef.current;
    if (!el) return undefined;
    let last = el.clientHeight;
    const ro = new ResizeObserver(() => {
      const prev = last;
      last = el.clientHeight;
      if (last < prev) keepAnswerEnd(prev);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [view, inputFocused, keepAnswerEnd]);
  const onInputFocus = () => {
    clearTimeout(blurTimerRef.current);
    setInputFocused(true);
    // キーボードが上がりきるまで（iOS で約 0.3 秒）は、縮むたびに答えの終わりへ。
    forceEndUntilRef.current = Date.now() + 700;
    requestAnimationFrame(() => keepAnswerEnd(null));
  };
  // iOS の WKWebView は、送ったあと・アプリに戻ったときなどに blur → focus を続けて送ることがある。
  // 少し待って、まだ入力欄から外れていたら戻す（チップが一瞬出て消える・押した指の下に現れるのを防ぐ）。
  const onInputBlur = () => {
    clearTimeout(blurTimerRef.current);
    blurTimerRef.current = setTimeout(() => {
      if (typeof document !== 'undefined' && document.activeElement === inputRef.current) return;
      setInputFocused(false);
    }, 200);
  };
  useEffect(() => () => clearTimeout(blurTimerRef.current), []);
  // ⌨️ キーボードを閉じて上の行が戻ったとき（2026-11-28 提出前の ui-critic）: 書いている間は問いの箱を上に合わせているので、
  //   閉じると答えの名前の行（data-turn の上端）が上の行の下で文字の途中から切れていた。問いの箱（下の端）が見えたまま
  //   収まるなら、答えの入れ物の上端まで戻す（収まらなければ今のまま＝返事を書く相手を隠さない）。
  const wasFocusedRef = useRef(false);
  useEffect(() => {
    const was = wasFocusedRef.current;
    wasFocusedRef.current = inputFocused;
    if (!was || inputFocused || view !== 'chat') return undefined;
    const t = setTimeout(() => {
      const el = chatScrollRef.current;
      if (!el || userScrollingNow()) return;
      const turns = el.querySelectorAll('[data-turn]');
      const turn = turns[turns.length - 1];
      if (!turn) return;
      const c = el.getBoundingClientRect();
      const gap = parseFloat(getComputedStyle(el).getPropertyValue('--space-4')) || 16;
      const tr = turn.getBoundingClientRect();
      const back = c.top + gap - tr.top;
      // 入れ物の上端が欄の上にはみ出していて、その入れ物が欄の中に見えているときだけ
      if (back <= 1 || tr.bottom <= c.top) return;
      const boxes = turn.querySelectorAll('[data-ask-box], [data-next-step]');
      const box = boxes[boxes.length - 1];
      const keepBottom = box ? box.getBoundingClientRect().bottom : Math.min(tr.bottom, c.bottom - gap);
      if (keepBottom + back + gap > c.bottom) return;
      el.scrollTop = Math.max(0, el.scrollTop - back);
    }, 320);
    return () => clearTimeout(t);
  }, [inputFocused, view]);
  // 入力補助のバー（∧∨✓）を消したので、会話の何もないところを押したらキーボードを閉じる（押せる部品・文字を選ぶ操作は除く）。
  const onChatTap = (e) => {
    if (!inputFocused) return;
    const t = e.target;
    if (t && typeof t.closest === 'function' && t.closest('button, a, summary, input, textarea, select, label, [role="button"], [role="link"], [tabindex]')) return;
    try { if (window.getSelection && String(window.getSelection())) return; } catch { /* ignore */ }
    inputRef.current?.blur();
  };
  const prevMsgCountRef = useRef(0);
  const historyHydratedRef = useRef(false);
  const busyRef = useRef(false);
  busyRef.current = busy;
  // メモが答える相談を送ったとき（busy にならない）も、相談の吹き出しを上端にそろえる。
  const alignNextRef = useRef(false);
  useEffect(() => {
    // Initial history load (whether 0 or N rows): just snap the counter
    // and don't scroll. We mark hydrated only AFTER the history fetch
    // resolved — otherwise we'd accept "messages came in but historyLoaded
    // was already true" as hydration too.
    if (!historyHydratedRef.current && historyLoaded) {
      historyHydratedRef.current = true;
      prevMsgCountRef.current = messages.length;
      return;
    }
    const prev = prevMsgCountRef.current;
    prevMsgCountRef.current = messages.length;
    if (view !== 'chat') return;
    // Only scroll if (a) we have a non-zero baseline and (b) something
    // was appended. Either condition failing skips the scroll entirely.
    if (prev <= 0) return;
    if (messages.length <= prev) return;
    // chat-scroll を直接動かす。scrollIntoView だと document scroll も巻き込んで
    // AI タブ全体が上下する不具合があった。
    // 相談を送った直後（busy）は、自分の相談の吹き出しを上端へ（答えがその下に書かれていく）。
    // それ以外の追加は最下部へ。
    setTimeout(() => {
      const el = chatScrollRef.current;
      if (!el) return;
      const behavior = prefersReducedMotion() ? 'auto' : 'smooth';
      const align = busyRef.current || alignNextRef.current;
      alignNextRef.current = false;
      const top = align ? questionAlignTop(el) : null;
      el.scrollTo({ top: top != null ? top : el.scrollHeight, behavior });
    }, 30);
  }, [messages, view, historyLoaded]);

  // 💡 相談例（AI 呼び出し無し・即時）。「何を聞けばいいか分からない」という最初の摩擦を消す。
  //   すべての本: 前の相談の続き → 本の「現在の課題」→ メモのある本 → よくある困りごと（lib/consultHelpers.js・ホームと共通）
  //   本に絞ったとき: その本からだけ作る（ほかの本の例を出さない）
  // 前の相談（答えが返ったもの）。「前に相談した「…」、その後どう進める？」と、押したときに開く会話に使う。
  //   🧵 会話のはじめの相談から作る（最後の返事「会議の前」を拾わない・lib/consultThreads.js の lastConsultThread・2026-10-08 ui-critic）。
  const lastConsult = useMemo(() => lastConsultThread(messages, {
    skip: (m) => isLocalMsg(m) || /^(err|streaming|bg-wait)-/.test(String(m.id)),
    isDone: (a) => isCompletedAnswer(a) && !isStoppedText(a.content),
  }), [messages]);
  // 行動（本に入っている）。相談例の「やってみた「…」、次はどうする？」に使う。
  const { allActions } = useAllActions(books);
  // 🔎 トークンを使い切ったとき: 書きかけの相談（無ければいちばん新しい相談）の言葉で、振り返り › メモを検索して開く。
  const searchMemos = onSearchMemos ? () => {
    const lastAsked = [...messages].reverse().find((m) => m.role === 'user' && !/^(err|streaming|bg-wait)-/.test(String(m.id)));
    const q = input.trim() || lastAsked?.content || '';
    track('brain_search_memos', { typed: !!input.trim() });
    onSearchMemos(memoSearchQuery(q));
  } : null;
  // 🌐 いまの話し相手（すべての本・1 冊・著者・選んだ本）。見出し・問いかけ・注記に使う。
  const scopedKind = useMemo(() => scopeKind(scopeIds, books, scopeAuthor), [scopeIds, books, scopeAuthor]);
  // 🌐 選んだ数冊（著者がばらばら）と話しはじめるときは、答え方を「本ごとに」で開く（SPEC §3-0・本ごとの見方とぶつかるところ・
  //    下の行の「答え方」と問いかけの答え方を食い違わせない・2026-11-25 ui-critic）。端末の好みは書き換えない。
  const multiScope = scopedKind.kind === 'multi';
  //    前の相談が残っている人にも効くように、会話の有無では決めない（数冊を選んだ＝本ごとの見方を並べる相談）。
  useEffect(() => { setScopeModeOverride(multiScope ? 'perbook' : null); }, [multiScope]);
  const examples = useMemo(() => {
    if (scopeIds.length > 0) {
      // 🌐 対話の世界（2026-11-25）: 話し相手（1 冊・著者・選んだ本）ごとの問いかけ（lib/dialogueWorld.js）。
      const qs = scopeQuestions(scopedKind);
      if (qs.length) return qs;
      const first = (books || []).find((b) => scopeIds.includes(b.id));
      const t = first?.title ? shortTitle(first.title) : '';
      return [t ? { text: `『${t}』でいちばん大事なことを、私のメモから教えて`, kind: 'book' } : null, { text: 'この本の考え方を、いまの仕事に当てはめたい', kind: 'book' }].filter(Boolean);
    }
    // メモの件数は下の ownMemoTotal と同じ数え方（ここより後で定義しているので、ここで数える）。
    const memoCount = memoStatsLoaded ? memoStats.cards + memoStats.personal + (memoStats.summaryBooks || 0) : null;
    // この 7 日でふりかえりを書いて完了した行動があれば、1 つ目の例を「やってみた「…」、次はどうする？」に。
    return buildConsultExamples({ books, memoBookIds, lastConsult, count: 3, memoCount, actions: allActions, freeUsedUp });
  }, [books, scopeIds, scopedKind, memoBookIds, lastConsult, memoStatsLoaded, memoStats, allActions, freeUsedUp]);

  // 初日の下書き: 入れた相談が相談例に無ければ先頭に足す（選んだ状態で見せるため・3 つまで）。
  const introExamples = useMemo(() => {
    if (!firstDayDraft || examples.some((e) => e.text === firstDayDraft)) return examples;
    return [{ text: firstDayDraft, kind: 'draft' }, ...examples].slice(0, 3);
  }, [examples, firstDayDraft]);
  // ⚡ 相談例は過去の相談の読み込みを待たずに出す（2026-11-23 オーナー「たとえばがあるせいで待ち時間がかかる」）。
  //   最初に出した 3 つはそのまま固定し、あとから過去の相談が届いても入れ替えない（形が跳ねない）。
  //   相談相手・初日の下書き・使い切りが変わったときだけ作り直す。
  const examplesKey = `${scopeIds.join(',')}|${firstDayDraft || ''}|${freeUsedUp ? 1 : 0}`;
  const shownExamplesRef = useRef({ key: null, list: null });
  //   メモのある本の一覧も分かってから固定する（分かる前の例が、メモの無い本の「…の学びで」のまま残っていた・2026-11-27）。
  const memoBooksKnown = memoBookIds != null || !user || !isSupabaseConfigured;
  if (memoStatsLoaded && memoBooksKnown && shownExamplesRef.current.key !== examplesKey) {
    shownExamplesRef.current = { key: examplesKey, list: introExamples };
  }
  const shownExamples = shownExamplesRef.current.list || introExamples;

  // 💬 メモが答える相談（2026-10-01・lib/memoAnswer.js）: 画面の上だけに相談と答えを置き、自分のメモから一節を選ぶ。
  //   AI は使わない（/api/claude を呼ばない・トークンを使わない）。答えは id の行（memoAnswer）を入れ替える。
  //   searchQ: 探すときの言葉（会話の続きでは、はじめの相談＋いまの言葉・askFromMemos）。無ければ q。
  const runMemoAnswerInto = async (answerId, q, bookIds, searchQ = null) => {
    const sq = searchQ && searchQ !== q ? searchQ : null;
    setMessages((arr) => arr.map((m) => (m.id === answerId
      ? { id: answerId, role: 'assistant', content: '', refs: [], createdAt: m.createdAt || new Date().toISOString(), local: true, scopeIds: bookIds, memoAnswer: { status: 'loading', question: q, ...(sq ? { searchQuestion: sq } : {}) } }
      : m)));
    const result = await runMemoAnswer({
      question: sq || q,
      books,
      scopeIds: bookIds,
      loadMemos: async () => {
        const r = await loadAllMemoRows(user.id);
        return r.rows ? { rows: withCachedMemos(r.rows, books, cache), error: null } : r;
      },
    });
    setMessages((arr) => arr.map((m) => (m.id === answerId ? { ...m, memoAnswer: { ...result, question: q, ...(sq ? { searchQuestion: sq } : {}) } } : m)));
    track('brain_memo_answer', { ok: result.status === 'ready', books: result.groups?.length || 0 });
  };
  // 🔎 本を探す問い（「『…』みたいなことを書いた本はどれ？」）は、まず端末の中で自分のメモから探す（2026-10-01・原価を下げる）。
  //   見つかれば、メモが答える相談と同じ形（本とメモの一節・押すとそのメモ）で答える＝AI を呼ばない・トークンを使わない。
  //   見つからなければ false を返し、今までどおり AI が探す（言い回しの違うメモも探せる）。
  //   答えのあとのチップは AI の答えと同じ「いまにどう活かす？」「ほかにも書いてた？」（AI に聞く）。
  const lookupBusyRef = useRef(false);
  const lookupFromMemos = async (q, opts = {}) => {
    if (lookupBusyRef.current || !user?.id) return false;
    lookupBusyRef.current = true;
    try {
      const askBookIds = Array.isArray(opts.bookIds) ? opts.bookIds : scopeIds;
      const result = await runMemoAnswer({
        question: lookupTerm(q) || q,
        books,
        scopeIds: askBookIds,
        loadMemos: async () => {
          const r = await loadAllMemoRows(user.id);
          return r.rows ? { rows: withCachedMemos(r.rows, books, cache), error: null } : r;
        },
      });
      if (result.status !== 'ready' || !(result.groups?.length > 0)) return false;
      const ts = Date.now();
      const at = new Date().toISOString();
      setInput('');
      userScrolledRef.current = false;
      reserveRef.current = true;
      rememberSession(user?.id, { reserve: true });
      alignNextRef.current = true;
      setMessages((arr) => [
        ...arr,
        { id: `memo-q-${ts}`, role: 'user', content: q, refs: [], createdAt: at, local: true, scopeLabel: scopeLabelFor(askBookIds, books) },
        { id: `memo-a-${ts}`, role: 'assistant', content: '', refs: [], createdAt: at, local: true, scopeIds: askBookIds, memoAnswer: { ...result, question: q, lookup: true } },
      ]);
      track('brain_lookup_local', { books: result.groups.length });
      return true;
    } catch {
      return false;
    } finally {
      lookupBusyRef.current = false;
    }
  };
  const askFromMemos = (q, opts = {}) => {
    const askBookIds = Array.isArray(opts.bookIds) ? opts.bookIds : scopeIds;
    // 会話の続き（「〇〇のとき」「どうしたらいい？」など短い返事）は、それだけで探すと
    // 「まだ、この悩みに近いメモがありません」になっていた。はじめの相談と合わせて探す（2026-10-10）。
    const firstQ = (visibleMessages.find((m) => m.role === 'user' && String(m.content || '').trim())?.content || carry?.question || '').trim();
    const searchQ = firstQ && firstQ !== q ? `${firstQ}\n${q}` : null;
    // 有料プランの画面の「「…」の続きも、話せます。」に、いま聞いた相談を出す（メモが答えた相談は保存しない）。
    rememberConsultAsk(firstQ || q);
    const ts = Date.now();
    const at = new Date().toISOString();
    const answerId = `memo-a-${ts}`;
    setInput('');
    userScrolledRef.current = false;
    reserveRef.current = true;
    rememberSession(user?.id, { reserve: true });
    alignNextRef.current = true;
    setMessages((arr) => [
      ...arr,
      { id: `memo-q-${ts}`, role: 'user', content: q, refs: [], createdAt: at, local: true, scopeLabel: scopeLabelFor(askBookIds, books) },
      { id: answerId, role: 'assistant', content: '', refs: [], createdAt: at, local: true, scopeIds: askBookIds, memoAnswer: { status: 'loading', question: q } },
    ]);
    runMemoAnswerInto(answerId, q, askBookIds, searchQ);
  };

  // 二重送信の見張り（lib/sendGuard.js）: 送信を素早く 2 回押すと、state の busy が描画に反映される前（メモを探す・
  //   同意を待つ・保存する間）に 2 回目も通り抜けていた。同期の印で送っている途中を持ち、終わったら外す（2026-10-04）。
  const sendGuardRef = useRef(null);
  if (!sendGuardRef.current) sendGuardRef.current = createSendGuard();
  const ask = (questionText, opts = {}) => {
    // ⌨️ 入力欄から送っても、キーボードは閉じない（2026-11-27 オーナー「LINE のトークくらいストレスなく」）。
    //   前（2026-10-08〜）は送るたびに閉じていた＝上の行・サブタブ・下のタブが戻って会話の欄が縮み、相談の吹き出しを
    //   上端へ送る動きと重なって画面がガクガクしていた。続けて書ける。チップ（返事の候補）は、会話の何もない所を
    //   押してキーボードを閉じれば出る（onChatTap）。
    return sendGuardRef.current.run(() => askOnce(questionText, opts));
  };
  const askOnce = async (questionText, opts = {}) => {
    if (!user) {
      toast.error('ログインが必要です。');
      return;
    }
    if (!isSupabaseConfigured) {
      toast.error('サーバーにつながっていません。');
      return;
    }
    const q = (questionText ?? input).trim();
    // 本を探す問いを自分のメモから探している途中（lookupFromMemos・AI なし）に送信をもう一度押しても、
    // 同じ相談を AI にも送らない（二重の吹き出し・トークンの無駄づかいになっていた・2026-10-04）。
    if (!q || busy || lookupBusyRef.current) return;
    // ホームや相談例から渡された相談は、送れないときも入力欄に残す（黙って消えないように）。
    // 💬 無料プランで今月のトークンを使い切っていたら、AI を使わずに自分のメモの一節で答える（メモが答える相談・2026-10-01）。
    //   /api/claude は呼ばない（トークンを使わない）。有料プランの画面は開かない（答えの下に静かに 1 回だけ案内）。
    //   2026-10-20: プランの人（有料・7 日間無料）が使い切ったときも同じ（前は送れなかった）。
    // 🌱 メモがまだ 1 件も無い人（読書の習慣がない人に多い）の相談は、行き止まりの答え（「まだメモが…」）を返さず、
    //   この悩みに合う本を探す AI 選書へ悩みを入れて開く（送らない・トークンは使わない・2026-11-26 継続の点検＝体験した人の声）。
    //   本を絞った相談・続きの相談は今までどおり（選んだ本にメモが無いときの文がある）。
    if (ownMemoTotalRef.current === 0 && scopeIds.length === 0 && !opts.prior && !carry && onFindBooks) {
      track('consult_no_memos', { action: 'to_advisor' });
      setInput('');
      toast.info('まだメモが無いので、この悩みに合う本を探します。');
      onFindBooks(advisorDraftFromConsult(q));
      return;
    }
    if (memoOnly || outOfTokens) { askFromMemos(q, opts); return; }
    // 🔎 本を探す問いは、まず自分のメモから探す（AI なし）。見つからなければ下の AI へ（lookupFromMemos）。
    if (isBookLookup(q) && !opts.skipUserInsert && await lookupFromMemos(q, opts)) return;
    // 🤝 はじめて AI に送るときは、送る内容と送り先を見せて同意をもらう（lib/aiConsent.js）。
    //   「今はやめる」なら送らない（相談は入力欄に残す＝ホーム・相談例から来た相談も消えない）。
    if (!(await ensureAiConsent('consult'))) { setInput(q); setConsentDeclined(true); return; }
    setConsentDeclined(false);
    const askBookIds = Array.isArray(opts.bookIds) ? opts.bookIds : scopeIds;
    const askScopeLabel = scopeLabelFor(askBookIds, books);
    const askMode = opts.mode || (askBookIds.length === 1 ? 'fused' : answerMode);
    // 続きの相談（2026-09-29）: 相談例の「前に相談した…」か、過去の相談から持ってきた前の相談（まだ使っていないもの）。
    const askPrior = opts.prior || (carry && !carry.used ? carry : null);
    if (askPrior && carry && askPrior.id === carry.id) setCarry((c) => (c ? { ...c, used: true } : c));
    // 💬 深掘りの会話（2026-09-30）: いま見えている会話に書き終えた答えがあれば、その続きとして聞く。
    //   直近 3 組まで（前の相談 prior と合わせて 3 組・ai.js が古いものから落とす）。「新しい相談をはじめる」で切れる。
    //   「別の角度で答えて」（opts.questionAt）は、答え直す相談とその後を入れない。
    const askThread = selectThreadTurns(visibleMessages, { max: 3, before: opts.questionAt || null, carry: askPrior ? null : carry });
    // 🎯 行動は会話で決める（2026-09-30）: 会話の続きで行動を求めた回だけ、答えの最後が行動になる（ai.js の turnHint と同じ判断）。
    //   書いている途中の形（行動の箱／問いの箱）を先に決める。書き始める前にサーバー側の判断（onStage の decide）で合わせ直す。
    //   🏁 聞き返しは最大 2 回（2026-10-08）: 2 回答えたら、聞き返さずに結論＋行動（shouldDecide＝ai.js の turnHint と同じ判断）。
    // 🧵 この会話のはじめの相談（答えに目印を残す＝過去の相談で 1 つの相談にまとめる・続きを相談した会話は元の会話のはじめ）。
    const threadRootAtSend = threadRootOf(visibleMessages, null);
    // 🏁 残りが AI の答え 1 回ぶんだけ（無料プラン・7 日間無料）なら、聞き返さずに答えと行動まで（lib/consultHelpers.js の shouldDecide）。
    const lastAnswer = isLastAnswer({ freeMode, plan, tokensRemaining, purchasedTokens });
    const askLimit = askLimitFor({ freeMode });
    const expectAction = shouldDecide({ followUp: askThread.length > 0 || !!askPrior, question: q, asked: countAsks([...(askPrior ? [askPrior] : []), ...askThread]), lastAnswer, askLimit });
    // この相談より前の、いちばん新しい相談の時刻（「前の相談から メモ +N 件」に使う）。
    const before = opts.questionAt || '9999';
    let prevAskAt = null;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i];
      if (m.role === 'user' && m.createdAt && m.createdAt < before && !/^(err|streaming|bg-wait)-/.test(String(m.id)) && !isLocalMsg(m)) { prevAskAt = m.createdAt; break; }
    }
    // 前の相談のあとに書いた自分のメモ（カード式＋学び）の数。答えを書いている間に数える（待ち時間を増やさない）。
    const growthPromise = prevAskAt
      ? Promise.resolve(supabase.from('book_memos').select('id', { count: 'exact', head: true }).eq('user_id', user.id).gt('created_at', prevAskAt))
        .then((r) => (r && !r.error && typeof r.count === 'number' ? r.count : 0), () => 0)
      : Promise.resolve(0);

    // 📴 つながっていないときは送らずに、書いた相談を入力欄に残して会話の場所で知らせる（2026-10-10）。
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setInput((cur) => (cur && cur.trim() ? cur : q));
      setSendNotice(OFFLINE_SEND_MESSAGE);
      return;
    }
    setSendNotice('');
    setChipHoldH(chipRowRef.current ? chipRowRef.current.offsetHeight : 0);
    userScrolledRef.current = false;
    sentAtRef.current = Date.now();
    reserveRef.current = true;
    rememberSession(user?.id, { reserve: true });
    gotTextRef.current = false;
    setSlowWait(false);
    setBusy(true);
    setAborting(false);
    setInput('');
    setFirstDayDraft(null);

    // 送信ごとに新しい AbortController。「中止」ボタンが abort() する。
    const controller = new AbortController();
    abortRef.current = controller;

    // ★ 送信後すぐに assistant 吹き出しを optimistically 追加。空文字 +
    //   streaming:true で skeleton/cursor を出し、TTFT を体感的に短縮する。
    const streamingId = `streaming-${Date.now()}`;
    const streamingRow = (
      {
        id: streamingId,
        role: 'assistant',
        content: '',
        refs: [],
        createdAt: new Date().toISOString(),
        streaming: true,
        scopeIds: askBookIds, // 相談相手のアイコン（書いている間・失敗・関係するメモが無かった答えは相談相手から）
        mode: askMode, // 本ごとには、書いている途中から本のカードの形で見せる（出来上がりで形が跳ねないように）
        // 本を探す問い（「…を書いた本はどれ？」）は問いも行動も無い答えなので、下に箱の形を取らない（2026-09-30）。
        // 🔭 見方を変える頼みの答えは問いでも行動でもない（書いている途中は箱の形を取らない・2026-10-08 ui-critic）。
        expect: isBookLookup(q) ? 'lookup' : expectAction ? 'action' : ((askThread.length > 0 || !!askPrior) && lensOf(q)) ? 'lens' : 'ask',
      }
    );
    // 💬 相談の吹き出しと答えの吹き出しは、入力欄を空にするのと同じ描画で会話に入れる（2026-11-27 オーナー「チャットを続けると
    //   画面がガクガクする」）。前は履歴への保存（通信 1 往復）を待ってから入れていたので、その間に前の答えの下の部品
    //   （返事の候補・新しい相談をはじめる）だけが消えて会話が一度下がり、相談が入ってまた上がっていた。
    //   保存できたら同じ吹き出しのまま保存した行に差し替える（key は変えない＝作り直さない）。保存できなければ取り下げる。
    let savedUserId = null; // 上限・お試し終了で答えられなかったら、履歴から質問を取り下げる
    let questionAt = opts.questionAt || null; // 質問の保存時刻（サーバー時刻・画面を離れて戻ったとき用）
    const localUserId = opts.skipUserInsert ? null : `sending-q-${Date.now()}`;
    setMessages((arr) => [
      ...arr,
      ...(localUserId ? [{ id: localUserId, key: localUserId, role: 'user', content: q, refs: [], createdAt: new Date().toISOString(), scopeLabel: askScopeLabel, sending: true }] : []),
      { ...streamingRow, key: streamingId },
    ]);
    if (localUserId) {
      let userRow = null;
      try {
        const { data, error } = await supabase
          .from('chat_messages')
          .insert([{ user_id: user.id, role: 'user', content: q }])
          .select()
          .single();
        if (error) throw error;
        userRow = { ...transformMessage(data), scopeLabel: askScopeLabel, key: localUserId };
        savedUserId = data?.id || null;
        questionAt = data?.created_at || null;
        setMessages((arr) => arr.map((m) => (m.id === localUserId ? userRow : m)));
        // 📊 first_consult_sent（lib/firstDay.js・2026-10-02）: はじめての相談を送った（AI に送る相談だけ・この端末で 1 回）。
        //   運営は「登録から 24 時間以内に最初の相談」をこれで数える。path＝初回ガイドで選んだ道（無ければ none）。
        if (!prevAskAt && takeFirstConsult()) {
          track('first_consult_sent', { memos: ownMemoTotalRef.current, path: getOnboardPath() || 'none', preset: questionText != null });
        }
      } catch (e) {
        setMessages((arr) => arr.filter((m) => m.id !== localUserId && m.id !== streamingId));
        setBusy(false);
        reserveRef.current = false;
        abortRef.current = null;
        // 書いた相談は消さずに入力欄へ戻す（つながったら、そのまま送り直せる・2026-10-10）。
        setInput((cur) => (cur && cur.trim() ? cur : q));
        // 知らせは入力欄に重なる帯ではなく、会話の場所に 1 行（2026-10-10）。
        const offline = toSaveMessage(e, '') === OFFLINE_SAVE_MESSAGE;
        setSendNotice(offline ? OFFLINE_SEND_MESSAGE : toMessage(e, '相談を送れませんでした。'));
        return;
      }
    }

    let finishBackground = () => {};
    const bgPromise = new Promise((resolve) => { finishBackground = resolve; });
    // controller: 離れて戻った画面の「中止」からも止められるように（戻ると中止が効かなかった・2026-11-25 点検）。
    backgroundAsk = { questionAt, done: false, finishedAt: 0, leftWhileRunning: false, promise: bgPromise, controller, failed: false, aborted: false };
    const myBackground = backgroundAsk;

    setStage('search');

    // ストリーミングで届いた最新の可視テキスト。abort 時に refs パースが
    // 走らなくても、ここに溜めた本文をそのまま確定できるよう保持する。
    let lastVisible = '';
    // 実際の答え方（本ごとにで送っても、並べる本が足りなければ「まとめて」で答える）。
    let liveMode = askMode;
    // 🗣 著者の語り口で答えるか（書き始める前に分かる・onStage の voice）。
    let liveVoice = null;
    try {
      const { body, refs, grounded, memoCount, evidence, quoteRefs, tokenRefund, mode: usedMode, perbookBooks, completedActions, voice: usedVoice, decide: usedDecide, earlyShelfTitles } = await streamMyBookBrain({
        userId: user.id,
        question: q,
        bookIds: askBookIds,
        mode: askMode,
        // 📕 積読から答える（2026-10-11）: すべての本に相談するときだけ、まだ読んでいない本の書誌も渡す（lib/unreadBooks.js）。
        unreadBooks: Array.isArray(askBookIds) && askBookIds.length > 0 ? null : books,
        lastAnswer,
        askLimit,
        prior: askPrior ? { question: askPrior.question, answer: askPrior.answer, at: askPrior.at } : null,
        thread: askThread.length > 0 ? askThread : null,
        signal: controller.signal,
        onStage: (s, info) => {
          setStage(s);
          if (s === 'generate' && info && typeof info.decide === 'boolean' && info.decide !== expectAction) {
            setMessages((arr) => arr.map((m) => (m.id === streamingId ? { ...m, expect: info.decide ? 'action' : 'ask' } : m)));
          }
          if (s === 'generate' && info?.voice) {
            liveVoice = info.voice;
            setMessages((arr) => arr.map((m) => (m.id === streamingId ? { ...m, voice: liveVoice } : m)));
          }
          // 書き始める前に、書いている途中の形を実際の答え方に合わせる（本のカードから、いつもの形へ跳ねないように）。
          //   本ごとにで送ったのに「まとめて」で答えるときは、その一行も書き始める前から出す。
          if (s === 'generate' && info?.mode && info.mode !== liveMode) {
            liveMode = info.mode;
            const fallback = askMode === 'perbook' && liveMode !== 'perbook' ? (info.perbookBooks === 0 ? 'none' : 'one') : undefined;
            setMessages((arr) => arr.map((m) => (m.id === streamingId ? { ...m, mode: liveMode, perbookFallback: fallback } : m)));
          }
        },
        onChunk: (visibleText) => {
          // 最初の delta が来た瞬間に stage を消して本文表示に切り替える。
          // 本ごとには、書いている間も最後のカードの下に「答えを書いています…」を残す（本のカードが順に増えるので、続きがあると分かるように）。
          if (liveMode !== 'perbook') setStage(null);
          lastVisible = visibleText;
          // 画面を離れて戻ったときに、書けたところから見せる（上の backgroundAsk）。
          myBackground.text = visibleText;
          myBackground.row = { scopeIds: askBookIds, mode: liveMode, ...(liveVoice ? { voice: liveVoice } : null) };
          myBackground.onText?.(visibleText);
          if (visibleText && !gotTextRef.current) { gotTextRef.current = true; setSlowWait(false); }
          setMessages((arr) => arr.map((m) =>
            m.id === streamingId
              ? { ...m, content: visibleText, streaming: true }
              : m
          ));
        },
      });
      // abort 時は streamMyBookBrain が途中までの body で正常 resolve する。
      // body が空 (= 1 文字も生成される前に中止) の場合は lastVisible で補い、
      // それも空なら中止メッセージを残す。
      const wasAborted = controller.signal.aborted;
      const finalBody = (body && body.trim())
        ? body
        : (lastVisible && lastVisible.trim())
          ? lastVisible
          : (wasAborted ? STOPPED_EMPTY : body);
      // 「（参照: 10/43 件、内訳: …）」の内部向けの注記は答えに付けない（2026-09-27）。
      const base = finalBody;
      // 中止した場合は末尾に控えめな注記を付ける (refs は付けない)。
      // 1 文字も出る前に止めたときは、注記を重ねない（「中止しました」を 2 回出さない）。
      const assistantContent = wasAborted && finalBody !== STOPPED_EMPTY ? `${base}\n\n— ここで止めました` : base;
      // 答えの下の一行（使ったメモ・前の相談から増えたメモ）と、引用をメモと突き合わせた結果も refs に残す（履歴にも出る）。
      const grown = wasAborted ? 0 : await growthPromise;
      // 🌱 はじめての相談の答えには、必ず「あなたのメモ N 件から答えました」（2026-10-02・lib/firstDay.js）。
      //   AI の参照から数えられなかったときも、はじめての相談だけは答えに使ったメモの数で出す（関係するメモが無かった答えは除く）。
      const firstLine = firstAnswerEvidence({ evidence, memoCount, isFirst: !prevAskAt && !opts.skipUserInsert, refunded: !!tokenRefund, grounded });
      // 🌱 育つ前の相談（2026-10-20・lib/earlyShelf.js）: 読んだ本の紹介・目次も補足に使った答えは、それを一行で言う（メモと混ぜて見せない）。
      const shelfUsed = wasAborted ? 0 : earlyShelfUsedCount(finalBody, earlyShelfTitles);
      const evidenceLine = shelfUsed > 0
        ? (firstLine ? firstLine.replace(/から答えました$/, `と、読んだ本の紹介 ${shelfUsed} 冊から答えました`) : `メモがまだ少ないので、読んだ本の紹介 ${shelfUsed} 冊も補足に使いました`)
        : firstLine;
      // 🧵 同じ会話の目印（はじめの相談の id・相談相手）。過去の相談の一覧で 1 つの相談にまとめる（止めた答えにも付ける・2026-10-08）。
      const threadMark = encodeThreadRef(threadRootAtSend || savedUserId, askBookIds);
      const persistRefs = wasAborted ? (threadMark ? [threadMark] : []) : [
        ...(evidenceLine ? [`${EVIDENCE_PREFIX}${evidenceLine}`] : []),
        // 関係するメモが無かった答え（トークンを返した）には、積み重ねの一行を付けない（効いていないので）
        ...(grown > 0 && memoCount > 0 && !tokenRefund ? [`${GROWTH_PREFIX}前の相談のあと、メモが ${grown} 件増えました`] : []),
        ...(Array.isArray(quoteRefs) ? quoteRefs : []),
        ...(tokenRefund ? [`${REFUND_PREFIX}${REFUND_NOTE}`] : []),
        ...(completedActions > 0 && !tokenRefund ? [`${ACTED_PREFIX}${completedActions}`] : []),
        // 著者の語り口で書いた答えの印（名前の行の「（本の語り口で・AI）」・過去の相談にも残す）。
        ...(encodeVoice(usedVoice || liveVoice) ? [encodeVoice(usedVoice || liveVoice)] : []),
        ...(threadMark ? [threadMark] : []),
        ...(refs || []),
      ];
      // 本ごとにで送ったのに、並べる本が足りずに「まとめて」で答えた（答えの上に一行で知らせる）。
      // chat_messages に置き場所が無いので、この画面の間だけ（履歴から開き直したときは出ない）。
      const perbookFallback = askMode === 'perbook' && !!usedMode && usedMode !== 'perbook'
        ? { perbookFallback: perbookBooks === 0 ? 'none' : 'one' }
        : null;
      // 答えの吹き出しの id（保存できたら履歴の行の id・できなければ書いている間の id のまま）。
      let answerId = streamingId;
      // 保存（履歴への insert）は「回答の表示」と切り離す。回答生成は成功して
      // いるのに保存だけ失敗した場合、画面の回答をエラー文言で消さない。
      try {
        const { data, error } = await supabase
          .from('chat_messages')
          .insert([{ user_id: user.id, role: 'assistant', content: assistantContent, refs: persistRefs }])
          .select()
          .single();
        if (error) throw error;
        // 楽観的な streaming 行を、永続化された row で差し替える。
        const saved = transformMessage(data);
        answerId = saved.id;
        setMessages((arr) => arr.map((m) => (m.id === streamingId ? { ...saved, ...perbookFallback, scopeIds: askBookIds, key: m.key || streamingId } : m)));
      } catch (saveErr) {
        // 表示は確定させたまま（streaming フラグだけ落とす）、保存失敗を控えめに知らせる。
        setMessages((arr) => arr.map((m) =>
          m.id === streamingId
            ? { ...m, content: assistantContent, refs: persistRefs, streaming: false, ...perbookFallback }
            : m
        ));
        console.warn('[brain] answer insert failed:', saveErr?.message || saveErr);
        toast.error('答えを履歴に保存できませんでした。');
      }
      // 🎯 行動を決める回（2026-09-30 ui-critic）: 書き終えたら「明日からできる一歩」の箱（「行動に追加」まで）が
      //   見えるところまで、会話の欄だけを最小限送る（相談の吹き出しを上端にそろえたままだと、ボタンが画面の下に隠れていた）。
      //   送るのは、書き終えて入力欄の上のチップが出たあと（欄の高さが決まってから）＝答えが出来上がったときの effect。
      //   🏁 問いで終わった答え（あなたに聞きたいこと）も同じく、問いの箱（と中の進み具合の 1 行）が見えるところまで（2026-10-08 ui-critic）。
      if (!wasAborted && ((typeof usedDecide === 'boolean' ? usedDecide : expectAction) || answerAsks(assistantContent))) revealStepRef.current = true;
      // 🧪 はじめての相談の答えが出きったら、その下に 1 回だけ 7 日間無料（見せる組だけ・lib/firstAnswerTrial.js）。
      //   2026-10-12（_v2）: はじめての相談（聞き返しを含む 1 つの会話）の「結論＋明日からできる一歩」の答えの下に出す。
      //   はじめの答えは聞き返し（問い）なので、返事を考えている途中にすすめない＝価値の頂点（次にやることが決まった瞬間）で出す。
      if (!prevAskAt && !opts.skipUserInsert) firstThreadRef.current = true;
      offerFirstTrialAfter({ id: answerId, isFirst: firstThreadRef.current && !!extractActionLine(assistantContent), aborted: wasAborted, refunded: !!tokenRefund, grounded, memoCount });
      // AI 応答を正常に得て確定できた時のみ計測 (中止/中断パスは除外、PII なし)。
      if (!wasAborted) {
        track(EVENTS.AI_USED, { feature: 'brain', mode: askMode });
        // 🌱 初週の aha「自分のメモから答えが返ってきた」を体験した＝活性化ステップ完了。
        // メモ 0 件の案内文（AI を呼ばない空応答）は体験に数えない。
        if (memoCount > 0) markActivation('consult');
      }
      // 新しい AI 回答が来たら resolution prompt を再表示できるよう dismiss を解除
      setPromptDismissed(false);
    } catch (e) {
      // abort はエラーではない (streamMyBookBrain は正常 resolve するため通常
      // ここには来ないが、念のため abort 由来の例外はトーストしない)。
      // 有料プランの画面を開いたとき（e.paywall）は、エラーの案内を重ねない。
      if (e?.monthlyLimit) setMonthLimitHit(true);
      // 答えが返らない理由が上限・お試し終了なら、質問だけの履歴を残さない（過去の相談に空の相談が並ばないように）。
      if ((e?.paywall || e?.monthlyLimit) && savedUserId) {
        supabase.from('chat_messages').delete().eq('id', savedUserId).eq('user_id', user.id).then(() => {}, () => {});
      }
      // 💬 無料プランで、送ったときにちょうど今月のトークンが尽きていた（サーバーの 402 free_limit_reached）:
      //   行き止まりにせず、この相談にメモの一節で答える（有料プランの画面はこのとき 1 回だけ開く＝streamClaude）。
      if (e?.paywall && e?.code === 'free_limit_reached' && !controller.signal.aborted) {
        setMessages((arr) => arr.map((m) => (m.id === savedUserId ? { ...m, local: true } : m)));
        runMemoAnswerInto(streamingId, q, askBookIds);
        return;
      }
      // 失敗は答えの吹き出しに「もう一度」つきで出す（SPEC §3）。トーストを重ねない。
      if (!(controller.signal.aborted || (e && e.name === 'AbortError') || e?.paywall || e?.monthlyLimit)) {
        console.warn('consult failed:', toMessage(e, '回答の生成に失敗しました。'));
      }
      // 楽観的な streaming 行を差し替える。途中まで本文が生成されていた場合は
      // 捨てずに残し、末尾に中断注記を付ける（8 割生成済みの回答がエラーで全文
      // 消える事故を防ぐ。abort 時の部分保持と対称にする）。
      const partial = (lastVisible || '').trim();
      setMessages((arr) => arr.map((m) =>
        m.id === streamingId
          ? {
              id: `err-${Date.now()}`,
              key: m.key || m.id,
              role: 'assistant',
              content: controller.signal.aborted
                ? STOPPED_EMPTY
                : e?.paywall
                  ? (e.message || '今月のトークンは、ここまでです。')
                : e?.monthlyLimit
                  ? e.message
                : partial
                  ? `${partial}\n\n— 通信が切れたため、ここで止まりました。`
                  // 下のボタン（もう一度）と同じ言葉を重ねない。題と説明に分けて ErrorMessage で出す（ChatMessage）。
                  // 答えを書き始める前の失敗は、サーバーがトークンを戻しているので、そのことも言う（streamClaude の notCharged）。
                  : `${ANSWER_FAILED_TITLE}。${e?.notCharged ? 'トークンは使っていません。' : ''}${ANSWER_FAILED_DESC}`,
              refs: [],
              createdAt: new Date().toISOString(),
              scopeIds: askBookIds,
              // 通信エラー（ユーザーの中止ではない）はその場で再試行できるように
              // フラグを立てる。行き止まりで打ち直しを強いると看板機能で最悪の離脱に。
              error: !controller.signal.aborted && !e?.paywall && !e?.monthlyLimit,
              // 上限・お試し終了の案内には「別の角度で答えて」を出さない（押しても答えられない）
              notice: !!(e?.paywall || e?.monthlyLimit),
            }
          : m
      ));
      setPromptDismissed(false);
      // 離れている間に失敗・中止したことを、戻った画面に伝える（質問だけが残っていた・2026-11-25 点検）。
      if (controller.signal.aborted) myBackground.aborted = true;
      else if (!e?.paywall && !e?.monthlyLimit) myBackground.failed = { notCharged: !!e?.notCharged };
      // トークンの上限・無料の AI の予算に当たったときは、その案内を戻った画面に（2026-11-26 点検）。
      else myBackground.notice = { text: e?.message || '', monthlyLimit: !!e?.monthlyLimit };
    } finally {
      // この run の controller が現役なら掃除する (新しい送信が始まっていれば
      // 上書きしない)。
      if (abortRef.current === controller) abortRef.current = null;
      myBackground.done = true;
      myBackground.finishedAt = Date.now();
      finishBackground();
      setStage(null);
      setBusy(false);
      setAborting(false);
      refreshTokens(); // 残りのトークンを取り直す（数えるのはサーバー）
    }
  };

  // 🏠→🧠 本棚ホームの「相談する」から来た質問を、履歴の読込完了後に 1 回だけ送る。
  // 履歴読込（fetchHistory）より先に送ると、読込結果で画面の会話が上書きされるため待つ。
  const askPresetDoneRef = useRef(null);
  useEffect(() => {
    if (!askPreset?.question || !historyLoaded) return;
    if (askPresetDoneRef.current === askPreset.nonce) return;
    askPresetDoneRef.current = askPreset.nonce;
    if (!consumePreset('ask', askPreset.nonce)) return;
    setView('chat');
    if (Array.isArray(askPreset.bookIds)) setScope(askPreset.bookIds);
    // 下書きだけ（振り返りのメモ検索で見つからなかった言葉など）: 送らずに入力欄へ入れる（勝手にトークンを使わない）。
    // 下書き（すべての本の「相談で探す」・振り返りの「相談で聞く」）は入力欄に入れてカーソルを置く（送らない＝トークンは送ったときだけ）。
    // 🌙 ホームの「前の相談の続き」（2026-11-27）: 前の会話を並べて入力欄にカーソル（送らない＝トークンは送ったときだけ）。
    //   前の会話が見つからなければ、その相談を下書きに入れるだけ。
    if (askPreset.resumeLast && lastConsult) {
      continueThread(lastConsult.group);
      return;
    }
    if (askPreset.draft || askPreset.resumeLast) {
      setInput(askPreset.question);
      // ホームの育つまでの一行・「相談相手が育ちました」の「相談してみる」（growth / grown）も、はじめての相談の主な入口なので
      // 初日と同じく見出しと「たとえば」を残す（2026-10-30 点検: 下書きだけ入って上が真っ白になっていた）。
      setFirstDayDraft(['firstDay', 'growth', 'grown'].includes(askPreset.from) ? askPreset.question : null);
      setBeforeAfterDraft(askPreset.from === 'beforeAfter' ? askPreset.question : null);
      // カーソルは、下書きが入って入力欄が描き直されたあと（下の effect）で置く（setTimeout の 80ms では、
      // 相談タブを開く動きの途中で入力欄がまだ無いことがあり、フォーカスの輪が出なかった・2026-10-02 ui-critic）。
      // 行動の結果・思い出しカード・相談相手が育ちましたから（focus: false）は置かない（戻り先と相談相手の行を見せたまま）。
      if (askPreset.focus !== false) setDraftFocusNonce(askPreset.nonce);
      return;
    }
    // ホームの相談例「前に相談した「…」、その後どう進める？」なら、その会話の全体を開いて続きとして送る（この続きを相談すると同じ）。
    const cont = lastConsult ? buildConsultExamples({ lastConsult, count: 1 })[0] : null;
    if (cont && cont.kind === 'continue' && cont.text === askPreset.question) {
      continueThread(lastConsult.group, { send: askPreset.question, bookIds: Array.isArray(askPreset.bookIds) ? askPreset.bookIds : null });
      return;
    }
    ask(askPreset.question, Array.isArray(askPreset.bookIds) ? { bookIds: askPreset.bookIds } : {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [askPreset?.nonce, historyLoaded]);

  // 下書きを入れて開いたとき: 入力欄が描かれてから（次のフレーム）カーソルを置く。まだ無ければ数フレーム待つ。
  const [draftFocusNonce, setDraftFocusNonce] = useState(null);
  useEffect(() => {
    if (draftFocusNonce == null) return undefined;
    let raf = 0;
    let tries = 0;
    const tryFocus = () => {
      const el = inputRef.current;
      if (el && el.isConnected && el.getClientRects().length > 0) {
        try { el.focus({ preventScroll: true }); el.setSelectionRange?.(el.value.length, el.value.length); } catch { /* ignore */ }
        return;
      }
      if (tries < 30) { tries += 1; raf = requestAnimationFrame(tryFocus); }
    };
    raf = requestAnimationFrame(tryFocus);
    return () => cancelAnimationFrame(raf);
  }, [draftFocusNonce]);

  // 「中止」ボタン: 進行中のストリームを止める。abort 後は streamMyBookBrain が
  // 途中までの内容で正常終了し、ask() の try ブロックがその時点で確定する。
  const stopStreaming = () => {
    const controller = abortRef.current;
    if (!controller || controller.signal.aborted) return;
    // 送るボタンをすばやく 2 回押すと、2 回目が同じ場所に出た「中止」に当たって答えを止めていた（2026-11-26）。
    //   送った直後（約 0.7 秒）の押下は数えない。
    if (Date.now() - sentAtRef.current < STOP_GRACE_MS) return;
    setAborting(true);
    setStage(null);
    try { controller.abort(); } catch { /* ignore */ }
  };

  // 「✅ 解決した」: chat view を空に戻す。DB は消さないので履歴タブには残る。
  // clearedAt を「今」にすることで、それ以降の新規メッセージだけが chat に
  // 出るようになる。
  const scrollTopOnClearRef = useRef(false);
  useLayoutEffect(() => {
    if (!scrollTopOnClearRef.current) return;
    scrollTopOnClearRef.current = false;
    if (chatScrollRef.current) chatScrollRef.current.scrollTop = 0;
  }, [clearedAt]);
  const clearConversation = () => {
    firstThreadRef.current = false;
    // 境界は「保存済みの最新メッセージの時刻（サーバー時刻）」。端末の時計を使うと、
    // 時計が進んでいる端末で次の質問と答えが会話から消えていた。
    const saved = messages.filter((m) => m.createdAt && !/^(err|streaming|bg-wait)-/.test(String(m.id)) && !isLocalMsg(m));
    const now = saved.length > 0
      ? saved.reduce((a, m) => (m.createdAt > a ? m.createdAt : a), saved[0].createdAt)
      : new Date().toISOString();
    setClearedAt(now);
    // 新しい相談は空の画面の先頭から（前の会話の送り位置のまま、短くなった画面のいちばん下が出ていた・2026-11-27 点検）。
    scrollTopOnClearRef.current = true;
    // メモが答える相談（画面の上だけのやりとり）は、新しい相談で消す。
    setMessages((arr) => (arr.some(isLocalMsg) ? arr.filter((m) => !isLocalMsg(m)) : arr));
    reserveRef.current = false;
    rememberSession(user?.id, { clearedAt: now, reserve: false });
    setPromptDismissed(false);
    setCarry(null);
    setResumeThread(null);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('brain-cleared-at', now);
      }
    } catch { /* ignore */ }
  };
  const handleResolveAndClear = () => {
    clearConversation();
    toast.success('前の相談は、右上の時計から見られます。');
  };

  // 🧵 過去の相談の「この続きを相談する」（2026-10-08）: その会話（相談と答え・相談相手）を今の会話として並べ、
  // 入力欄にカーソル。続けて送ると、直前の会話を最大 3 往復渡す（selectThreadTurns → threadBlock）。答えには同じ会話の
  // 目印を残すので、過去の相談の一覧は 1 つの相談のまま（二重にならない）。古い相談でも使える。
  //   opts.send: 開いたあとに続けて送る相談（相談例の「前に相談した「…」、その後どう進める？」）。
  const continueThread = (group, opts = {}) => {
    if (busy) return;
    const ids = [];
    group.forEach((m, k) => {
      if (m.role !== 'user') return;
      const a = group[k + 1];
      if (!a || a.role !== 'assistant' || !isCompletedAnswer(a) || isStoppedText(a.content)) return;
      ids.push(m.id, a.id);
    });
    if (ids.length === 0) return;
    // 続きをやめた（×）ときに戻す相談相手（続きを開く前の相談相手・続きから続きを開いたときは最初の前のまま・2026-11-26）。
    const prevScope = resumeThread && Array.isArray(resumeThread.prevScope) ? resumeThread.prevScope : scopeIds;
    const prevAuthor = resumeThread ? (resumeThread.prevAuthor || null) : scopeAuthor;
    clearConversation();
    setResumeThread({ ids, title: threadTitleOf(group), prevScope, prevAuthor });
    setScope(threadScopeOf(group));
    setView('chat');
    track('brain_continue', { turns: ids.length / 2 });
    // カーソルは描いた直後（useLayoutEffect）に置く。押した操作の中で置くので、iOS でもキーボードが上がりやすい
    //   （setTimeout で待つと、押した操作から外れてキーボードが上がらないことがあった・2026-10-08 ui-critic）。
    focusOnResumeRef.current = !opts.send;
    sendOnResumeRef.current = opts.send ? { q: opts.send, bookIds: opts.bookIds || null } : null;
  };
  // 🔁 過去の相談の「いまのメモで、もう一度相談する」（2026-10-20 オーナー「3 か月の人の満足度」）: 14 日以上前の相談を、
  //   新しい会話として入力欄に入れ直す（送らない・相談相手はその相談のまま）。そのあとに書いたメモも根拠にして答え直す。
  const reAskThread = (group) => {
    if (busy) return;
    const q = String(group.find((m) => m.role === 'user')?.content || '').trim();
    if (!q) return;
    clearConversation();
    setScope(threadScopeOf(group));
    setView('chat');
    setInput(q);
    track('brain_reask', {});
    focusOnReAskRef.current = true;
  };
  const focusOnReAskRef = useRef(false);
  useLayoutEffect(() => {
    if (!focusOnReAskRef.current || view !== 'chat') return;
    focusOnReAskRef.current = false;
    try { inputRef.current?.focus({ preventScroll: true }); } catch { /* ignore */ }
  }, [view, input]);
  // 相談例から開いたときは、会話を並べた描画のあとで送る（その会話の続きとして・threadBlock に入る）。
  const sendOnResumeRef = useRef(null);
  useEffect(() => {
    const pending = sendOnResumeRef.current;
    if (!pending || view !== 'chat' || !resumeThread) return;
    sendOnResumeRef.current = null;
    ask(pending.q, pending.bookIds ? { bookIds: pending.bookIds } : {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resumeThread, view]);
  useLayoutEffect(() => {
    if (!focusOnResumeRef.current || view !== 'chat' || !resumeThread) return;
    focusOnResumeRef.current = false;
    try { inputRef.current?.focus({ preventScroll: true }); } catch { /* ignore */ }
  }, [resumeThread, view]);

  // 「💬 続けて質問する」: プロンプトだけ閉じる。次の AI 回答までは再表示しない。
  const handleContinue = () => {
    setPromptDismissed(true);
  };

  const regenerate = async () => {
    // Find the last user message; resend it.
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'user' && !isLocalMsg(messages[i])) {
        const q = messages[i].content;
        // 再試行前に、以前のエラー吹き出しを取り除く。エラー行は DB に保存されない
        // UI 上だけの行（err- id）なので消して安全。残すと再試行成功後も
        // 「生成できませんでした + 再試行」が新しい回答の上に居座り、もう一度
        // 押せば同じ質問の回答が二重生成されてしまう。
        setMessages((arr) => arr.filter((m) => !(m.role === 'assistant' && m.error)));
        // 既存の質問を answer し直すだけ — user 行は再 INSERT しない（重複防止）。
        await ask(q, { skipUserInsert: true, questionAt: messages[i].createdAt });
        return;
      }
    }
  };

  // 過去の相談の「もう一度」: 会話の画面に移ってから答え直す（過去の相談の画面のまま、入力欄の無いところへ答えを書いていた・2026-11-26）。
  const retryFromHistory = () => {
    // 答え直す相談が会話の境界より前（「新しい相談をはじめる」の前に失敗した相談）なら、その相談から会話に出す。
    const lastQ = [...messages].reverse().find((m) => m.role === 'user' && !isLocalMsg(m));
    if (lastQ?.createdAt && clearedAt && lastQ.createdAt <= clearedAt) {
      const cut = new Date(Date.parse(lastQ.createdAt) - 1).toISOString();
      setClearedAt(cut);
      rememberSession(user?.id, { clearedAt: cut });
    }
    setView('chat');
    regenerate();
  };

  // 📚 本ごとの答えの「この本にくわしく聞く」: 相談相手をその 1 冊に絞り、同じ相談を
  // その本の視点で聞き直す（答え方は「まとめて」＝1 冊の本の答え）。
  const askAboutBook = (bookId, title, question) => {
    if (!bookId || busy) return;
    const q0 = String(question || '').replace(/\s+/g, ' ').trim();
    const base = q0.length > 50 ? `${q0.slice(0, 50)}…` : q0;
    const q = base ? `「${base}」について、『${title}』の視点でくわしく教えて` : `『${title}』の視点で、くわしく教えて`;
    setView('chat');
    setScope([bookId]);
    track('brain_perbook_drill', {});
    ask(q, { bookIds: [bookId], mode: 'fused' });
  };

  const clearHistory = async () => {
    const ok = await confirm({
      title: 'これまでの相談をすべて削除しますか？',
      message: '元に戻せません。',
      confirmLabel: '削除する',
      cancelLabel: 'キャンセル',
      danger: true,
    });
    if (!ok) return;
    try {
      // supabase-js は失敗を throw せず { error } で返す。チェックしないと
      // 削除に失敗しても「クリアしました」と偽の成功表示になる。
      const { error } = await supabase.from('chat_messages').delete().eq('user_id', user.id);
      if (error) throw error;
      setMessages([]);
      toast.success('過去の相談をすべて削除しました。');
    } catch (e) {
      toast.error(toMessage(e, '過去の相談を削除できませんでした。'));
    }
  };

  // chat view では clearedAt 以降のメッセージだけ表示する。history view は
  // 全件表示のままで OK (DB は削除していない)。
  const resumeIdSet = useMemo(() => new Set(resumeThread?.ids || []), [resumeThread]);
  const visibleMessages = useMemo(() => (clearedAt
    ? messages.filter((m) => isLocalMsg(m) || (m.createdAt || '') > clearedAt || resumeIdSet.has(m.id))
    : messages), [clearedAt, messages, resumeIdSet]);
  // メモが答える相談の「AI に答えてもらう（プラン）」は、この会話でいちばん最初のメモの答えにだけ（毎回すすめない）。
  //   見つからなかった答えには出さない（AI もメモが無ければ答えられないので）。
  //   今月のトークンを使い切っている間は、いちばん新しい答えの下に 1 つだけ（続けて相談すると、上の答えの下に残ったまま
  //   画面の外へ流れ、プランへの道が見えなくなっていた・2026-10-10）。見つからなかった答えのときは、その下に案内カード（下の FreeUsedCard）。
  const lastIsMemoAnswer = !!visibleMessages[visibleMessages.length - 1]?.memoAnswer;
  const lastMemoAnswer = lastIsMemoAnswer ? visibleMessages[visibleMessages.length - 1].memoAnswer : null;
  const lastMemoFound = !!(lastMemoAnswer && lastMemoAnswer.status === 'ready' && lastMemoAnswer.groups?.length > 0);
  const firstMemoAnswerId = freeUsedUp
    ? (lastMemoFound ? visibleMessages[visibleMessages.length - 1].id : null)
    : (visibleMessages.find((m) => m.memoAnswer && m.memoAnswer.status === 'ready' && m.memoAnswer.groups?.length > 0)?.id || null);
  // 続きの相談を持ってきたときは、空の画面（相談例）を出さない（会話はその相談から始まる）。
  const isEmpty = visibleMessages.length === 0 && !carry;
  const lastIsAssistant = visibleMessages.length > 0 && visibleMessages[visibleMessages.length - 1].role === 'assistant';
  // 最後の答えの下の文字ボタンの行（別の角度で答えて・新しい相談をはじめる）を出しているか。
  // メモが答える相談の読み込み中は出さない（答えより先に次の操作が並ばないように）。
  const answerRowShown = lastIsAssistant && !busy && visibleMessages.some((m) => m.role === 'user')
    && visibleMessages[visibleMessages.length - 1]?.memoAnswer?.status !== 'loading';
  // 💬 深掘りの会話（2026-09-30）: 書き終えた答えがある会話＝次の相談はその続き（入力欄のプレースホルダーを変える）。
  const threadActive = selectThreadTurns(visibleMessages, { max: 1, carry }).length > 0;
  // 深掘りのチップ（入力欄の上）: 最後の答えを書き終えたときだけ（書いている間・失敗・案内・関係するメモが無かった答え・
  // トークンを使い切ったとき・入力欄に書いている間は出さない）。
  const lastVisible = visibleMessages[visibleMessages.length - 1];
  const booksWithMemos = useMemo(() => {
    const ids = new Set(memoBookIds || []);
    return (books || []).filter((b) => (ids.has(b.id) || hasSummaryMemo(b)) && (scopeIds.length === 0 || scopeIds.includes(b.id))).length;
  }, [books, memoBookIds, scopeIds]);
  // 「次に聞く」は入力欄の上のこの 1 行にまとめる（2026-09-30 ui-critic: 答えの下の「別の角度で答えて」と 2 か所に割れていた）。
  // 本を探す問いに自分のメモから答えた（AI なし・lookupFromMemos）あとも、AI の答えと同じチップを出す。
  const lastLocalLookup = !!(lastVisible?.memoAnswer?.lookup && lastVisible.memoAnswer.status === 'ready');
  // 書き終えた答えのあと（入力欄の状態を除く）。プレースホルダー（「返事を書く…」）はこちらで決める＝カーソルを置いても変わらない。
  // チップの行を出すのは、そのうえで入力欄にカーソルも文字も無いとき（composerChrome・2026-10-08）。
  const chrome = composerChrome({ focused: inputFocused && touchUi && nativeKb !== false, text: input });
  const answerReady = !busy && !outOfTokens && !freeUsedUp
    && visibleMessages.length >= 2 && visibleMessages[visibleMessages.length - 2]?.role === 'user'
    && lastVisible?.role === 'assistant' && !lastVisible.streaming && !lastVisible.error && !lastVisible.notice && (!lastVisible.memoAnswer || lastLocalLookup) && !isNoInfoAnswer(lastVisible);
  // 🏁 行動を決めて「行動に追加」したら、会話が一区切り＝チップは出さず「新しい相談をはじめる」（主ボタン）だけ（2026-10-08）。
  //   過去の相談・「この続きを相談する」で開き直した答えも、前に行動に追加していれば同じ扱い（2026-10-09・二重に足さない）。
  const lastActionAdded = !!lastVisible && (addedActionIds.includes(lastVisible.id)
    || (lastVisible.role === 'assistant' && !lastVisible.streaming && answerActionAddedBefore(lastVisible, precedingQuestion(visibleMessages, visibleMessages.length - 1), allActions)));
  // この会話の最初の問い（「この悩みに合う本を AI 選書で探す」の下書き）。
  const consultFirstQuestion = lastActionAdded
    ? String(visibleMessages.find((m) => m.role === 'user' && String(m.content || '').trim())?.content || '').trim()
    : '';
  // 🔁 この相談からロードマップを見直す（2026-11-15 オーナー「相談でも、気づいていない課題が見つかったら更新」）。
  //   ロードマップのある目標があるときだけ・答えが出たあと。送るのはこの会話の問いと答え（参照の印は外す）。
  const { goals: myGoals, roadmaps: myRoadmaps } = useGoals();
  const canReflect = !!onOpenGoals && roadmapHorizons(myGoals, myRoadmaps).length > 0;
  const [reflectSource, setReflectSource] = useState(null);
  const openReflect = () => {
    const turns = visibleMessages
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && !m.memoAnswer && !m.error && !m.notice)
      .slice(-6)
      .map((m) => `${m.role === 'user' ? '相談' : '答え'}: ${String(m.content || '').replace(/REFS_START[\s\S]*?REFS_END/g, '').replace(/🧵[^\n]*/g, '').trim().slice(0, 500)}`);
    track('roadmap_reflect_open', { from: 'consult' });
    setReflectSource({ kind: 'consult', text: turns.join('\n') });
  };
  // 行動に追加した直後、「新しい相談をはじめる」が入力欄の下に隠れていたら、会話の欄だけを送って見せる（2026-10-12 点検）。
  const newConsultBtnRef = useRef(null);
  const findBooksBtnRef = useRef(null);
  useEffect(() => {
    if (!lastActionAdded) return undefined;
    const id = requestAnimationFrame(() => {
      const el = chatScrollRef.current;
      // 下に「この悩みに合う本を AI 選書で探す」があれば、それまで見せる。
      const btn = findBooksBtnRef.current || newConsultBtnRef.current;
      if (!el || !btn) return;
      const gap = parseFloat(getComputedStyle(el).getPropertyValue('--space-4')) || 16;
      const c = el.getBoundingClientRect();
      let over = btn.getBoundingClientRect().bottom + gap - c.bottom;
      if (over <= 0) return;
      // 送ると答えの名前の行（data-turn の上端）が欄の上で半分切れるときは、名前の行の上端までで止める。
      // そこで主ボタン「新しい相談をはじめる」が見えていれば十分（下の文字ボタンは少し送れば見える・2026-11-23 ui-critic 第 3 回）。
      const turns = el.querySelectorAll('[data-turn]');
      const turn = turns[turns.length - 1];
      const primary = newConsultBtnRef.current;
      if (turn && primary) {
        const toTurn = turn.getBoundingClientRect().top - c.top - gap;
        if (toTurn >= 0 && toTurn < over && primary.getBoundingClientRect().bottom - toTurn + gap <= c.bottom) over = toTurn;
      }
      // 「行動に追加しました（期限は明日）見る・元に戻す」の箱は、上の端から出さない（下の AI 選書の文字ボタンを見せるより先・
      //   押し間違えたときの「元に戻す」が上の行の下に隠れていた・2026-11-27 点検）。
      const steps = el.querySelectorAll('[data-next-step]');
      const step = steps[steps.length - 1];
      if (step) {
        const toStep = step.getBoundingClientRect().top - c.top - gap;
        if (toStep < over) over = Math.max(0, toStep);
      }
      if (over > 0) el.scrollTo({ top: el.scrollTop + over, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    });
    return () => cancelAnimationFrame(id);
  }, [lastActionAdded]);
  // 🌱 メモが 0 件の人の答えのあと（2026-10-09）: 見方・返事のチップや「ここで答えと行動を」を並べても、根拠のメモが無いので
  //   続けても同じ答えにしかならない。代わりに主ボタン「読んだ本の一文をメモする」（初日クイックスタート）だけ。
  const noMemosYet = !!onQuickstart && memoStatsLoaded && !memoStatsFailed
    && (memoStats.cards + memoStats.personal + (memoStats.summaryBooks || 0)) === 0;
  const answerDone = answerReady && (lastLocalLookup || isCompletedAnswer(lastVisible));
  // 🎯 最後の答えで行動が決まったか（行動の箱がある答え）。
  const lastHasAction = answerDone && !lastLocalLookup && (() => {
    const p = parseAnswer(lastVisible.content);
    return p ? isActionAnswer(p) : !!extractActionLine(lastVisible.content);
  })();
  // 🌱 はじめての相談（2026-10-10 第 9 回 総点検）: いま見ている会話が、この人のはじめての相談（記録にある相談がすべてこの会話の中・
  //   はじめの相談がこの会話のはじめ）。その回で行動が出たら「行動に追加」を主ボタンにし、続けて聞くチップは追加するまで出さない
  //   （次にすることを 1 つに）。追加したら今までどおり「新しい相談をはじめる」。
  const firstConsultThread = useMemo(() => {
    const real = messages.filter((m) => m && m.role === 'user' && !isLocalMsg(m) && !/^(err|streaming|bg-wait)-/.test(String(m.id)));
    if (real.length === 0) return false;
    const visibleIds = new Set(visibleMessages.map((m) => m && m.id));
    if (!real.every((m) => visibleIds.has(m.id))) return false;
    return threadRootOf(visibleMessages, null) === real[0].id;
  }, [messages, visibleMessages]);
  const firstActionPending = firstConsultThread && lastHasAction && !lastActionAdded;
  const chipRowBase = answerReady && chrome.chips && !lastActionAdded && !noMemosYet && !firstActionPending;
  const showFollowups = answerDone && chrome.chips && !lastActionAdded && !noMemosYet && !firstActionPending;
  // いま送った文と同じチップは出さない（「もっと具体的に」のあとにまた「もっと具体的に」を並べない）。
  const lastAsked = visibleMessages[visibleMessages.length - 2]?.content || '';
  // 🔭 見方のチップ（2026-10-08 ui-critic）: いまの区切りで使った見方は出さない・仕事の言葉の見方は仕事の相談のときだけ。
  const convTurns = answerDone ? selectThreadTurns(visibleMessages, { max: 50, carry }) : [];
  const lensesUsed = usedLenses(convTurns);
  const workConsult = answerDone && isWorkConsult({
    texts: convTurns.map((t) => t.question).filter((q) => !lensOf(q)),
    books: scopeIds.length > 0 ? (books || []).filter((b) => scopeIds.includes(b.id)) : [],
  });
  // 見方を変えた答えのあと、答えの下に「「ここで答えと行動を」で…」の 1 行（進み具合の行と同じ見た目）。
  const lensNextShown = answerDone && !!lensOf(lastAsked) && !answerAsks(lastVisible.content) && !extractActionLine(lastVisible.content);
  // 🎯 行動は会話で決める（2026-09-30）: 最後の答えが問いで終わっていれば、その候補（返事）→「行動を決める」。
  //   行動を決めた答えのあとは、これまでの深掘りのチップ。次にすることは入力欄の上のこの 1 行だけ（lib/consultHelpers.js）。
  const lastParsed = answerDone ? parseAnswer(lastVisible.content) : null;
  const lastAsksBack = !!lastParsed?.question;
  // 答えへの操作の行（気づきを書き残す・共有）を出すか。
  const answerToolsShown = answerDone && lastIsAssistant && !busy && !lastIsMemoAnswer && !isNoInfoAnswer(lastVisible);
  const shareLastAnswer = async () => {
    track('consult_share', { action: 'open' });
    const v = lastVisible ? (lastVisible.voice || decodeVoice(lastVisible.refs)) : null;
    const msg = consultShareMessage({ conclusion: lastParsed?.conclusion, action: lastParsed?.action, voice: !!v }, isAppStoreLive ? storeLinkFor('share_consult') : `${SITE_URL}/lp`);
    if (!msg || await shareReferral(msg)) return;
    try {
      await navigator.clipboard?.writeText(msg);
      toast.success('答えをコピーしました。');
    } catch {
      toast.error('コピーできませんでした。もう一度押してください。');
    }
  };
  // 🔎 最後の相談が本を探す問いなら、そのあとのチップは「いまにどう活かす？」「ほかにも書いてた？」だけ（2026-09-30）。
  const lastLookup = answerDone && isBookLookup(lastAsked);
  const lookupFound = lastLookup
    ? (lastLocalLookup ? lastVisible.memoAnswer.groups.length : decodeQuoteRefs(lastVisible.refs || []).filter((c) => c.k === 'r' && c.s === 'ok').length || (lastVisible.refs || []).filter((r) => !isMetaRef(r)).length)
    : 0;
  const followups = showFollowups
    ? nextStepChips({ replies: lastParsed?.replies || [], hasAction: lastParsed ? isActionAnswer(lastParsed) : !!extractActionLine(lastVisible.content), booksWithMemos, lastAsked, lookup: lastLookup, term: lastLookup ? lookupTerm(lastAsked) : '', found: lookupFound, work: workConsult, used: lensesUsed })
    : [];
  // 同じ相談にもう一度答える（別の角度で／止めた・途中までの答えは「もう一度答えて」）。チップの行の最後に置く。
  // 問いに答えている間（返事の候補がある）は出さない＝チップは「候補＋行動を決める」だけ（2026-09-30 ui-critic）。
  // 途中で止めた答え（「— ここで止めました」で終わる）も「もう一度答えて」（SPEC §3・角度を変えたいのではなく続きが欲しい・2026-10-04）。
  const stoppedAnswer = !!lastVisible && (isStoppedText(lastVisible.content) || /— ここで(?:止め|中止し)ました\s*$/.test(String(lastVisible.content || '')));
  // 🏁 いまどこにいるか（2026-10-08）: 最後の答えが聞き返しなら、その下に「あと 1 つ聞いたら…」「次で…」の 1 行。
  //   見方を変えた答え（🔭 lensOf）の「続けますか？」は聞き返しではないので出さない。
  const askProgress = answerDone && !noMemosYet && !lastLookup && !lensOf(lastAsked) && answerAsks(lastVisible.content)
    // 残りが答え 1 回ぶんなら、次は聞き返さずにまとめる（shouldDecide の lastAnswer と同じ判断）。
    ? (isLastAnswer({ freeMode, plan, tokensRemaining, purchasedTokens }) ? '次の返事で、答えと行動をまとめます' : askProgressText(countAsks(selectThreadTurns(visibleMessages, { max: 3, carry })), askLimitFor({ freeMode })))
    : '';
  // 「別の角度で答えて」は見方を変える 3 つのチップ（🔭 lensChips）に置き換えた（2026-10-08）。止めた・途中までの答えの「もう一度答えて」だけ残す。
  const regenLabel = !chipRowBase || isBookLookup(lastAsked) || !stoppedAnswer ? '' : 'もう一度答えて';
  // 進み具合の 1 行を出す答え（最後の答え）の id。問いの箱の中のいちばん下に出す（送った直後の 1 画面で見える・2026-10-08）。
  const askProgressFor = askProgress && answerRowShown ? lastVisible.id : null;
  // 入力欄を押したとき、問いの箱（返事を書く相手）を上に合わせて見せるか（keepAnswerEnd）。
  lastAsksRef.current = !!(answerDone && !lastLookup && answerAsks(lastVisible.content));

  // 過去の相談: 相談（user）とそれに続く答えを 1 組にして、新しい組から並べる。
  //   🧵 続きを相談した会話は 1 つにまとめる（答えの目印＝lib/consultThreads.js・2026-10-08）。新しく話した相談から。
  const historyGroups = useMemo(
    // メモが答える相談は過去の相談に入れない（AI の答えではないので）。答えの無い相談（失敗して送り直さなかった）も出さない。
    () => groupConsults(messages, { skip: isLocalMsg, answeredOnly: true }),
    [messages],
  );
  // 🌿 過去の相談のあとに増えた自分のメモの数（「いまのメモで、もう一度相談する」に添える・2026-10-21）。
  //   過去の相談を開いたときに 1 回だけ全メモの作成日時を読む（検索・つながるメモと同じ控え）。読めなければ出さない。
  const [memoTimes, setMemoTimes] = useState(null);
  useEffect(() => {
    if (view !== 'history' || !user?.id || memoTimes) return undefined;
    let alive = true;
    loadAllMemoRows(user.id).then((r) => {
      if (!alive) return;
      const times = (r?.rows || []).map((m) => Date.parse(m.created_at || '')).filter(Number.isFinite).sort((a, b) => a - b);
      setMemoTimes(times);
    }).catch(() => { if (alive) setMemoTimes([]); });
    return () => { alive = false; };
  }, [view, user?.id, memoTimes]);
  const memosSince = (group) => {
    if (!memoTimes || memoTimes.length === 0) return 0;
    const t = Date.parse(group[group.length - 1]?.createdAt || group[0]?.createdAt || '');
    if (!Number.isFinite(t)) return 0;
    let lo = 0; let hi = memoTimes.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (memoTimes[mid] > t) hi = mid; else lo = mid + 1; }
    return memoTimes.length - lo;
  };
  // 空の画面の出し分けはメモ（カード式＋学び＋この本のまとめ）の件数で決める（SPEC §3）。メモ＝カード式＋まとめ式
  // （GLOSSARY）なので、読書メーター等の感想を「この本のまとめ」に取り込んだだけの人も相談できる（2026-09-29 オーナー裁定）。
  // 読書計画だけの人は「読んだ本の一文をメモする」へ（相談例の「最近のメモから…」が空振りしないように）。
  const ownMemoTotal = memoStats.cards + memoStats.personal + (memoStats.summaryBooks || 0);
  // 🌱 読んだ本の紹介の先取りは 2026-11-15 にやめた（相談の補足に使わない＝ai.js の EARLY_SHELF_ON）
  ownMemoTotalRef.current = memoStatsLoaded ? ownMemoTotal : -1;
  // 📊 memos_reached_10（lib/firstDay.js）: 10 件より少ないのを見たあとで 10 件以上になったら 1 回だけ（ホームと同じ印）。
  useEffect(() => {
    if (memoStatsLoaded && !memoStatsFailed && takeMemosReached(ownMemoTotal)) track('memos_reached_10', { memos: ownMemoTotal, where: 'consult' });
  }, [memoStatsLoaded, memoStatsFailed, ownMemoTotal]);
  // 🌱 「あと N 件で相談相手が育ちます」（メモ 1〜9 件・10 件で消える＝7 日間無料の案内と重ならない）。
  //   相談相手を絞っていても出す。数は自分のメモの全件（育つのはすべてのメモ・2026-10-02 オーナー判断）。
  //   絞っているときは上の行が絞った本のメモの件数なので「メモ全体で、あと N 件…」と言う（2026-10-02）。
  const growthLine = memoStatsLoaded && !memoStatsFailed ? growthMeterText(ownMemoTotal, { overall: scopeIds.length > 0 }) : null;
  // 上部の「〜件から答えます」の数がまだ分からない（数えている途中）。
  const headCountPending = scopeIds.length > 0 ? scopeCountPending : (!!user && isSupabaseConfigured && !memoStatsLoaded);
  // 答え方（まとめて / 本ごとに）は、並べる本が無い 1 冊のときと、メモがまだ無いとき（答える材料が無い）は出さない。
  // 数え終わるまでは出しておく（メモのある大多数の人で、読み込み後にチップが増えて跳ねないように）。
  // メモが答える相談（無料のトークンを使い切った）では答え方は効かないので出さない（2026-10-01 ui-critic）。
  const modeApplies = !memoOnly && scopeIds.length !== 1 && (!memoStatsLoaded || ownMemoTotal > 0 || memoStatsFailed);
  // 🪙 無料プランの使う量の目安は、チップの行の上に 1 回だけ（13/--text-2・2026-10-09）。
  //   上の行（会話の先頭）に「今月の残り…」が出ているときは出さない（量の話を 2 か所にしない・2026-10-09 ui-critic）。
  const chipCostLine = freeMode && tokensRemaining == null && (followups.length > 0 || regenLabel) ? (
    <p style={{ margin: 0, fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5 }}>
      1 回 約 {answerMode === 'perbook' && modeApplies ? TOKEN_COSTS.consultPerBook : TOKEN_COSTS.consult} トークン
    </p>
  ) : null;
  // 🌱 相談相手が育ってきました（lib/trialNudge.js・2026-09-28）: 無料プランで自分のメモが 10 件たまったら、
  //    会話の場所のいちばん上に 1 回だけ、7 日間無料（使えないと分かれば「プランを見る」）をすすめる。
  //    閉じる・押すで二度と出さない。お試しモードでは ?demo=freegrown のときだけ出す（ほかの撮影を変えない）。
  const [nudgeDone, setNudgeDone] = useState(() => isTrialNudgeDone() || (isDemo && demoScenario !== 'freegrown'));
  // 🧪 見せる組の人は、はじめての相談を送るまで ③ を出さない（当日の案内は答えのあとの 1 行だけ）。
  //   答えのあとの 1 行を出した画面でも出さない（同じ日に 2 つすすめない・lib/firstAnswerTrial.js）。
  const consultedEver = messages.some((m) => m.role === 'user' && !isLocalMsg(m));
  const careShown = visibleMessages.some((m) => m.role === 'user' && needsCareLine(m.content));
  const nudgeWanted = view === 'chat' && historyLoaded && !busy && !firstTrialSeen
    && !holdGrownNudge({ group: trialAbGroup, consulted: consultedEver }) && shouldShowTrialNudge({
    plan,
    memoCount: memoStatsLoaded ? ownMemoTotal : null,
    done: nudgeDone,
    freeUsedUp,
    empty: isEmpty && !(scopeIds.length > 0 && scopeMemoCount === 0),
  });
  // 無料期間の名前（「7 日間無料」）。'' ＝約束しない文にする。null ＝確かめている途中（まだ出さない＝文が入れ替わらない）。
  const [trialOffer, setTrialOffer] = useState(null);
  // 無料期間のあるプラン（'both' | 'annual' | 'monthly'）。創業メンバー価格のあいだは 'monthly'（年額は 1 年目 ¥9,800）。
  const [trialOfferPlan, setTrialOfferPlan] = useState('both');
  useEffect(() => {
    if (!nudgeWanted || trialOffer !== null) return undefined;
    if (hadPlan) { setTrialOffer(''); return undefined; } // 前に契約していた＝無料期間はもう使えない
    if (isDemo) {
      // お試しモード: 使える人として撮る（&trial=off で「使えない人」の文）。
      //   &founding=on|store で、創業メンバー価格のあいだ（7 日間無料は月額だけ）の文。
      const sp = new URLSearchParams(window.location.search);
      const t = sp.get('trial');
      if (['on', 'store'].includes(sp.get('founding'))) setTrialOfferPlan('monthly');
      setTrialOffer(t === 'off' ? '' : normalizeTrialLabel(t || '7日間無料'));
      return undefined;
    }
    let alive = true;
    getIntroOffer(user?.id)
      .then((r) => {
        if (!alive) return;
        if (r.plan) setTrialOfferPlan(r.plan);
        setTrialOffer(r.status === 'eligible' ? normalizeTrialLabel(r.label) : '');
      })
      .catch(() => { if (alive) setTrialOffer(''); });
    return () => { alive = false; };
  }, [nudgeWanted, trialOffer, hadPlan, user?.id]);
  const showNudge = nudgeWanted && trialOffer !== null;
  // 🎁 無料のトークンを使い切ったときの案内（FreeUsedCard）のボタン: 7 日間無料を使える人には「7 日間無料で試す」、
  //   使えない・分からない・月額だけに無料期間があるとき（創業メンバー価格のあいだ）は「プランを見る」（2026-10-10）。
  const [freeUsedOffer, setFreeUsedOffer] = useState('');
  useEffect(() => {
    if (!freeUsedUp || hadPlan) { setFreeUsedOffer(''); return undefined; }
    if (isDemo) {
      const sp = new URLSearchParams(window.location.search);
      const t = sp.get('trial');
      setFreeUsedOffer(t === 'off' ? '' : normalizeTrialLabel(t || '7日間無料'));
      return undefined;
    }
    let alive = true;
    getIntroOffer(user?.id)
      // 創業メンバー価格のあいだ（7 日間無料は月額だけ）も出す（有料プランの画面が月額を選んで開く・2026-10-20）。
      .then((r) => { if (alive) setFreeUsedOffer(r.status === 'eligible' ? normalizeTrialLabel(r.label) : ''); })
      .catch(() => { if (alive) setFreeUsedOffer(''); });
    return () => { alive = false; };
  }, [freeUsedUp, hadPlan, user?.id]);
  const freeUsedCta = freeUsedOffer ? `${freeUsedOffer}で試す` : 'プランを見る';
  const nudgeSeenRef = useRef(false);
  useEffect(() => {
    if (!showNudge || nudgeSeenRef.current) return;
    nudgeSeenRef.current = true;
    track('trial_nudge', { action: 'shown', offer: trialOffer ? 'trial' : 'plan' });
  }, [showNudge, trialOffer]);
  const closeNudge = (action) => {
    markTrialNudgeDone();
    setNudgeDone(true);
    track('trial_nudge', { action, offer: trialOffer ? 'trial' : 'plan' });
  };
  // 🧪 はじめての相談の答えのあとの 7 日間無料（lib/firstAnswerTrial.js）。
  //   無料期間の名前（「7 日間無料」）を前もって確かめておく（答えが出きったときにすぐ決められるように）。'' ＝使えない・分からない。
  //   両方の組で確かめる（見せない組も「出せる条件がそろった」を数える＝比べる母数）。
  const [firstTrialOffer, setFirstTrialOffer] = useState(null);
  const firstTrialDone = isFirstAnswerTrialDone(user);
  useEffect(() => {
    if (!trialAbGroup || plan !== 'free' || firstTrialOffer !== null || firstTrialDone) return undefined;
    if (hadPlan) { setFirstTrialOffer(''); return undefined; }
    if (isDemo) {
      const t = new URLSearchParams(window.location.search).get('trial');
      setFirstTrialOffer(t === 'off' ? '' : normalizeTrialLabel(t || '7日間無料'));
      return undefined;
    }
    let alive = true;
    getIntroOffer(user?.id)
      .then((r) => { if (alive) setFirstTrialOffer(r.status === 'eligible' ? normalizeTrialLabel(r.label) : ''); })
      .catch(() => { if (alive) setFirstTrialOffer(''); });
    return () => { alive = false; };
  }, [trialAbGroup, plan, hadPlan, firstTrialOffer, firstTrialDone, user?.id]);
  firstTrialRef.current = { group: trialAbGroup, plan, hadPlan, offer: firstTrialOffer || '',
    // ③ を閉じた・押した（端末の印）か、この画面で ③ を見た。お試しモードの ③ を隠す決まり（nudgeDone）とは別に、本当の印で見る。
    otherNudge: isTrialNudgeDone() || nudgeSeenRef.current };
  // はじめての相談の会話の中か（はじめの答えで立て、「新しい相談をはじめる」で下ろす）。
  const firstThreadRef = useRef(false);
  const offerFirstTrialAfter = (answer) => {
    const st = firstTrialRef.current;
    if (!st.group || !isFirstAnswerTrialMoment(answer)) return;
    if (!canOfferFirstAnswerTrial({ ...st, done: isFirstAnswerTrialDone(user) })) return;
    track('first_answer_trial', { action: 'eligible', group: st.group });
    if (st.group !== 'show') return;
    markFirstAnswerTrialDone('shown');
    setFirstTrialSeen(true);
    setFirstTrialId(answer.id);
    // shown は、カードが実際に画面に入ったときに数える（FirstAnswerTrialCard の onSeen・実験の母数）。
  };
  const firstTrialSeenRef = useRef(false);
  const onFirstTrialSeen = useCallback(() => {
    if (firstTrialSeenRef.current) return;
    firstTrialSeenRef.current = true;
    track('first_answer_trial', { action: 'shown', group: 'show' });
  }, []);
  const closeFirstTrial = (action) => {
    markFirstAnswerTrialDone(action);
    setFirstTrialId(null);
    track('first_answer_trial', { action, group: 'show' });
  };
  // はじめての相談の 7 日間無料の 1 行を、最後の答えのすぐ下（文字ボタンの行の前）に出しているか。
  // 無料のトークンを使い切ったら出さない（下の使い切りのカードが 7 日間無料を案内する＝同じ案内を 2 つ並べない）。
  const firstTrialAtEnd = !!(answerRowShown && !freeUsedUp && firstTrialId && firstTrialId === visibleMessages[visibleMessages.length - 1]?.id);
  const firstTrialCard = (style) => (
    <FirstAnswerTrialCard
      onSeen={onFirstTrialSeen}
      text={firstAnswerTrialText(firstTrialOffer || '')}
      onOpen={() => { closeFirstTrial('tap'); openPaywall('first_answer'); }}
      onDismiss={() => closeFirstTrial('dismiss')}
      style={style}
    />
  );
  const [moreMenu, setMoreMenu] = useState(null); // { x, y }
  // 💬 数冊の本から答えたときの「相手」の一覧（名前の行・アイコンを押したとき）。
  const [partnerSheet, setPartnerSheet] = useState(null);
  // いまの相談相手のアイコン（上部の行・送る前から誰に相談するか分かるように）。
  const scopePartner = useMemo(() => partnerFromScope({ scopeIds, books, memoBookIds }), [scopeIds, books, memoBookIds]);
  const [historyMenu, setHistoryMenu] = useState(null); // 過去の相談の「…」{ x, y }
  const viewTitle = { learning: '学びを書く', history: '過去の相談', knowledge: '根拠にできる情報' }[view];
  // 中身を下へ送ったか（上部の行の下に線を出す）。画面を切り替えたら戻す。
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => { setScrolled(false); }, [view]);
  // 会話を下へ送ったかを App に伝える（上の「相談｜AI 選書」の行の下に線を出す・iOS の固定した行と同じ・2026-10-16 第 4 回）。
  useEffect(() => { onScrolledChange?.(view === 'chat' && scrolled); }, [view, scrolled, onScrolledChange]);
  useEffect(() => () => onScrolledChange?.(false), [onScrolledChange]);
  // 会話が始まったら画面を広く使う（上の行を畳み、読み進めている間は下のタブも隠す・2026-11-15）。
  //   数えるのは画面に出ている会話だけ（過去の相談は読み込んでも「新しい相談」の画面では隠れている＝相談例だけの短い画面で
  //   上の行と下のタブが畳まれ、勢いよく送ると箱の高さが変わってガタついていた・2026-11-26 オーナー）。
  const onImmersiveScroll = useChatImmersive(view === 'chat' && visibleMessages.length > 0);
  const onBodyScroll = (e) => {
    const top = e.currentTarget.scrollTop;
    onImmersiveScroll(e.currentTarget);
    if (view === 'chat') rememberSession(user?.id, { scrollTop: top });
    const s = top > 0;
    if (s !== scrolled) setScrolled(s);
  };
  // 戻ってきたときは、会話を読んでいた位置から続ける。
  const resumedScrollRef = useRef(resumed?.scrollTop || 0);
  useEffect(() => {
    const top = resumedScrollRef.current;
    const el = chatScrollRef.current;
    if (top > 0 && el) el.scrollTop = top;
  }, []);

  // 会話の上の操作（過去の相談・その他）。App のサブタブの行の右端へ出す（barSlot）。
  const barButtons = (
    <>
      {/* 🕒 は AI 選書のタブと同じく右端（タブを替えても 🕒 が横へ跳ばない・2026-12-02 ui-critic）。「…」はその左。 */}
      <button
        type="button"
        // 右端の補正は置き場（App の .sub-tabs__actions）が持つので、ここでは付けない（二重に引くと ？・⚙️ より右へずれた）。
        style={iconBtn}
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setMoreMenu({ x: r.right - 8, y: r.bottom + 4 }); }}
        aria-label="その他の操作"
        title="その他"
      >
        <MoreHorizontal size={22} aria-hidden="true" />
      </button>
      <button type="button" style={iconBtn} onClick={() => setView('history')} aria-label="過去の相談を見る" title="過去の相談">
        <History size={22} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </>
  );
  // 「あなたのメモ N 件から答えます」＋残りのトークン。会話の先頭の 1 行（スクロールで一緒に流れる・2026-10-01）。
  const statusLine = (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-1)', marginBottom: isEmpty ? 'var(--space-6)' : 'var(--space-4)' }}>
      {/* 💬 いまの相談相手のアイコン（24・1 行目の高さの中央・2026-09-30）。飾りなので読み上げない（文は右の 1 行）。 */}
      {/* 件数を数えている間は丸い骨組み（本の無い印＝Library を一瞬出さない・2026-12-02 ui-critic） */}
      {headCountPending
        ? <SkeletonBlock width={24} height={24} radius="50%" style={{ flexShrink: 0, alignSelf: 'flex-start', marginTop: 'calc((var(--text-sub) * 1.5 - 24px) / 2)', marginRight: 'var(--space-1)' }} />
        : <PartnerAvatar partner={scopePartner} size={AVATAR_SIZE_SMALL} style={{ alignSelf: 'flex-start', marginTop: 'calc((var(--text-sub) * 1.5 - 24px) / 2)', marginRight: 'var(--space-1)' }} />}
      {/* 1 冊に絞ったとき（『書名』…）は 『 の字の幅を半分に（halt・答えの開き括弧と同じ・2026-11-23）。 */}
      <p style={{ flex: 1, minWidth: 0, margin: 0, fontSize: 'var(--text-sub)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'auto-phrase' }}>
        {/* 件数が分かるまでは、同じ 1 行ぶんの高さに文の形の SkeletonBlock（何もない空きにしない・読み上げない。
            「読んだ本のメモを根拠に答えます」→「あなたのメモ N 件から答えます」と入れ替わって見えていた・2026-09-30） */}
        {headCountPending
          // 文の形そのもの（同じ字を透明にして、行ごとに骨組みの地を敷く）＝文字を大きくして 2 行に割れても、読み終えて高さが変わらない（2026-12-02 ui-critic）
          ? <span aria-hidden="true" className="skeleton" style={{ color: 'transparent', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone', borderRadius: 'var(--radius-xs)' }}><span style={{ whiteSpace: 'nowrap' }}>あなたのメモ 00 件</span>{answerVerbNow}</span>
          : scopeIds.length > 0
          ? (scopeMemoCount === 0
            // メモが無いことは会話の場所で大きく伝えるので、上の行は相談相手の名前だけ（同じ文を 2 回出さない）。
            ? (scopeIds.length === 1
              ? <><span style={HALT}>『</span>{(books.find((b) => b.id === scopeIds[0]) || {}).title || 'この本'}』に相談します</>
              : <>選んだ <span style={{ whiteSpace: 'nowrap' }}>{scopeIds.length} 冊</span>に相談します</>)
            : scopeMemoCount != null
            ? (scopeIds.length === 1
              ? <><span style={HALT}>『</span>{(books.find((b) => b.id === scopeIds[0]) || {}).title || 'この本'}』の<span style={{ whiteSpace: 'nowrap' }}>メモ {scopeMemoCount} 件</span>{answerVerbNow}</>
              : <>選んだ <span style={{ whiteSpace: 'nowrap' }}>{scopeIds.length} 冊</span>の<span style={{ whiteSpace: 'nowrap' }}>メモ {scopeMemoCount} 件</span>{answerVerbNow}</>)
            : `選んだ本のメモ${answerVerbNow}`)
          // 件数は「メモ N 件」＝自分のメモ（カード式＋学び＋この本のまとめ）。ホームの相談カード・初日クイックスタート・
          // 振り返りの記録と同じ数え方・同じ言葉（2026-09-29）。0 件のときは件数を出さない（下の「まだメモがありません」と食い違わないように）。
          : (ownMemoTotal > 0 ? <><span style={{ whiteSpace: 'nowrap' }}>あなたのメモ {ownMemoTotal} 件</span>{answerVerbNow}</> : '読んだ本のメモを根拠に答えます')}
        {/* メモが 1〜9 件の間は、答えがメモとともに深くなることを一行で（点数・バッジにしない・2026-10-02）。 */}
        {!headCountPending && growthLine && (
          <span style={{ display: 'block', textIndent: 0, fontSize: 'var(--text-meta)', color: 'var(--text-2)', fontVariantNumeric: 'tabular-nums', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks(growthLine)}</span>
        )}
        {/* 残りのトークン（無料・有料は今月・無料期間は期間まるごと）。管理者・読めないときは出さない。
            使い切ったら出さない（「◯月1日に戻ります」の案内が答えの下にあるので「残り 0 トークン」は重ねない・2026-10-10 ui-critic）。 */}
        {/* 無料の AI の全体の予算が尽きている間は、残りの数を出さない（「残っているのに使えない」と見えないように・2026-11-26 ui-critic）。 */}
        {tokensRemaining != null && tokensRemaining + (purchasedTokens || 0) > 0 && !(freeMode && poolOut) && (
          // 🪙📊 押すと「トークンの使い方」のシート（残り・追加分・使い道・追加課金の動線・2026-10-11）。
          //   残りが枠の 20% 以下は --warning（押せることを › で示す・押せる高さは上下に広げて 44 に）。
          <button
            type="button"
            onClick={() => setUsageOpen(true)}
            aria-label={`トークンの使い方を開く（${plan === 'trial' ? '無料期間' : '今月'}の残り ${fmtTokens(tokensRemaining)} トークン）`}
            style={{
              display: 'block', textIndent: 0, textAlign: 'left',
              background: 'transparent', border: 'none', fontFamily: 'inherit', cursor: 'pointer',
              padding: 'var(--space-2) var(--space-2) var(--space-2) 0', margin: 'calc(-1 * var(--space-2)) 0',
              minHeight: 'var(--tap-min)', fontSize: 'var(--text-meta)', lineHeight: 1.5,
              color: tokensLow ? 'var(--warning)' : 'var(--text-3)',
            }}
          >
          <span style={{ display: 'block' }}>
            {/* 「無料期間の残り／110 トークン」と切らない（1 つのまとまり）。かっこは重ねない。 */}
            {/* 🪙 無料プランは「AI の答え 約 N 回」だけ。トークンの数は残り 20 以下のときだけ（設定の画面はいつも出す・2026-10-11）。 */}
            {/* 7 日間無料も同じく 1 行（2026-10-13 ui-critic: 無料期間だけ上の行が 2 行で題を押し下げていた）。 */}
            {/* プランの人も同じ（上の 3 行が見出しより目立っていた・2026-11-18 ui-critic）。トークンの数は残りが少ないときと、押して開くシートで。 */}
            {showFreeTokenCount(tokensRemaining + (purchasedTokens || 0)) && (
              <span style={{ display: 'block', whiteSpace: 'nowrap' }}>{plan === 'trial' ? '無料期間' : '今月'}の残り {fmtTokens(tokensRemaining)}{purchasedTokens > 0 ? <> ＋追加 {fmtTokens(purchasedTokens)}</> : null} トークン{!tokenAnswersShown && tokenChevron}</span>
            )}
            {/* 無料プラン・7 日間無料は「あと何回相談できるか」を添える（トークンだけでは量が分からない・2026-09-29）。追加分も数に入れる。 */}
            {/* 回数は次の行に置く（「・」でつなぐと 390 幅で途中から折り返して、どこで切れるかが毎回変わる・2026-09-30）。 */}
            {/* 数える単位は「AI の答え」（1 回 約 10 トークン・2026-10-09）。 */}
            {/* 🌱 無料プランのはじめの月は「（はじめの月）」を添える（数は言わない＝60 を 2 回言わない・2026-10-11）。 */}
            {/* 無料プランでトークンの数を出さないときは「AI の答えは今月あと約 N 回 ›」（何の数かを言う・2026-10-11 ui-critic・2026-10-13 に言い回しを直した＝「今月の残り AI の答え」は読みにくかった）。 */}
            {tokensRemaining != null && tokensRemaining + (purchasedTokens || 0) > 0 && <span style={{ display: 'block' }}>{/* 「AI の答えは今月」と「あと約 N 回 ›」の 2 つの塊（文字最大でも右へはみ出さず、› は数のすぐ後ろ・2026-11-18） */}<span style={{ whiteSpace: 'nowrap' }}>{`AI の答えは${plan !== 'trial' && !showFreeTokenCount(tokensRemaining + (purchasedTokens || 0)) ? '今月' : ''}`}</span><wbr /><span style={{ whiteSpace: 'nowrap' }}>{`あと${remainingAnswersLabel(tokensRemaining + (purchasedTokens || 0))}`}{!(freeMode && freeFirstMonth) && tokenChevron}</span>{freeMode && freeFirstMonth && <span style={{ whiteSpace: 'nowrap' }}>（はじめの 2 か月は多め）{tokenChevron}</span>}</span>}
          </span>
          </button>
        )}
        {/* 上限に達したときの「◯月1日から」は、答えの吹き出しと入力欄に出す（同じ日付を 3 回並べない）。 */}
      </p>
    </div>
  );

  // 入力欄の案内（答えの状態ごと）。案内が変わったら高さも測り直す（Chrome は案内の文の高さも数える・2026-10-10）。
  //   送れない間は文字が大きいと「相談でき／ます」と割れたので、短い「◯月◯日から再開」に（2026-10-11 リリース前の採点）。
  // メモが答える相談（AI を使わない）: 送れることと、何から答えるかを 1 行で（390 幅で 1 行に収まる長さ）。
  //   プランの人が使い切ったときも同じ（2026-10-20・送れる）。
  // 新しい相談の例（会話が始まると入力欄の左に 44 のボタンが入るので、どの状態でも 1 行に収まる短い形 1 つだけ・
  //   文字が大きいときはさらに短く・2026-11-18 ui-critic → 2026-11-23 に 1 つへ）。
  const newConsultExample = largeText ? '例：報告が遅い' : '例：報告がうまくいかない';
  const composerPlaceholder = (memoOnly || outOfTokens) ? 'メモから探します'
    : carry && !carry.used ? 'この相談の続きを書く'
    // メモが 0 件の人は続けても同じ答えなので、最初の画面と同じ新しい相談の例（2026-10-09 ui-critic）。
    //   例の文は 1 つにそろえる（2026-11-23: 0 件・会話の途中・最初の画面で「上司への…」と「報告が…」が混ざっていた）。
    : noMemosYet ? newConsultExample
    // 🌐 話し相手を選んで、まだ何も送っていないとき（2026-11-25）: 誰に話しかけるかを入力欄でも見せる。
    : isEmpty && scopedKind.kind === 'book' ? '話しかける・聞いてみたいこと'
    : isEmpty && scopedKind.kind === 'author' ? `${scopedKind.author}さんの本に聞く`
    : isEmpty && scopedKind.kind === 'multi' ? '選んだ本に聞く'
    // AI が状況を聞き返しているときは、答えを書くか続けて聞く（候補のチップのほかに自分の言葉でも）。
    // 文字が大きいときは 1 行に収まる短い形（2026-10-10 ui-critic）。
    : lastAsksBack ? (largeText ? '返事を書く' : '返事を書く・続けて相談する')
    // 関係するメモが無かった答えのあとは、続きの例ではなく新しい相談の例（2026-09-30 ui-critic）。
    // 本を探す問いの答えのあとは、見つかったメモをいまに活かす問いの例（本を探す問いは続きの材料に入れないので threadActive に頼らない）。
    : lastLookup && !isNoInfoAnswer(lastVisible) ? '続けて聞く・ほかの言葉で探す'
    // 行動が決まったあとは、特定の続きを言わない汎用の文（2026-10-10 第 9 回 総点検）。
    : lastHasAction ? '続けて相談する'
    // 会話が始まると入力欄の左に 44 のボタンが入るので、短い例（16 字だと「うまくいか／ない」と割れて 2 行になった・2026-11-18 ui-critic）。
    // 会話の途中（答えを書いている間・答えられなかった画面も）は「続けて聞く」。最初の例に戻すのは、まだ何も送っていないときと
    //   関係するメモが無かった答えのあとだけ（2026-11-23 点検: 書いている間・失敗の画面で「例：…」に戻っていた）。
    : (threadActive || visibleMessages.some((m) => m.role === 'user')) && !isNoInfoAnswer(lastVisible) ? '続けて聞く' : newConsultExample;
  // 描く前に高さを合わせる（useEffect だと、送ったあとに「消えた文字の高さのまま 1 回描く → 縮む」で
  // 入力欄が 2 回動いていた）。文字の大きさが変わったときも測り直す（hooks/useComposerHeight.js・2026-10-08 ui-critic）。
  useComposerHeight(inputRef, input, view === 'chat', composerPlaceholder, { scrollRef: chatScrollRef });

  return (
    <div style={{ ...wrap, '--answer-col': partnerRowStacked() ? '0px' : ANSWER_COLUMN_WIDE }}>
      {/* 上の操作は 1 行だけ（SPEC §3）。会話のときは、履歴（時計）とその他（…）を App のサブタブ（相談｜AI 選書）の行の右端に出し
          （barSlot・2026-10-01 ui-critic: サブタブ／🕒…の行／件数の行と 3 段に積まない）、「何を根拠に答えるか」の 1 行は会話の先頭へ。
          会話以外の押し込まれた画面では「‹ 相談」で戻る行（押し込まれた画面では親が全体の見出しを隠すので、この行が画面の最上部＝ノッチを避ける）。 */}
      {view === 'chat' && (barSlot ? createPortal(barButtons, barSlot) : (
        <div style={{ ...topRow, justifyContent: 'flex-end' }}>{barButtons}</div>
      ))}
      {view !== 'chat' && (
      <div
        style={{
          ...topRow,
          // 線は中身を下へ送ったときだけ（一番上では出さない・SPEC §3）。線の太さぶんはいつも取って高さを変えない（2026-09-29）。
          borderBottom: `1px solid ${scrolled ? 'var(--separator)' : 'transparent'}`,
          transition: 'border-color var(--duration-fast) var(--ease-out)',
          ...(isPushed && onPushedViewChange ? { paddingTop: 'max(var(--space-1), env(safe-area-inset-top, 0px))', minHeight: 'calc(52px + env(safe-area-inset-top, 0px))' } : null),
        }}
      >
        <>
            {/* iOS のナビゲーションバーの形: 左に戻る・中央に題名・右は同じ幅の空き。 */}
            <div style={{ width: 96, flexShrink: 0 }}>
              {/* シェブロンの見た目の左端を余白 16 に揃える（アイコンの内側の空きの分だけ左へ戻す）。 */}
              <button type="button" onClick={backToChat} style={{ ...uiBtnText, fontSize: 'min(var(--text-body), var(--text-bar-max))', whiteSpace: 'nowrap', fontWeight: 400, padding: 'var(--space-2) 0', marginLeft: 'calc(-1 * var(--space-2))', gap: 0, lineHeight: 1.3 }}>
                <ChevronLeft size={20} aria-hidden="true" />相談
              </button>
            </div>
            {/* 題は戻ると同じ上限（文字最大でも 1 行の上の行・「過去の相／談」と割れていた・2026-11-18） */}
            <h2 style={{ flex: 1, minWidth: 0, margin: 0, textAlign: 'center', fontSize: 'min(var(--text-body), var(--text-bar-max))', fontWeight: 600, color: 'var(--text)', lineHeight: 1.3, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks(viewTitle)}</h2>
            {/* 左の戻ると同じ幅で、題名を画面中央に。過去の相談だけ、右端に「…」（すべて削除はこの中＝一番目立つ場所に赤を置かない）。 */}
            {view === 'history' && historyGroups.length > 0 ? (
              <div style={{ width: 96, flexShrink: 0, display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  style={{ ...iconBtn, marginRight: 'calc(-1 * var(--space-3))' }}
                  onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHistoryMenu({ x: r.right - 8, y: r.bottom + 4 }); }}
                  aria-label="過去の相談の操作"
                  aria-haspopup="menu"
                >
                  <MoreHorizontal size={22} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div style={{ width: 96, flexShrink: 0 }} aria-hidden="true" />
            )}
        </>
      </div>
      )}
      {moreMenu && (
        <ContextMenu
          x={moreMenu.x}
          y={moreMenu.y}
          onClose={() => setMoreMenu(null)}
          items={[
            { label: '学びを書く', icon: <PencilLine size="1.1em" aria-hidden="true" />, onClick: () => setView('learning') },
            { label: '根拠にできる情報', icon: <BookOpenCheck size="1.1em" aria-hidden="true" />, onClick: () => setView('knowledge') },
            { label: 'AI への指示文をつくる', icon: <FileText size="1.1em" aria-hidden="true" />, onClick: () => setPromptMaker(true) },
          ]}
        />
      )}
      {promptMaker && (
        <PromptMakerSheet books={books} from="consult" onClose={() => setPromptMaker(false)} />
      )}
      {partnerSheet && (
        <PartnerBooksSheet partner={partnerSheet} onClose={() => setPartnerSheet(null)} onOpenBook={onOpenBook} />
      )}
      {historyMenu && (
        <ContextMenu
          x={historyMenu.x}
          y={historyMenu.y}
          onClose={() => setHistoryMenu(null)}
          items={[
            { label: 'すべて削除', icon: <Trash2 size="1.1em" aria-hidden="true" />, destructive: true, onClick: clearHistory },
          ]}
        />
      )}


      {/* 学びを書く（本以外の学びログ） */}
      {view === 'learning' && (
        <div style={viewScroll} onScroll={onBodyScroll}>
          <LearningInline
            initialDraft={sessionFor(user?.id)?.learningDraft || null}
            onDraftChange={(d) => rememberSession(user?.id, { learningDraft: d })}
            onDirtyChange={(d) => { learningDirtyRef.current = d; }}
            onCancel={() => setView('chat')}
            onSaved={() => { setView('chat'); setStatsTick((t) => t + 1); }}
          />
        </div>
      )}

      {/* 過去の相談 */}
      {view === 'history' && (
        <div style={viewScroll} onScroll={onBodyScroll}>
        <PullToRefresh onRefresh={fetchHistory}>
          {/* 履歴は静的な過去ログなので live region にはしない（mount 時の過剰読み上げを避ける）。 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }} role="region" aria-label="過去の相談">
            {historyGroups.length > 0 && (
              <p style={{ fontSize: 'var(--text-meta)', color: 'var(--text-3)', margin: 0, lineHeight: 1.5 }}>{historyGroups.length} 件の相談</p>
            )}
            {/* 「N 件の相談」の行の形も一緒に待つ（読み込み後に一覧が下へ跳ねないように）。 */}
            {!historyLoaded && historyGroups.length === 0 && <SkeletonBlock width={72} height={20} radius="var(--radius)" />}
            {!historyLoaded && <HistorySkeleton />}
            {historyLoaded && historyError && (
              <ErrorMessage
                title="過去の相談を読み込めませんでした"
                // 下のボタン（もう一度）と同じ言葉を重ねない。
                description="過去の相談は消えていません。つながりを確かめて「もう一度」を押してください。"
                // ほかの画面の「もう一度」と同じ枠線のボタン（variant: 'secondary'・2026-10-04）。
                actions={[{ label: 'もう一度', variant: 'secondary', onClick: () => { setHistoryError(false); setHistoryLoaded(false); fetchHistory(); } }]}
              />
            )}
            {/* 行き止まりにしない: 「相談をはじめる」で会話の画面に戻り、入力欄にカーソル（2026-11-23 点検）。
                上の「‹ 相談」は戻るだけ・こちらは次にすること（書きはじめる）。 */}
            {historyLoaded && !historyError && historyGroups.length === 0 && (
              <EmptyState
                icon={<MessageCircle size={32} strokeWidth={1.5} aria-hidden="true" />}
                title="まだ相談していません"
                actions={[{ label: '相談をはじめる', onClick: () => { focusOnReAskRef.current = true; setView('chat'); } }]}
              />
            )}
            {/* 新しい相談から上に並べる（開いてすぐ最近の相談が見える）。相談とその答えは 1 組のまま。 */}
            {historyGroups.map((g, gi) => {
              const canContinue = g[0].role === 'user' && g.some((m) => m.role === 'assistant' && isCompletedAnswer(m) && !isStoppedText(m.content));
              return (
                // 相談（会話）どうしの間は 32（中は 12）＝どこからどこまでが 1 つの相談か分かるように（2026-10-08 ui-critic）。
                <div key={g[0].id} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', marginBottom: 'calc(var(--space-8) - var(--space-3))' }}>
                  {/* 過去の相談では「行動に追加」を行の副ボタンに（主ボタンは「この続きを相談する」1 つ・2026-10-16 第 4 回） */}
                  {g.map((m) => (
                    <ChatMessage key={m.id} message={m} showTime quietAction onOpenBook={onOpenBook} books={books} actions={allActions} onAddAction={handleAnswerToAction} onAddActionPickBook={onAddActionPickBook} onRetry={busy ? null : retryFromHistory} question={g[0].role === 'user' ? g[0].content : ''} onAskBook={askAboutBook} askBusy={busy} memoBookIds={memoBookIds} onShowPartner={setPartnerSheet} onOpenActions={onOpenActions} />
                  ))}
                  {/* 🧵 この続きを相談する（2026-10-08）: その相談の下に 1 つ。いちばん新しい相談は主ボタン、それより前は文字ボタン
                      （主ボタンを画面に何本も並べない）。押すと相談の画面で、この会話の続きから。 */}
                  {canContinue && (
                    <button
                      type="button"
                      onClick={() => continueThread(g)}
                      disabled={busy}
                      // いちばん新しい相談だけ主ボタン。2 つ目からは文字ボタン（一覧がボタンの列に見えないように・2026-10-08 ui-critic）。
                      // いちばん新しい相談は枠の副ボタン（塗りの主ボタンが画面に何本も見えないように・2026-11-18 ui-critic）。
                      style={gi === 0
                        ? { ...(busy ? uiBtnGhostOff : uiBtnGhost), marginLeft: ANSWER_COLUMN, width: `calc(100% - ${ANSWER_COLUMN})` }
                        : { ...uiBtnLink, alignSelf: 'flex-start', margin: `calc(-1 * var(--space-2)) 0 0 calc(${ANSWER_COLUMN} - var(--space-1))`, ...(busy ? { color: 'var(--text-3)', opacity: 1, cursor: 'default' } : null) }}
                    >
                      この続きを相談する
                    </button>
                  )}
                  {/* 🔁 14 日以上前の相談: いまのメモで答え直す（文字ボタン・続きとは別の新しい相談・2026-10-20） */}
                  {canContinue && isOldConsult(g) && (
                    <button
                      type="button"
                      onClick={() => reAskThread(g)}
                      disabled={busy}
                      style={{ ...uiBtnLink, alignSelf: 'flex-start', margin: `calc(-1 * var(--space-2)) 0 0 calc(${ANSWER_COLUMN} - var(--space-1))`, ...(busy ? { color: 'var(--text-3)', opacity: 1, cursor: 'default' } : null) }}
                    >
                      いまのメモで、もう一度相談する
                    </button>
                  )}
                  {canContinue && isOldConsult(g) && (
                    <p style={{ margin: 'calc(-1 * var(--space-2)) 0 0', marginLeft: ANSWER_COLUMN, fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                      {withPhraseBreaks(memosSince(g) > 0 ? `メモ +${memosSince(g)}\u00a0件` : '今のメモで答え直します')}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </PullToRefresh>
        </div>
      )}

      {/* 根拠にできる情報（旧: 知識） */}
      {view === 'knowledge' && (
        <div style={viewScroll} onScroll={onBodyScroll}>
          <KnowledgeManager onChanged={() => setStatsTick((t) => t + 1)} onBooksMutated={onBooksMutated} onWriteMemo={() => setView('learning')} />
        </div>
      )}

      {/* 会話 — chat-scroll + 入力欄（LINE 風）。画面の主役は最新の相談（古いものは履歴へ）。 */}
      {view === 'chat' && (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <div
            ref={chatScrollRef}
            className="chat-scroll"
            onScroll={onBodyScroll}
            onClick={onChatTap}
            // サブタブの行の下 12 に「あなたのメモ N 件から答えます」の 1 行（その下は空の画面で 24・会話があるときは 16）。
            style={{ padding: 'var(--space-3) var(--space-4) var(--space-4)' }}
            role="log"
            aria-live="polite"
            aria-relevant="additions text"
            aria-label="相談の会話"
            aria-busy={busy}
          >
          {statusLine}
          {/* ⚡ 新しい会話は空から始まるので、過去の相談を読み終える前に空の画面を出す（相談例だけは読み終えるまで形で待つ・2026-11-20）。 */}
          {isEmpty && (historyLoaded || freshStart) && memoStatsLoaded && (
            scopeIds.length > 0 && scopeMemoCount === 0 ? (
              // 相談相手に絞った本にメモが無い（SPEC §3）: 空振りさせず、すべての本へ戻す道だけを出す。
              <section aria-labelledby="brain-scope-empty-title">
                <h2 id="brain-scope-empty-title" style={{ ...headingStyle, marginBottom: 'var(--space-2)' }}>
                  {scopeIds.length === 1 ? 'この本にはまだメモがありません' : '選んだ本にはまだメモがありません'}
                </h2>
                <button type="button" onClick={() => setScope([])} style={{ ...uiBtnLink, marginLeft: 'calc(-1 * var(--space-1))' }}>
                  すべての本に相談する
                </button>
              </section>
            ) : ownMemoTotal === 0 && !memoStatsFailed ? (
              // メモ（カード式＋学び）0 件: 質問させる前に「読んだ本の一文をメモする」（根拠が無いと空振りするため）。
              // 読書計画・まとめだけの人もここ（上の行の件数とは別に、メモの件数で決める・SPEC §3）。
              // 空の画面は共通の EmptyState（DESIGN §5 空・エラー・読み込み）。主ボタンはこの 1 つ。
              <EmptyState
                icon={<PencilLine size={32} strokeWidth={1.5} aria-hidden="true" />}
                title="まだメモがありません"
                // 本がもう本棚にあるときは、ホームのはじめの一歩と同じ「読んだ本の一文をメモする」（することを言う・2026-10-01）。
                // 本 0 冊のときも同じ名前（初回ガイド・ホームとそろえる・2026-10-11。開くのはどちらも初日クイックスタート）。
                // 2 つ目に「次に読む 1 冊を探す」（AI 選書・メモが無くても使える＝相談タブを行き止まりにしない・2026-11-27 模擬 7 回目）。
                actions={[
                  ...(onQuickstart
                    ? [{ label: '読んだ本の一文をメモする', variant: 'primary', onClick: onQuickstart }]
                    : onGoBookshelf ? [{ label: '本を開いてメモを書く', variant: 'secondary', onClick: onGoBookshelf }] : []),
                  ...(onFindBooks ? [{ label: '次に読む 1 冊を探す', variant: 'ghost', onClick: () => { track('brain_empty_advisor', {}); onFindBooks(advisorExamplesFor(books)[0]); } }] : []),
                ]}
              />
            ) : (
              <section aria-labelledby={input.trim() ? undefined : 'brain-empty-title'}>
                {/* 🎁 無料プランで今月のトークンを使い切った（2026-10-01）: 相談はメモから探して答える（メモが答える相談）ので、
                    行き止まりにせず、案内カード（プランは文字ボタン）の下に見出しと相談例をいつもどおり出す。 */}
                {/* 🧯 無料の AI の全体の予算がこの月は尽きた（本人のトークンは残っている）: 理由と戻る日を 1 枚で。プランは出さない（2026-11-26）。 */}
                {freeMode && poolOut && !freeUsedUp && <PoolOutCard note={POOL_NOTE} style={{ marginBottom: 'var(--space-6)' }} />}
                {freeUsedUp && (outSeenBefore
                  ? <OutLine label={freeUsedCta} onOpen={() => openPaywall('free_used')} style={{ marginBottom: 'var(--space-6)' }} />
                  : <FreeUsedCard tokenAllowance={tokenNextAllowance ?? tokenAllowance} cta={freeUsedCta} trial={freeUsedOffer || ''} onOpen={() => openPaywall('free_used')} onUsage={() => setUsageOpen(true)} style={{ marginBottom: 'var(--space-6)' }} />
                )}
                {/* 🪙➕ プランの人がトークンを使い切った（SPEC §3）: 案内カード（トークンを追加）を一番上に。
                    2026-10-20 から相談は止めず、無料プランと同じくメモから探して答える（払っている人ほど相談できない、を無くす）。 */}
                {planOut && (outSeenBefore
                  ? <OutLine label="トークンを追加" onOpen={openTokenSheet} style={{ marginBottom: 'var(--space-6)' }} />
                  : <TokensOutCard plan={plan} trialEndLabel={trialEndLabel} cancelLine={trialCancelLine} tokenAllowance={tokenAllowance} memoNote onAdd={openTokenSheet} onUsage={() => setUsageOpen(true)} style={{ marginBottom: 'var(--space-6)' }} />
                )}
                {showNudge && (
                  <TrialNudgeCard
                    copy={trialNudgeCopy({ memoCount: ownMemoTotal, offer: trialOffer, offerPlan: trialOfferPlan })}
                    onOpen={() => { closeNudge('tap'); openPaywall('grown'); }}
                    onDismiss={() => closeNudge('dismiss')}
                  />
                )}
                {/* 入力欄に書いている間は見出しも相談例も出さない（深掘りのチップと同じ決まり・下書きを入れて開いたとき＝
                    「相談で探す」は困りごとの相談ではないので、主役を入力欄に・2026-09-30）。
                    ただし初日の「相談してみる」で入れた相談（firstDayDraft）は、見出しと「たとえば」を残し、入れた相談を
                    選んだ状態で見せる（押すと入力欄に入れ替わる＝送るのは送信を押したとき・2026-10-02）。 */}
                {beforeAfterDraft && input.trim() === beforeAfterDraft && (
                  <div style={{ marginBottom: 'var(--space-6)' }}>
                    <h2 id="brain-empty-title" style={{ ...headingStyle, margin: 0, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks('読む前の問いに、答えは見つかった？')}</h2>
                  </div>
                )}
                {(!input.trim() || firstDayDraft) && <>
                <h2 id="brain-empty-title" style={{ ...headingStyle, marginBottom: scopedKind.kind === 'all' ? 'var(--space-6)' : 'var(--space-2)', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks(scopeHeading(scopedKind) || '困っていることを、相談してください')}</h2>
                {/* 🌐 話し相手を選んだときは、答えのもとと「AI の解釈（著者本人の言葉ではない）」を 1 行（2026-11-25）。 */}
                {scopedKind.kind !== 'all' && (
                  <p style={{ margin: '0 0 var(--space-6)', fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks(scopeNote(scopedKind))}</p>
                )}
                <p style={{ ...groupTitle, marginBottom: 'var(--space-2)' }}>{scopedKind.kind === 'all' ? 'たとえば' : '話しかけてみる'}</p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                  {/* 相談例は待たずに出す（過去の相談が読めていれば「前に相談した…」も入る・2026-11-23） */}
                  {/* すべての本に相談するとき（下に「読んできた本から」「本と話す」がある）は 2 つまで（2026-11-26 全体の UX 監査「同じ重さの要素が多すぎる」）。 */}
                  {(scopedKind.kind === 'all' && !firstDayDraft ? shownExamples.slice(0, 2) : shownExamples).map(({ text: q, label, kind }) => {
                    const picked = !!firstDayDraft && q === input.trim();
                    return (
                    <button
                      key={q}
                      type="button"
                      // 「前に相談した…」は、その会話の全体を開いて続きとして答える。
                      // 初日の下書きのあいだは、押すと入力欄に入れるだけ（選ぶ・送らない）。
                      onClick={() => {
                        if (busy) return;
                        // 無料プランで残りが答え 2 回分より少ないときも、押すと入力欄に入れるだけ（見ようとして押した 1 回で
                        // 今月の相談がほぼ終わらないように・2026-10-21）。送るのは本人。
                        if (firstDayDraft || examplesDraftOnly) { setInput(q); requestAnimationFrame(() => { try { inputRef.current?.focus({ preventScroll: true }); } catch { /* ignore */ } }); return; }
                        // 「前に相談した…」は、その会話の全体を開いて続きとして送る（この続きを相談すると同じ・2026-10-08 ui-critic）。
                        if (kind === 'continue' && lastConsult) { continueThread(lastConsult.group, { send: q }); return; }
                        // 🌐 「選んだ本の考えを、ぶつけてみて」などは本ごとに答える（本ごとの見方と、ぶつかるところ）。
                        const mode = shownExamples.find((e) => e.text === q)?.mode;
                        ask(q, mode ? { mode } : {});
                      }}
                      disabled={busy}
                      aria-pressed={firstDayDraft ? picked : undefined}
                      style={{ ...chipStyle, ...(picked ? chipPicked : null), ...(busy ? { color: 'var(--text-2)', opacity: 1, cursor: 'default' } : null) }}
                    >
                      {haltLead(withPhraseBreaks(label || q))}
                    </button>
                    );
                  })}
                </div>
                {/* 🕒 過去の相談の文字の入口（右上の時計の印だけでは見つけにくかった・2026-12-17 オーナー承認）。相談があるときだけ。 */}
                {scopedKind.kind === 'all' && !firstDayDraft && historyGroups.length > 0 && (
                  <button type="button" onClick={() => setView('history')} style={{ ...uiBtnLinkQuiet, display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', marginTop: 'var(--space-2)', marginLeft: 'calc(-1 * var(--space-1))' }}>
                    {`過去の相談（${historyGroups.length}）`}
                    <ChevronRight size="1.1em" aria-hidden="true" />
                  </button>
                )}
                {scopedKind.kind === 'all' && !firstDayDraft && (
                  <DialogueWorld
                    books={books}
                    memoBookIds={memoBookIds}
                    userId={user?.id || null}
                    onPickBooks={(ids, author = null) => { setScope(ids, author); try { chatScrollRef.current?.scrollTo?.({ top: 0 }); } catch { /* ignore */ } }}
                    onPickSeveral={() => setScopeSheetOpen('pair')}
                    onDraft={(q, ids) => {
                      setScopeAuthor(null);
                      setScope(ids || []);
                      setInput(q);
                      requestAnimationFrame(() => { try { inputRef.current?.focus({ preventScroll: true }); } catch { /* ignore */ } });
                    }}
                  />
                )}
                </>}
              </section>
            )
          )}

          {/* 読み込み中は空の画面と同じ形（見出し → 「たとえば」 → 相談例のチップ 3 つ）で待つ（出来上がりで形が跳ねないように）。 */}
          {((!historyLoaded && !freshStart) || (isEmpty && !memoStatsLoaded && !!user && isSupabaseConfigured)) && (
            <div role="status" aria-label="読み込み中">
              {/* 高さは文字のトークンの式（文字を大きくしても本物と同じ形・2026-12-01 ui-critic）: 見出し 20×1.3・小見出し 12×1.5 */}
              {/* 見出しと相談例は本物と同じ字を透明にして骨組みを敷く＝文字を最大にして行の数が増えても、読み終えて跳ねない（2026-12-02 ui-critic） */}
              <div aria-hidden="true" style={{ ...headingStyle, marginBottom: 'var(--space-6)', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                <span className="skeleton" style={{ color: 'transparent', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' }}>{withPhraseBreaks('困っていることを、相談してください')}</span>
              </div>
              <div style={{ height: 'calc(var(--text-caption) * 1.5)', display: 'flex', alignItems: 'center', marginBottom: 'var(--space-2)' }}><SkeletonBlock width="calc(var(--text-caption) * 4)" height="var(--text-caption)" /></div>
              <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                {shownExamples.length >= 2
                  ? shownExamples.slice(0, 2).map(({ text: q }) => (
                    <div key={q} className="skeleton" style={{ ...chipStyle, cursor: 'default', background: undefined, color: 'transparent', borderRadius: 'var(--radius)', minHeight: 'calc(var(--space-3) * 2 + var(--text-sub) * 1.5 * 2)' }}>{withPhraseBreaks(q)}</div>
                  ))
                  : [0, 1].map((i) => <SkeletonBlock key={i} width="100%" height="calc(var(--space-3) * 2 + var(--text-sub) * 1.5 * 2)" radius="var(--radius)" />)}
              </div>
              {/* その下の「読んできた本から」（小見出し＋枠つきのカード）も同じ形で待つ（2026-12-01 ui-critic） */}
              <div style={{ height: 'calc(var(--text-caption) * 1.5)', display: 'flex', alignItems: 'center', margin: 'var(--space-6) 0 var(--space-2)' }}><SkeletonBlock width="calc(var(--text-caption) * 7)" height="var(--text-caption)" /></div>
              {/* 本物と同じ組み立て（上の 1 行 → 左の線つきの一節 2 行 → 「いまの私にどう効く？」の行）＝同じ高さ（2026-12-01 ui-critic） */}
              <div style={{ border: '1px solid var(--separator)', borderRadius: 'var(--radius)', background: 'var(--surface)', padding: 'var(--space-3) var(--space-4) var(--space-1)' }}>
                {/* 上の 1 行は典型の文を透明にして敷く（文字を大きくして 2 行に折れても高さが合う・2026-12-02 ui-critic） */}
                <div aria-hidden="true" style={{ fontSize: 'var(--text-meta)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                  <span className="skeleton" style={{ color: 'transparent', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' }}>{withPhraseBreaks('3 か月前のあなたも、近いことを考えていました')}</span>
                </div>
                <div style={{ marginTop: 'var(--space-2)', paddingLeft: 'var(--space-3)', borderLeft: '2px solid var(--separator)' }}>
                  {[0.92, 0.6].map((w, i) => (
                    <div key={i} style={{ height: 'calc(var(--text-read) * 1.6)', display: 'flex', alignItems: 'center' }}>
                      <SkeletonBlock width={`${w * 100}%`} height="var(--text-read)" />
                    </div>
                  ))}
                </div>
                <div style={{ minHeight: 'var(--tap-min)', display: 'flex', alignItems: 'center' }}>
                  <SkeletonBlock width="40%" height="var(--text-sub)" />
                </div>
              </div>
              {/* 「本と話す」（小見出し＋表紙の列）も同じ形で */}
              <div style={{ height: 'calc(var(--text-caption) * 1.5)', display: 'flex', alignItems: 'center', margin: 'var(--space-6) 0 var(--space-2)' }}><SkeletonBlock width="calc(var(--text-caption) * 4)" height="var(--text-caption)" /></div>
              <div style={{ display: 'flex', gap: 'var(--space-3)', overflow: 'hidden' }}>
                {[0, 1, 2, 3, 4].map((i) => <SkeletonBlock key={i} width={64} height={92} radius="var(--radius-cover)" style={{ flexShrink: 0 }} />)}
              </div>
            </div>
          )}

          <div ref={messagesColRef} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
            {/* 過去の相談から持ってきた「前の相談」（この会話の文脈）。まだ送っていない間は × でやめられる。 */}
            {carry && (
              <CarryCard
                carry={carry}
                onCancel={!carry.used && !busy ? () => { setCarry(null); track('brain_continue', { action: 'cancel' }); } : null}
              />
            )}
            {visibleMessages.map((m, i) => (
              <Fragment key={m.key || m.id}>
                {/* 1 つのやりとりの入れ物（送ったあと相談の吹き出しを上端にそろえる alignTarget が data-turn で探す）。 */}
                <div data-turn="" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                {m.memoAnswer ? (
                  <MemoAnswer
                    message={m}
                    column={ANSWER_COLUMN}
                    onOpen={(b, memoId) => { if (b?.id && onOpenBook) onOpenBook(b, memoId); }}
                    onOpenLearning={() => setView('knowledge')}
                    onOverlap={(pair) => { track('brain_memo_answer_overlap', {}); openOverlap(pair.source, pair.targetId, { aiOff: true }); }}
                    onRetry={() => runMemoAnswerInto(m.id, m.memoAnswer.question || precedingQuestion(visibleMessages, i), m.scopeIds || [], m.memoAnswer.searchQuestion || null)}
                    onPlan={() => { track('brain_memo_answer_plan', {}); openPaywall('free_used'); }}
                    // 全体の予算が尽きたせいでメモの答えになったときは、プランをすすめない（本人のトークンは残っている＝すすめてよい ① ではない・2026-11-26）
                    showPlan={freeMode && m.id === firstMemoAnswerId && !(poolOut && !freeUsedUp)}
                    // 7 日間無料を使える人には「7 日間無料で試す」（GLOSSARY の ①・2026-10-12 機能の通し確認）
                    planLabel={freeUsedOffer ? `${freeUsedOffer}で試す` : ''}
                    // メモが 0 件の人だけ初日クイックスタートへ。メモのある人は AI の「関係するメモが無かった答え」と同じ「本を追加」。
                    onAddMemo={ownMemoTotal === 0 && !memoStatsFailed ? (onQuickstart || null) : null}
                    onAddBook={onAddBook || null}
                    onWriteLearning={() => setView('learning')}
                  />
                ) : (
                <ChatMessage
                  message={m}
                  onOpenBook={onOpenBook}
                  stage={m.streaming ? stage : null}
                  slow={!!m.streaming && slowWait && !aborting}
                  books={books}
                  actions={allActions}
                  onAddAction={handleAnswerToAction}
                  onAddActionPickBook={onAddActionPickBook}
                  onRetry={busy ? null : regenerate}
                  onWriteLearning={() => setView('learning')}
                  question={m.role === 'assistant' ? precedingQuestion(visibleMessages, i) : ''}
                  onAskBook={askAboutBook}
                  askBusy={busy}
                  onActionAdded={() => { onConsultActionAdded(m.id); setAddedActionIds((ids) => (ids.includes(m.id) ? ids : [...ids, m.id])); }}
                  onRemoveAction={onRemoveAction}
                  onActionUndone={() => { setAddedActionIds((ids) => ids.filter((x) => x !== m.id)); setOptinAfterId((cur) => (cur === m.id ? null : cur)); }}
                  askProgress={m.id === askProgressFor ? askProgress : ''}
                  onDecide={m.id === askProgressFor && !busy ? () => { track('brain_followup', { kind: 'decide', from: 'ask_box' }); ask(DECIDE_REQUEST); } : null}
                  primaryAction={firstActionPending && i === visibleMessages.length - 1}
                  onOpenActions={onOpenActions}
                  memoBookIds={memoBookIds}
                  onShowPartner={setPartnerSheet}
                />
                )}
                </div>
                {/* 🔔 はじめて「行動に追加」した直後に 1 回だけ、思い出しの通知の案内（lib/notifyOptIn.js）。
                    主ボタンは「新しい相談をはじめる」なので、案内のボタンは副ボタン（塗りを 2 つ並べない・2026-11-23 ui-critic 第 3 回）。
                    最後の答えのときは、答えの下の文字ボタンの行（別の角度で答えて…）の後ろに出す（答えと操作を離さない・2026-09-29） */}
                {optinAfterId === m.id && !(answerRowShown && i === visibleMessages.length - 1) && <NotifyOptInCard where="action" primary={false} />}
                {/* 🧪 はじめての相談の答えのあとの 7 日間無料（続けて相談したあとも、その答えの下に残す）。 */}
                {/* 続けて相談して答えを書いている間は、見えなくするだけで場所は残す（消して戻すと会話が跳ねる）。 */}
                {firstTrialId === m.id && !(answerRowShown && i === visibleMessages.length - 1)
                  && firstTrialCard({ marginLeft: ANSWER_COLUMN, ...(busy ? { visibility: 'hidden' } : null) })}
              </Fragment>
            ))}
          </div>

          {/* 🫶 命に関わる言葉が相談に書かれたら、答えの下に相談窓口（AI 選書と同じ・App 審査 1.4.1・2026-11-21）。 */}
          {careShown && <CareNote style={{ marginTop: 'var(--space-6)', marginLeft: ANSWER_COLUMN }} />}
          {/* ✍️ 気づきを書き残す（2026-11-25 対話の世界）: 答えが出きったら、自分の言葉で気づきを学びとして残す（AI なし）。 */}
          {/* 📤 共有（2026-11-26 体験した人の声「1on1 で効いた答えをチームに見せる手段が無い」）: 結論と決めた一歩だけ（相談した文は入れない）。 */}
          {answerToolsShown && (
            <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 'var(--space-4)', marginTop: 'var(--space-2)', marginLeft: `calc(${typeof ANSWER_COLUMN === 'number' ? `${ANSWER_COLUMN}px` : ANSWER_COLUMN} - var(--space-1))` }}>
              {insightSavedFor === lastVisible?.id ? (
                <span role="status" style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', minHeight: 'var(--tap-min)', fontSize: 'var(--text-sub)', color: 'var(--text-2)' }}>
                  <Check size="1em" aria-hidden="true" style={{ color: 'var(--success)' }} />気づきを残しました
                </span>
              ) : (
                <button type="button" onClick={() => { track('dialogue_insight_open', {}); setInsightFor(lastAsked || ''); }} style={{ ...uiBtnLinkQuiet, display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', minHeight: 'var(--tap-min)' }}>
                  <PencilLine size="1em" aria-hidden="true" />気づきを書き残す
                </button>
              )}
              {/* 聞き返しの途中の答えは出さない（結論が次の返事で変わる・共有するのは出きった答え・ui-critic） */}
              {lastParsed?.conclusion && !lastAsksBack && (
                <button type="button" onClick={shareLastAnswer} aria-label="この答えを共有" style={{ ...uiBtnLinkQuiet, display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', minHeight: 'var(--tap-min)' }}>
                  <ShareIcon size="1em" aria-hidden="true" />共有
                </button>
              )}
            </div>
          )}
          {insightFor != null && <KeepInsightSheet question={insightFor} onSaved={() => setInsightSavedFor(lastVisible?.id || null)} onClose={() => setInsightFor(null)} />}
          {/* 無料プランで今月のトークンを使い切ったら、答えの下（まだ話していなければ例の下）で静かに案内
              （読み終えるまで画面を奪わない） */}
          {freeUsedUp && !busy && lastIsAssistant && !isEmpty && (!lastIsMemoAnswer || (!lastMemoFound && lastMemoAnswer?.status !== 'loading')) && (
            <FreeUsedCard tokenAllowance={tokenNextAllowance ?? tokenAllowance} cta={freeUsedCta} trial={freeUsedOffer || ''} primary={lastActionAdded || lastIsMemoAnswer} afterAnswer={!lastIsMemoAnswer} onOpen={() => openPaywall('free_used')} style={{ marginTop: 'var(--space-6)', marginLeft: ANSWER_COLUMN }} />
          )}
          {/* 🧯 無料の AI の全体の予算が尽きた月: メモの答えの下に理由と戻る日（AI が手を抜いたように見せない・2026-11-26 ui-critic）。 */}
          {freeMode && poolOut && !freeUsedUp && !busy && lastIsAssistant && !isEmpty && (
            <PoolOutCard note={POOL_NOTE} style={{ marginTop: 'var(--space-6)', marginLeft: ANSWER_COLUMN }} />
          )}
          {/* 🪙➕ プランの人がトークンを使い切ったら「トークンを追加」（答えの欄に案内が出ているのでボタンだけ。
              まだ話していないときの案内カードは、相談例の代わりに一番上に出す＝上の TokensOutCard） */}
          {planOut && !busy && lastIsAssistant && !isEmpty && (
            <>
              {/* 7 日間無料は枠線のボタン（まもなく毎月のトークンが来るので強くすすめない・2026-09-30） */}
              <button type="button" onClick={openTokenSheet} style={{ ...(plan === 'trial' ? uiBtnGhost : uiBtnPrimary), marginTop: 'var(--space-4)', marginLeft: ANSWER_COLUMN, width: `calc(100% - ${ANSWER_COLUMN})` }}>
                トークンを追加
              </button>
              {/* 7 日間無料: 続けないときの解約の期限を日付だけで（2026-09-29・「あと N 日」は出さない） */}
              {trialCancelLine && <p style={{ ...trialCancelLineStyle, marginLeft: ANSWER_COLUMN }}>{withPhraseBreaks(trialCancelLine)}</p>}
              {/* 使い切ると上の行の残りの数が消えるので、ここからも「トークンの使い方」を開ける（入口を途切れさせない）。 */}
              <button type="button" onClick={() => setUsageOpen(true)} style={{ ...uiBtnLinkQuiet, display: 'block', marginLeft: `calc(${typeof ANSWER_COLUMN === 'number' ? `${ANSWER_COLUMN}px` : ANSWER_COLUMN} - var(--space-1))` }}>
                トークンの使い方を見る
              </button>
            </>
          )}

          {/* 🧪 はじめての相談の答えのすぐ下に 1 回だけ（2026-10-20: 答えと行動のすぐ下＝いちばん良さを感じた場所へ。
              前は「新しい相談をはじめる」の下で、送らないと見えなかった）。 */}
          {firstTrialAtEnd && firstTrialCard({ marginTop: 'var(--space-6)', marginLeft: ANSWER_COLUMN })}
          {/* 🔭 見方を変えた答えの下: 進み具合の行と同じ見た目で、次にできること（問いの箱にはしない・2026-10-08 ui-critic） */}
          {answerRowShown && lensNextShown && !lastActionAdded && !noMemosYet && (
            <p style={{ margin: 'var(--space-2) 0 0', marginLeft: ANSWER_COLUMN, fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
              {withPhraseBreaks(LENS_NEXT_LINE)}
            </p>
          )}
          {/* 🏁 行動に追加したら一区切り: 「新しい相談をはじめる」を主ボタンで（2026-10-08） */}
          {answerRowShown && lastActionAdded && (
            // 7 日間無料の 1 行が上にあるときは、こちらは文字ボタン（次にすることを 1 つに・トークンの残りが少ない人の新しい相談は止まりやすい）。
            <button ref={newConsultBtnRef} type="button" onClick={handleResolveAndClear} style={firstTrialAtEnd ? { ...uiBtnLink, display: 'block', marginTop: 'var(--space-2)', marginLeft: `calc(${typeof ANSWER_COLUMN === 'number' ? `${ANSWER_COLUMN}px` : ANSWER_COLUMN} - var(--space-1))` } : { ...uiBtnPrimary, marginTop: 'var(--space-4)', marginLeft: ANSWER_COLUMN, width: `calc(100% - ${ANSWER_COLUMN})` }}>
              新しい相談をはじめる
            </button>
          )}
          {/* 🔍 一区切りついた相談から、同じ悩みで本を探す（2026-10-20 オーナー「それぞれの満足度と売り上げを最大化」）。
               相談の最初の問いを AI 選書の悩みに入れて開くだけ（送らない）。7 日間無料の 1 行が出ているときは次の一歩を 1 つにするので出さない。 */}
          {answerRowShown && lastActionAdded && !firstTrialAtEnd && onFindBooks && consultFirstQuestion && (
            <button ref={findBooksBtnRef} type="button" onClick={() => { track('consult_find_books'); onFindBooks(advisorDraftFromConsult(consultFirstQuestion)); }} style={{ ...uiBtnLink, display: 'block', marginTop: 'var(--space-2)', marginLeft: ANSWER_COLUMN, width: `calc(100% - ${ANSWER_COLUMN})`, textAlign: 'center', justifyContent: 'center' }}>
              この悩みに合う本を AI 選書で探す
            </button>
          )}
          {answerRowShown && lastActionAdded && canReflect && (
            <button type="button" onClick={openReflect} style={{ ...uiBtnLinkQuiet, display: 'block', marginLeft: ANSWER_COLUMN, width: `calc(100% - ${ANSWER_COLUMN})`, textAlign: 'center', justifyContent: 'center' }}>
              この相談からロードマップを見直す
            </button>
          )}
          {/* 🌱 メモが 0 件の人: チップの代わりに「読んだ本の一文をメモする」を主ボタンで（2026-10-09） */}
          {answerRowShown && !lastActionAdded && noMemosYet && !lastIsMemoAnswer && (
            <button type="button" onClick={onQuickstart} style={{ ...uiBtnPrimary, marginTop: 'var(--space-4)', marginLeft: ANSWER_COLUMN, width: `calc(100% - ${ANSWER_COLUMN})` }}>
              読んだ本の一文をメモする
            </button>
          )}
          {answerRowShown && !lastActionAdded && (
            // 答えのカード → 文字ボタンの文字まで約 20（8 ＋ 押せる範囲 44 の上の空き）。文字の左端は余白 16 に揃える。
            // メモの答えの下に「AI に答えてもらう（プラン）」が出ているときは、別のまとまりとして 24 離す（2026-10-01 ui-critic）。
            // 上に答えへの操作の行（気づきを書き残す・共有）があるときは 16 離す＝「この答えへの操作」と「会話を区切る」を別のまとまりに（ui-critic）。
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-4)', marginTop: lastIsMemoAnswer && freeMode && visibleMessages[visibleMessages.length - 1]?.id === firstMemoAnswerId ? MEMO_PLAN_GAP : answerToolsShown ? 'var(--space-4)' : 'var(--space-2)', marginLeft: ANSWER_COLUMN }}>
              {/* 無料のトークンを使い切ったら、できない操作を出さない */}
              {/* 失敗した答えには吹き出しの「もう一度」があるので、ここでは出さない */}
              {/* 関係するメモが無かった答えは、角度を変えても答えられないので「本を追加」「学びを書く」へ（2026-09-29） */}
              {isNoInfoAnswer(visibleMessages[visibleMessages.length - 1]) ? (
                <>
                  {onAddBook && (
                    <button type="button" onClick={onAddBook} style={{ ...uiBtnLink, marginLeft: 'calc(-1 * var(--space-1))' }}>本を追加</button>
                  )}
                  <button type="button" onClick={() => setView('learning')} style={{ ...uiBtnLink, marginLeft: 'calc(-1 * var(--space-1))' }}>学びを書く</button>
                </>
              ) : null}
              {/* 「別の角度で答えて」は入力欄の上のチップの行へ（2026-09-30）。ここは会話を区切る操作だけ。 */}
              {/* 無料のトークンを使い切ったあとは、プランの案内（上の文字ボタン）を次の一歩にして、こちらは控えめに（2026-10-10 ui-critic）。 */}
              {/* 聞き返しの途中（問いの箱に「あと 1 つ聞いたら…」が出ている回）は、返事が次の一歩なので控えめに（2026-10-30 点検）。 */}
              <button type="button" onClick={handleResolveAndClear} style={{ ...(freeUsedUp || askProgress ? uiBtnLinkQuiet : uiBtnLink), marginLeft: 'calc(-1 * var(--space-1))' }}>
                新しい相談をはじめる
              </button>
              {/* 🔁 答えが出たら、ロードマップの見直しも（聞き返しの途中・メモの答え・関係するメモが無かった答えでは出さない） */}
              {canReflect && !askProgress && !lastIsMemoAnswer && !isNoInfoAnswer(visibleMessages[visibleMessages.length - 1]) && (
                <button type="button" onClick={openReflect} style={{ ...uiBtnLinkQuiet, marginLeft: 'calc(-1 * var(--space-1))' }}>
                  ロードマップを見直す
                </button>
              )}
            </div>
          )}
          {/* 🪙 答えのいちばん下にも残りの数（2026-12-17 オーナー承認・操作テスト「答えが出ると上の行が画面の外へ流れ、残りを確かめるのに戻る」）。
              上の行と同じ言葉・押すとトークンの使い方のシート。AI の答えを書き終えたときだけ（メモが答えた相談・使い切ったときは出さない）。 */}
          {answerRowShown && answerReady && !lastIsMemoAnswer && tokensRemaining != null && tokensRemaining + (purchasedTokens || 0) > 0 && !(freeMode && poolOut) && (
            <button
              type="button"
              onClick={() => setUsageOpen(true)}
              aria-label={`トークンの使い方を開く（AI の答えは${plan === 'trial' ? '' : '今月'}あと${remainingAnswersLabel(tokensRemaining + (purchasedTokens || 0))}）`}
              style={{ ...uiBtnLinkQuiet, display: 'inline-flex', alignItems: 'center', marginTop: 'var(--space-1)', marginLeft: `calc(${typeof ANSWER_COLUMN === 'number' ? `${ANSWER_COLUMN}px` : ANSWER_COLUMN} - var(--space-1))`, fontSize: 'var(--text-meta)', fontWeight: 400, color: tokensLow ? 'var(--warning)' : 'var(--text-3)' }}
            >
              {/* 頭の言葉を下の注意書き（「AI の答えには誤りが…」）と変える（並ぶと読み飛ばされた・2026-12-17 ui-critic） */}
              {`${plan === 'trial' ? '無料期間' : '今月'}の残り　AI の答え ${remainingAnswersLabel(tokensRemaining + (purchasedTokens || 0))}`}
              {tokenChevron}
            </button>
          )}
          {answerRowShown && optinAfterId && optinAfterId === visibleMessages[visibleMessages.length - 1]?.id && (
            <NotifyOptInCard where="action" primary={false} style={{ marginTop: 'var(--space-6)', marginLeft: ANSWER_COLUMN }} />
          )}

          {reflectSource && (
            <RoadmapReflectSheet source={reflectSource} books={books} onClose={() => setReflectSource(null)} onOpenRoadmap={(h) => onOpenGoals?.({ view: 'roadmap', horizon: h })} />
          )}
          {consentDeclined && !busy && !sendNotice && (
            <div data-consent-declined="" role="status" style={{ margin: 'var(--space-4) 0 0', padding: 'var(--space-3) var(--space-4)', borderRadius: 'var(--radius)', background: 'var(--fill)' }}>
              <p style={{ margin: 0, color: 'var(--text)', fontSize: 'var(--text-sub)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                {withPhraseBreaks('AI に答えてもらうには、送信への同意が必要です。')}
              </p>
              <button
                type="button"
                onClick={async () => {
                  if (!(await ensureAiConsent('consult'))) return;
                  setConsentDeclined(false);
                  if (input.trim()) ask();
                }}
                // 文字ボタンの高さ 44 の上下の余りを面の内側の余白と相殺し、上下の見た目をそろえる。
                style={{ ...uiBtnLink, margin: 'calc(-1 * var(--space-1)) 0 calc(-1 * var(--space-2)) calc(-1 * var(--space-1))' }}
              >
                AI に送る内容を見る
              </button>
              {/* AI を使わない道も（メモが答える相談＝端末の中で自分のメモから探す・送らない・2026-11-22 点検＝行き止まりにしない）。 */}
              {input.trim() && (
                <button
                  type="button"
                  onClick={() => { const q = input.trim(); setConsentDeclined(false); askFromMemos(q); }}
                  style={{ ...uiBtnLinkQuiet, display: 'flex', margin: 'calc(-1 * var(--space-1)) 0 calc(-1 * var(--space-2)) calc(-1 * var(--space-1))' }}
                >
                  AI を使わずに、メモから探す
                </button>
              )}
            </div>
          )}
          {sendNotice && !busy && (
            <p role="alert" style={{ margin: 'var(--space-4) 0 0', padding: 'var(--space-3) var(--space-4)', borderRadius: 'var(--radius)', background: 'var(--error-soft)', color: 'var(--text)', fontSize: 'var(--text-sub)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
              {withPhraseBreaks(sendNotice)}
            </p>
          )}
          <div ref={messagesEndRef} />
          {/* AI 免責注記（App Store 審査ガイドライン対応 + 誠実な期待値設定）。固定表示にすると
              会話の面積を削るので、会話の流れの最後（空の画面・答えの下）に置く。
              話し相手（本・著者・数冊）を選んだ空の画面は、見出しの下の 1 行（scopeNote）に誤りの注意もまとめたので出さない（2026-11-26）。 */}
          {historyLoaded && !busy && (isEmpty ? ((!input.trim() || firstDayDraft) && scopedKind.kind === 'all' && memoStatsLoaded && (ownMemoTotal > 0 || memoStatsFailed) && !planOut && !memoOnly && !(scopeIds.length > 0 && scopeMemoCount === 0)) : (lastIsAssistant && !lastIsMemoAnswer && !visibleMessages[visibleMessages.length - 1]?.notice && !visibleMessages[visibleMessages.length - 1]?.error)) && (
            <p style={{ fontSize: 'var(--text-meta)', fontWeight: 400, color: 'var(--text-3)', marginTop: 'var(--space-6)', marginRight: 0, marginBottom: 0, marginLeft: isEmpty ? 0 : ANSWER_COLUMN, lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
              {withPhraseBreaks('AI の答えには誤りが含まれることがあります')}
            </p>
          )}
          {/* 📏 送った相談を上端へ揃えるための下の余白（高さは sizeSpacer が決める） */}
          <div ref={spacerRef} aria-hidden="true" style={{ height: 0, flexShrink: 0 }} />
          </div>{/* /chat-scroll */}

          {/* 🪙 無料プランは、チップの行の上に 1 回だけ使う量（どのチップも相談 1 回分・チップごとには添えない＝横に送る行で切れていた・2026-10-09） */}
          {/* 💬 深掘りのチップ（2026-09-30・SPEC §3）: 答えを書き終えたら、入力欄の上に続きの聞き方を 2〜3 つ。押すとすぐ送る。 */}
          {/* 1 行で横に送る（2026-10-10 ui-critic「入力欄のまとまりが高い」）: 返事の候補 →「ここで答えと行動を」→「別の角度で答えて」。
              右端は画面の端まで送る（切れたチップで、横に送れると分かる）。無料プランの「1 回 約 N トークン」は行の上に。 */}
          {!(followups.length > 0 || regenLabel) && chipHoldH > 0 && (
            <div aria-hidden="true" style={{ ...followupGroup, height: chipHoldH, boxSizing: 'border-box' }} />
          )}
          {(followups.length > 0 || regenLabel) && (
            <div ref={chipRowRef} role="group" aria-label="続けて聞く" style={followupGroup}>
              {chipCostLine && <div style={{ padding: '0 var(--space-4) var(--space-2)' }}>{chipCostLine}</div>}
              <div className="lvg-no-scrollbar" style={followupScroll}>
                {followups.filter((c) => c.kind !== 'decide').map((c, i) => (
                  <button key={`${c.kind}-${c.label}`} type="button" onClick={() => { track('brain_followup', { chip: i, kind: c.kind }); ask(c.send); }} style={followupChip}>
                    {c.label}
                  </button>
                ))}
                {/* 🎯「行動を決める」は決まった頼み方（DECIDE_REQUEST）で送る。行動の印（Target）つき。 */}
                {/* 問いの箱の中に「ここで答えと行動を」を出している間は、行には重ねて出さない（2026-11-22）。 */}
                {followups.filter((c) => c.kind === 'decide' && !(askProgressFor && !busy)).map((c) => (
                  // 「ここで答えと行動を」は行の先頭に（横に送る行で切れて見えないことが無いように・2026-10-10 ui-critic）。
                  //   ただし問いに答える候補が出ている間は候補が先（答えやすさが主役・候補が画面の外に押し出されていた・2026-10-21 点検）。
                  <button key="decide" type="button" onClick={() => { track('brain_followup', { kind: 'decide' }); ask(c.send); }} style={{ ...decideChip, order: followups.some((x) => x.kind === 'reply') ? 0 : -1 }}>
                    <Target size="1.1em" aria-hidden="true" style={{ flexShrink: 0 }} />
                    {c.label}
                  </button>
                ))}
                {regenLabel && (
                  <button type="button" onClick={regenerate} style={followupChip}>
                    {regenLabel}
                  </button>
                )}
                {/* 右の余白 16（送り切ったとき、最後のチップを画面の端に付けない）。 */}
                <span aria-hidden="true" style={{ flex: '0 0 var(--space-2)' }} />
              </div>
            </div>
          )}
          {/* 相談相手は入力欄のすぐ上（SPEC §3）。入力欄にカーソルがある間は出さない（答えと自分の文に場所を譲る・2026-10-08）。 */}
          {/* 続きを相談している間は、相談相手・答え方の行の代わりに「〈題〉の続き」の 1 行（相談相手はその会話のまま・
              × で外すと戻る）。入力欄のまとまりを 1 段減らす（2026-10-08 ui-critic）。 */}
          {/* トークンを使い切って送れない間は、相談相手・答え方の行も出さない（押しても相談できない・2026-10-11 リリース前の採点）。 */}
          {/* 会話が始まったら（!isEmpty）、相談相手・答え方の行は入力欄の左の 44 のボタン 1 つにまとめる（答えの見える高さを増やす・
              2026-10-11 リリース前の採点）。まだ話していない間は今までどおり名前つきの行。 */}
          {chrome.scopeBar && !resumeThread && !outOfTokens && isEmpty && (
          <ScopeBar
            label={scopeLabelFor(scopeIds, books)}
            scoped={scopeIds.length > 0}
            onOpen={() => setScopeSheetOpen(true)}
            onReset={() => setScope([])}
            disabled={busy}
            mode={modeApplies ? answerMode : null}
            onOpenMode={() => setModeSheetOpen(true)}
            // 深掘りのチップを出しているときは、区切り線はチップの上に 1 本だけ（入力欄のまとまりにチップを入れる）。
            noBorder={followups.length > 0 || !!regenLabel}
            // 文字が大きい設定では空の画面でも名前を外して 1 行に（2 行に折れて下の欄が画面の 4 割を取っていた・2026-12-02 ui-critic）
            compact={!isEmpty || isLargeText()}
          />
          )}
          {modeSheetOpen && (
            <AnswerModeSheet
              value={answerMode}
              onClose={() => setModeSheetOpen(false)}
              onSelect={(id) => { setScopeModeOverride(null); setAnswerMode(id); setModeSheetOpen(false); track('brain_answer_mode', { mode: id }); }}
            />
          )}
          {scopeSheetOpen && (
            <ScopeSheet
              books={books}
              userId={user?.id}
              pickTwo={scopeSheetOpen === 'pair'}
              initial={scopeSheetOpen === 'pair' ? [] : scopeIds}
              onClose={() => setScopeSheetOpen(false)}
              onApply={(ids) => { setScope(ids); setScopeSheetOpen(false); track('brain_scope_set', { count: ids.length }); }}
            />
          )}
          {/* 区切り線は相談相手の行の上に 1 本だけ（入力欄側の線は消す）。相談相手の行を隠している間は入力欄の上に 1 本。 */}
          {/* 🧵 過去の相談の続き（2026-10-08）: 入力欄の上に「〈相談の題〉の続き」の 1 行。× で外すと新しい相談に戻る。 */}
          {resumeThread && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', padding: '0 var(--space-4)', flexShrink: 0, borderTop: followups.length > 0 || !!regenLabel ? 'none' : '1px solid var(--separator)' }}>
              <p style={{ flex: 1, minWidth: 0, margin: 0, fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                「{resumeThread.title}」の続き{scopeIds.length > 0 ? `・${scopeLabelFor(scopeIds, books)}` : ''}
              </p>
              <button
                type="button"
                onClick={() => {
                  // 続きの会話の相談相手を残さず、続きを開く前の相談相手に戻す（2026-11-26）。
                  const prev = resumeThread;
                  clearConversation();
                  if (Array.isArray(prev?.prevScope)) setScope(prev.prevScope, prev.prevAuthor || null);
                  track('brain_continue', { action: 'cancel' });
                }}
                onMouseDown={(e) => { if (document.activeElement === inputRef.current) e.preventDefault(); }}
                disabled={busy}
                aria-label="続きをやめて、新しい相談にする"
                style={{ ...iconBtn, color: busy ? 'var(--text-3)' : 'var(--text-2)', marginRight: 'calc(-1 * var(--space-3))' }}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
          )}
          {/* 区切り線は入力欄のまとまりの上に 1 本（チップの行・空けた行があるときはその上の線だけ＝2 本にしない・2026-11-27 ui-critic） */}
          <div className="ai-input-area" style={(chrome.scopeBar && !outOfTokens && isEmpty) || resumeThread || followups.length > 0 || !!regenLabel || chipHoldH > 0 ? { borderTop: 'none' } : undefined}>
            {chrome.scopeBar && !resumeThread && !outOfTokens && !isEmpty && (
              <button
                type="button"
                onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setScopeMenu({ x: r.left + 8, y: r.top - 8 }); }}
                onMouseDown={(e) => { if (document.activeElement === inputRef.current) e.preventDefault(); }}
                disabled={busy}
                aria-haspopup="menu"
                aria-expanded={!!scopeMenu}
                aria-label={`相談相手と答え方（${scopeLabelFor(scopeIds, books)}${modeApplies ? `・${answerModeLabel(answerMode)}` : ''}）`}
                // 既定から変えているとき（絞った相談相手・本ごとに）は --accent-soft の面（BarChip と同じ）。
                style={{ ...iconBtn, flexShrink: 0, borderRadius: 'var(--radius)', background: scopeIds.length > 0 || (modeApplies && answerMode === 'perbook') ? 'var(--accent-soft)' : 'var(--fill)', color: busy ? 'var(--text-3)' : (scopeIds.length > 0 || (modeApplies && answerMode === 'perbook') ? 'var(--accent)' : 'var(--text-2)'), opacity: 1 }}
              >
                <SlidersHorizontal size="1.2em" aria-hidden="true" />
              </button>
            )}
            {scopeMenu && (
              <ContextMenu
                x={scopeMenu.x}
                y={scopeMenu.y}
                onClose={() => setScopeMenu(null)}
                items={[
                  { label: `相談相手：${scopeLabelFor(scopeIds, books)}`, onClick: () => setScopeSheetOpen(true) },
                  ...(modeApplies ? [{ label: `答え方：${answerModeLabel(answerMode)}`, onClick: () => setModeSheetOpen(true) }] : []),
                  ...(scopeIds.length > 0 ? [{ label: 'すべての本に戻す', onClick: () => setScope([]) }] : []),
                ]}
              />
            )}
            <textarea
              ref={inputRef}
              data-keep-focus-own=""
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onFocus={onInputFocus}
              onBlur={onInputBlur}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter' && (e.shiftKey || e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  ask();
                }
              }}
              placeholder={composerPlaceholder}
              rows={1}
              // 答えを書いている間も押せなくしない（disabled にすると入力欄からフォーカスが外れ、下のタブが
              // 出てきて入力欄がもう一度動いていた・2026-09-29）。送るのは答えが終わってから（ask が busy で止める）。
              maxLength={LIMITS.aiQuestion}
              aria-label="相談したいこと"
              // トークンを使い切って送れない間は、入力欄も押せない形（AI 選書と同じ・2026-10-11 リリース前の採点）。
            />
            {busy ? (
              // ストリーミング中は送信ボタンを「中止」に切り替える（その時点の内容で確定）。
              <button
                type="button"
                className="send-btn stop-btn"
                onMouseDown={(e) => { if (document.activeElement === inputRef.current) e.preventDefault(); }}
                onClick={stopStreaming}
                disabled={aborting}
                aria-label={aborting ? '止めています' : '答えを止める'}
                title={aborting ? '止めています…' : '答えを止める'}
              >
                <Square size={16} fill="currentColor" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                className="send-btn"
                // 押しても入力欄からフォーカスを外さない（外れると下のタブが遅れて出てきて、入力欄が
                // 「縮む → 押し上がる」の 2 回動いていた・2026-09-29。チャットと同じく入力欄はそのまま）。
                onMouseDown={(e) => { if (document.activeElement === inputRef.current) e.preventDefault(); }}
                onClick={() => ask()}
                // 今月の上限に達したら送れない（押せない主ボタンの見た目＝--fill の面・DESIGN §5）。
                disabled={!input.trim()}
                aria-label="送信"
                title="送信"
              >
                <ArrowUp size={20} strokeWidth={2.25} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}
      {usageOpen && (
        <TokenUsageSheet
          from="consult"
          onClose={() => setUsageOpen(false)}
          onAdd={() => { setUsageOpen(false); openTokenSheet(); }}
          onPlans={(reason) => { setUsageOpen(false); openPaywall(reason); }}
        />
      )}
    </div>
  );
}

// 🌱 相談相手が育ってきました（無料プランで自分のメモが 10 件たまったとき・1 回だけ）。
// 相談例の上に置く案内カード（DESIGN §5 の案内カード＝.card の面・アイコンなし）。右上の × で閉じる。
// 主ボタンは有料プランの画面を重ねて開く（reason 'grown'）。答えの途中には出さない（親が empty で決める）。
function TrialNudgeCard({ copy, onOpen, onDismiss, titleId = 'brain-nudge-title' }) {
  return (
    <section aria-labelledby={titleId} style={{ ...cardStyle, marginBottom: 'var(--space-6)' }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-2)' }}>
        {/* 見出しとして読み上げる（見た目は本文の大きさ・600 のまま） */}
        <h3 id={titleId} style={{ flex: 1, minWidth: 0, margin: 0, fontSize: 'var(--text-body)', fontWeight: 600, color: 'var(--text)', lineHeight: 1.5 }}>
          {copy.title}
        </h3>
        {/* 押せる範囲 44 のまま、負の余白で × の見た目をカードの余白 16 の角にそろえる */}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="閉じる"
          style={{ ...iconBtn, color: 'var(--text-3)', margin: 'calc(-1 * var(--space-3)) calc(-1 * var(--space-3)) calc(-1 * var(--space-3)) 0' }}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      <p style={{ margin: 'var(--space-1) 0 0', fontSize: 'var(--text-sub)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'auto-phrase', textWrap: 'pretty' }}>
        {/* 句読点ごとのまとまりで折り返す（「AI／選書」「を試せます。」のように語の途中で割れないように）。
            inline-block なので、文字を大きくして 1 行に収まらないまとまりだけは中で折り返す。 */}
        {(copy.body.match(/[^、。]+[、。]?|[、。]/g) || []).map((part, i) => (
          <span key={i} style={{ display: 'inline-block' }}>{part}</span>
        ))}
      </p>
      {copy.cta && (
        // 7 日間無料を使えない人（kind 'plan'）には塗りのボタンにしない＝画面の主役（相談を送る）より目立たせない（2026-10-12 ui-critic）
        <button type="button" onClick={onOpen} style={{ ...(copy.kind === 'plan' ? uiBtnGhost : uiBtnPrimary), marginTop: 'var(--space-3)' }}>
          {copy.cta}
        </button>
      )}
    </section>
  );
}

// 🧪 はじめての相談の答えのあとの 7 日間無料（lib/firstAnswerTrial.js・2026-10-08・実験）。
// 閉じられる 1 行のカード（DESIGN §5「閉じられる 1 行の案内」）: 面は案内カードと同じ・行全体が押せる（右に ›）・右端に ×。
// 押すと有料プランの画面（reason 'first_answer'）。題を立てない（答えのすぐ下で静かに 1 行）。
function FirstAnswerTrialCard({ text, onOpen, onDismiss, onSeen = null, style = null }) {
  // 画面に半分以上入ったら 1 回だけ onSeen（計測の shown＝実験の母数）。見えなくしている間（書いている間）は数えない。
  const ref = useRef(null);
  const hidden = style?.visibility === 'hidden';
  useEffect(() => {
    const el = ref.current;
    if (!el || !onSeen || hidden) return undefined;
    if (typeof IntersectionObserver === 'undefined') { onSeen(); return undefined; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { onSeen(); io.disconnect(); }
    }, { threshold: 0.5 });
    io.observe(el);
    return () => io.disconnect();
  }, [onSeen, hidden]);
  return (
    <section
      ref={ref}
      aria-hidden={hidden || undefined}
      aria-label="7 日間無料の案内"
      style={{ display: 'flex', alignItems: 'center', background: 'var(--surface)', border: '1px solid var(--separator)', borderRadius: 'var(--radius)', ...style }}
    >
      <button
        type="button"
        onClick={onOpen}
        tabIndex={hidden ? -1 : undefined}
        style={{
          flex: 1, minWidth: 0, minHeight: 44, display: 'flex', alignItems: 'center', gap: 'var(--space-2)',
          padding: 'var(--space-3) var(--space-2) var(--space-3) var(--space-4)', background: 'none', border: 'none', cursor: 'pointer',
          textAlign: 'left', color: 'var(--text)', fontSize: 'var(--text-sub)', fontWeight: 600, lineHeight: 1.5, fontFamily: 'inherit',
        }}
      >
        {/* 狭い画面で 2 行になるときは「、」の後ろで折り返す（「7 日間無料で」と「もっと話す」を離さない）。 */}
        <span style={{ flex: 1, minWidth: 0, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
          {(text.match(/[^、]+、?/g) || [text]).map((part, i) => (
            <span key={i} style={{ display: 'inline-block' }}>{withPhraseBreaks(part.replace('もっと話す', 'もっと\u2060話す'))}</span>
          ))}
        </span>
        {/* アイコンは文字の大きさに合わせる（15 の文字で 20 相当・DESIGN §5 文字の横のアイコンは em）。 */}
        <ChevronRight size="1.34em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
      </button>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="閉じる"
        tabIndex={hidden ? -1 : undefined}
        // 押せる範囲は 44 以上（文字を大きくしたら × と一緒に広がる）。
        style={{ ...iconBtn, minWidth: 44, minHeight: 44, width: '2.94em', height: '2.94em', fontSize: 'var(--text-sub)', color: 'var(--text-3)', flexShrink: 0, marginRight: 'var(--space-1)' }}
      >
        <X size="1.34em" aria-hidden="true" />
      </button>
    </section>
  );
}

// 📉 使い切った案内は、その月にはじめて見たときだけ全部を出し、次からは 1 行に縮める（2026-11-22 点検: 相談を開くたびに
//   大きな案内が会話の場所の上を取っていた）。月は端末の日付。端末に書けなければ毎回全部（今までどおり）。
const OUT_SEEN_KEY = 'orime.tokensOutSeen';
function outMonthKey() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }
function readOutSeen() { try { return window.localStorage.getItem(OUT_SEEN_KEY) === outMonthKey(); } catch { return false; } }
function markOutSeen() { try { window.localStorage.setItem(OUT_SEEN_KEY, outMonthKey()); } catch { /* ignore */ } }

// 縮めた 1 行（「今月のトークンは、ここまで。メモから探して答えます。」＋文字ボタン）。
function OutLine({ label, onOpen, style = null }) {
  return (
    <section aria-label="今月のトークンは、ここまで" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', ...style }}>
      <p style={{ margin: 0, fontSize: 'var(--text-sub)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
        {withPhraseBreaks(`${nextResetLabelJa()}まで、メモから探して答えます。`)}
      </p>
      {onOpen && <button type="button" onClick={onOpen} style={{ ...uiBtnLink, flexShrink: 0, marginRight: 'calc(-1 * var(--space-1))' }}>{label}</button>}
    </section>
  );
}

// 🎁 無料プランで今月のトークンを使い切ったときの案内カード（会話の場所のいちばん上・AI の答えの下で共通）。
// 2026-10-01: 相談はメモから探して答える（メモが答える相談・AI なし）ので、行き止まりの形（主ボタン「プランを見る」＋
//   「メモを検索して探す」）をやめ、そのことを 1 文で言い、「プランを見る」は文字ボタンに（押し付けない）。
// tokenAllowance: 来月 1 日に戻る量（はじめの月の人も来月は毎月の量）。
// cta: ボタンの文字（7 日間無料を使える人は「7 日間無料で試す」・ほかは「プランを見る」・2026-10-10）。
// trial（2026-10-20 オーナー「はじめての人が課金するような動線を徹底的に」）: 7 日間無料を使える人には、何ができるか
//   （AI の答え 約 15 回）を 1 行で添え、ボタンを塗りにする（すすめてよい ①＝無料のトークンを使い切った）。
//   使えない人（7 日間無料を使った・分からない）は今までどおり文字ボタン「プランを見る」（押し付けない）。
// primary: 主ボタンを塗りにするか（答えの「行動に追加」がまだ残っている下では枠のボタン＝塗りを 1 画面 1 つに）。
// afterAnswer: 答えの下に出すとき（「この相談の続きも」と、いまの会話の続きにつなげる）。
function FreeUsedCard({ tokenAllowance, onOpen, cta = 'プランを見る', trial = '', primary = true, afterAnswer = false, onUsage = null, style = null }) {
  return (
    <section aria-label="今月のトークンは、ここまで" style={{ ...cardStyle, ...style }}>
      <p style={{ margin: 0, fontSize: 'var(--text-body)', fontWeight: 600, color: 'var(--text)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
        {withPhraseBreaks('今月のトークンは、ここまでです')}
      </p>
      <p style={{ margin: 'var(--space-1) 0 0', fontSize: 'var(--text-sub)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
        <span style={{ whiteSpace: 'nowrap' }}>{nextResetLabelJa()}</span>に <span style={{ whiteSpace: 'nowrap' }}>{fmtTokens(tokenAllowance)} トークン</span>に戻ります。{withPhraseBreaks('それまでは、あなたのメモから探して答えます。')}
      </p>
      {trial ? (
        <>
          <p style={{ margin: 'var(--space-3) 0 0', fontSize: 'var(--text-sub)', color: 'var(--text)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
            {/* 7 日間の量と、そのあと毎月の量を事実だけで並べる（煽らない・2026-10-20 ui-critic） */}
            {afterAnswer && withPhraseBreaks('この相談の続きも、')}{withPhraseBreaks(`${trial}なら`)} <span style={{ whiteSpace: 'nowrap' }}>AI の答え {answerCountLabel(TRIAL_TOKENS)}、</span><span style={{ whiteSpace: 'nowrap' }}>その後はプランで</span><span style={{ whiteSpace: 'nowrap' }}>毎月 {answerCountLabel(PLAN_TOKENS)}。</span>
          </p>
          <button type="button" onClick={onOpen} style={{ ...(primary ? uiBtnPrimary : uiBtnGhost), marginTop: 'var(--space-3)' }}>
            {cta}
          </button>
        </>
      ) : (
        <button type="button" onClick={onOpen} style={{ ...uiBtnLink, marginTop: 'var(--space-1)', marginLeft: 'calc(-1 * var(--space-1))' }}>
          {cta}
        </button>
      )}
      {/* 使い切ると相談の上の行の残りの数が消えるので、トークンの使い方の入口をここにも（プランの人の案内と同じ・2026-11-17 点検）。
          そろえ方は上のボタンに合わせる: 幅いっぱいの主ボタンの下は幅いっぱいの中央（プランの人の案内 TokensOutCard と同じ）、
          文字ボタン「プランを見る」の下は左（2026-11-23 点検: 同じ文字ボタンが案内ごとに左・中央と食い違っていた）。 */}
      {onUsage && (
        <button type="button" onClick={onUsage} style={trial
          ? { ...uiBtnLinkQuiet, width: '100%', marginTop: 'var(--space-2)', marginBottom: 'calc(-1 * var(--space-3))' }
          : { ...uiBtnLinkQuiet, display: 'flex', width: 'fit-content', marginTop: 'var(--space-1)', marginLeft: 'calc(-1 * var(--space-1))', marginBottom: 'calc(-1 * var(--space-3))' }}>
          トークンの使い方を見る
        </button>
      )}
    </section>
  );
}

// 過去の相談の「この相談の続きを聞く」で持ってきた前の相談（会話のいちばん上）。
// 小さな見出し「前の相談の続き」→ カード（相談の日付・相談の文・そのときの結論を 3 行まで）。
function CarryCard({ carry, onCancel }) {
  const conclusion = (parseAnswer(carry.answer)?.conclusion || String(carry.answer || '').split('\n').find((l) => l.trim()) || '').replace(/\*\*/g, '');
  const d = carry.at ? new Date(carry.at) : null;
  const when = d && !Number.isNaN(d.getTime()) ? `${d.getMonth() + 1}月${d.getDate()}日` : '';
  return (
    <section aria-label="前の相談の続き">
      <p style={{ ...groupTitle, margin: '0 0 var(--space-2)' }}>前の相談の続き</p>
      <div style={{ ...cardStyle, position: 'relative' }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-2)' }}>
          <p style={{ flex: 1, minWidth: 0, margin: 0, fontSize: 'var(--text-sub)', fontWeight: 600, color: 'var(--text)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
            {when && <span style={{ display: 'block', fontSize: 'var(--text-meta)', fontWeight: 400, color: 'var(--text-2)' }}>{when}の相談</span>}
            {withPhraseBreaks(carry.question)}
          </p>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="続きの相談をやめる"
              style={{ ...iconBtn, color: 'var(--text-3)', margin: 'calc(-1 * var(--space-3)) calc(-1 * var(--space-3)) calc(-1 * var(--space-3)) 0' }}
            >
              <X size={20} aria-hidden="true" />
            </button>
          )}
        </div>
        {conclusion && (
          <p style={{ ...readText, margin: 'var(--space-2) 0 0', display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 3, overflow: 'hidden' }}>
            {renderBoldInline(conclusion)}
          </p>
        )}
      </div>
    </section>
  );
}

// 🪙➕ プランの人（有料・無料期間）がトークンを使い切って、まだ話していないときの案内カードは
//   components/TokensOutCard.jsx（AI 選書と共通・2026-10-04）。押せない相談例の代わりに、会話の場所の一番上に置く（SPEC §3）。

// 🔎 トークンを使い切ったときの脇役の文字ボタン（振り返り › メモを、相談の言葉を入れて開く）。
function SearchMemosLink({ onClick }) {
  return (
    // 使い切ったカードの脇役（主は「トークンを追加」）なので控えめな文字ボタン（2026-10-11 ui-critic）。
    <button type="button" onClick={onClick} style={{ ...uiBtnLinkQuiet, width: '100%', marginTop: 'var(--space-2)' }}>
      メモを検索して探す
    </button>
  );
}

// 過去の相談を読み込むあいだの形（相談の吹き出し＋答えのカードを 2 組）。
function HistorySkeleton() {
  return (
    <div role="status" aria-label="読み込み中" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      {[0, 1].map((i) => (
        <div key={i} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <SkeletonBlock width="70%" height={56} radius="var(--radius)" style={{ alignSelf: 'flex-end' }} />
          {/* 答えは本物と同じ枠（左に相手のアイコンの列 40＝ANSWER_COLUMN の空き → 名前の行 13×1.5 → カード・2026-10-04）。 */}
          <div style={{ marginLeft: ANSWER_COLUMN, display: 'flex', flexDirection: 'column' }}>
            <SkeletonBlock width={96} height="calc(var(--text-meta) * 1.5)" radius="var(--radius)" style={{ marginBottom: 'var(--space-1)' }} />
            <div style={{ ...cardStyle, display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
              <SkeletonBlock width="92%" height={16} radius="var(--radius)" />
              <SkeletonBlock width="80%" height={16} radius="var(--radius)" />
              <SkeletonBlock width="56%" height={16} radius="var(--radius)" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function prefersReducedMotion() {
  try { return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true; } catch { return false; }
}

// 会話欄（el）で、いちばん新しい答えの前の「自分の相談の吹き出し」を上端（余白 16）に合わせる scrollTop。
// 相談が長すぎて答えが画面の下に隠れてしまうとき（欄の 4 割以上）・直前が相談でないとき（別の角度で答える）は、
// 答えの先頭に合わせる。送れる範囲に収める。答えが無ければ null。
// 送った直後で答えの吹き出しがまだ無いときは、その相談の吹き出し（前の答えに合わせて 2 段で動かさない）。
// 会話の欄の中で、いちばん新しい「明日からできる一歩」の箱（[data-next-step]）が欄の下に隠れていたら、
// 欄だけを送って見せる（ページ全体は動かさない）。答えの名前の行から箱まで収まるなら名前の行を上端に、
// 収まらなければ scrollIntoView の block: 'nearest' と同じ最小限の送り。
function revealLastNextStep(el) {
  if (!el) return;
  const boxes = el.querySelectorAll('[data-next-step], [data-ask-box]');
  const box = boxes[boxes.length - 1];
  if (!box) return;
  const r0 = box.getBoundingClientRect();
  const c = el.getBoundingClientRect();
  const gap = parseFloat(getComputedStyle(el).getPropertyValue('--space-4')) || 16;
  // 箱の下の 1 行（「あなたのメモ N 件から答えました」）まで入るなら、答えのまとまりの下端まで見せる
  //   （箱の下端で止めると、その行が入力欄の線で文字の途中から切れていた・2026-11-27 ui-critic）。
  const turnEl = box.closest('[data-turn]');
  const tb = turnEl ? turnEl.getBoundingClientRect().bottom : r0.bottom;
  const r = { top: r0.top, bottom: tb > r0.bottom && tb - r0.top + gap * 2 <= c.height ? tb : r0.bottom };
  if (r.bottom + gap <= c.bottom) return; // もう見えている
  // 答えの入れ物（data-turn＝名前の行から）の上端に揃えても箱が収まるなら、そこへ送る
  // （最小限の送りだと名前の行が文字の途中で切れて見えた・2026-09-30 ui-critic）。
  const turn = box.closest('[data-turn]');
  if (turn) {
    const toTurn = turn.getBoundingClientRect().top - c.top - gap;
    if (toTurn > 0 && r.bottom - toTurn + gap <= c.bottom) {
      el.scrollTo({ top: el.scrollTop + toTurn, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      return;
    }
  }
  let delta = r.bottom + gap - c.bottom;
  if (r.top - delta < c.top) delta = r.top - c.top - gap; // 箱が欄より高いときは上端を見せる
  if (Math.abs(delta) < 1) return;
  el.scrollTo({ top: el.scrollTop + delta, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

function alignTarget(el) {
  const answers = el.querySelectorAll('[aria-label="相談への答え"]');
  const last = answers[answers.length - 1];
  const questions = el.querySelectorAll('[aria-label="あなたの相談"]');
  const lastQ = questions[questions.length - 1];
  if (lastQ && (!last || !(lastQ.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_FOLLOWING))) return lastQ;
  if (!last) return null;
  // 答えは 1 つずつ data-turn の入れ物に入っている（語り口の一行と答えをまとめる・2026-09-30）。
  // 直前の入れ物の中の相談の吹き出しを探し、答えに合わせるときは入れ物ごと（上の一行を半分に切らない）。
  const turn = last.closest('[data-turn]');
  const q = turn?.previousElementSibling?.querySelector('[aria-label="あなたの相談"]') || null;
  const isQ = !!q;
  return isQ && q.offsetHeight < el.clientHeight * 0.4 ? q : (turn || last);
}

function questionAlignTop(el) {
  const target = alignTarget(el);
  if (!target) return null;
  const gap = parseFloat(getComputedStyle(el).getPropertyValue('--space-4')) || 16;
  const top = target.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop - gap;
  return Math.max(0, Math.min(top, el.scrollHeight - el.clientHeight));
}

const STAGE_LABEL = {
  search: 'メモを探しています…',
  generate: '答えを書いています…',
};

// 『』「」の前後に AI が入れがちな空白（「と 『本』 p.95」）を詰める。改行は残す。
// ページの書き方は画面と同じ「p.95」に揃える（以前の答え・履歴に残る「P.95」も）。
function tidyQuotes(text) {
  return String(text || '')
    .replace(/[ \u3000]+([『「])/g, '$1')
    .replace(/([』」])[ \u3000]+/g, '$1')
    .replace(/(^|[^A-Za-z])P\.\s?(\d)/g, '$1p.$2');
}

// **bold** の軽量インラインパーサ。
// 文節の切れ目でだけ折り返す版（明日からできる一歩など・keep-all と一緒に使う・2026-09-30）。
// 数と単位の間の空き（「1 回」「1 行」）では折り返さない（「を 1／回だけ」と割れていた）。
const keepNumberUnit = (t) => String(t ?? '').replace(/(\d) (?=[回件冊行つ日週分秒時年人度個枚ページか])/g, '$1\u00a0');
function renderBoldPhrased(raw) {
  const parts = renderBoldInline(raw);
  const list = Array.isArray(parts) ? parts : [parts];
  return list.map((part, i) => {
    if (typeof part === 'string') return <span key={`p${i}`}>{withPhraseBreaks(keepNumberUnit(part))}</span>;
    if (part && part.type === 'strong') return <strong key={`p${i}`} style={part.props.style}>{withPhraseBreaks(keepNumberUnit(part.props.children))}</strong>;
    return part;
  });
}

function renderBoldInline(raw) {
  const text = tidyQuotes(raw);
  const parts = [];
  let cursor = 0;
  const re = /\*\*([^*]+)\*\*/g;
  let m;
  let i = 0;
  while ((m = re.exec(text)) !== null) {
    if (m.index > cursor) parts.push(text.slice(cursor, m.index));
    parts.push(<strong key={i} style={{ fontWeight: 600 }}>{m[1]}</strong>);
    cursor = m.index + m[0].length;
    i += 1;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts.length ? parts : text;
}

// 『「（ で始まる段落・チップは、行頭の開き括弧の字の幅を半分にする（halt・2026-11-23 点検「開き括弧が左にはみ出す」）。
//   前は 1 行目を 0.5em 左へ出していた（textIndent）が、括弧の墨の位置は書体で違い、かなで始まる 2 行目より左に出て見えた。
//   AI 選書の本のカードの書名（『 を halt・2026-11-18 ui-critic）と同じ決まりにそろえる。halt の無い書体では全角のまま（はみ出さない）。
//   先頭の太字（<strong>）・Fragment の中の最初の文字も見る。
const HALT = { fontFeatureSettings: '"halt"' };
const LEAD_OPEN_RE = /^(\s*)([『「（])/;
export function haltLead(node) {
  if (typeof node === 'string') {
    const m = node.match(LEAD_OPEN_RE);
    if (!m) return node;
    return <>{m[1]}<span style={HALT}>{m[2]}</span>{node.slice(m[0].length)}</>;
  }
  if (Array.isArray(node)) {
    if (!node.length) return node;
    const head = haltLead(node[0]);
    return head === node[0] ? node : [<Fragment key="halt-lead">{head}</Fragment>, ...node.slice(1)];
  }
  if (node && typeof node === 'object' && node.props && node.props.children != null && (node.type === 'strong' || node.type === 'span' || node.type === Fragment)) {
    const inner = haltLead(node.props.children);
    return inner === node.props.children ? node : cloneElement(node, undefined, inner);
  }
  return node;
}

// 以前の答え（履歴）の末尾に付いていた内部向けの注記「（参照: 10/43 件、内訳: …）」。
const REF_NOTE_RE = /^（参照:[^）]*）$/;

// 見出し（【】）の無い回答（旧形式・エラー文など）はそのまま段落で。
// gap: 段落の間（ふつうは 8。本ごとの視点を段落のまま見せるときは 1 冊ごとの区切りなので 16）。
function PlainAnswer({ text, gap = 'var(--space-2)' }) {
  return (
    <>
      {(text || '').split('\n').filter((l) => l.trim() && !REF_NOTE_RE.test(l.trim())).map((line, idx) => {
        // Markdown の見出し記号・箇条書き記号をそのまま見せない（「- 『…』」→「・『…』」）
        const shown = glueShortTitles(line.replace(/^【(.+?)】\s*/, '$1：').replace(/^\s*#{1,6}\s*/, '').replace(/^\s*[-*]\s+/, '・'));
        // 「・」で始まる行はぶら下げ（折り返した 2 行目を「・」の後ろの文字の頭に揃える）。
        const bullet = /^\s*・/.test(shown);
        return (
          <p key={idx} style={{ margin: idx ? `${gap} 0 0` : 0, ...(bullet ? { paddingLeft: '1em', textIndent: '-1em' } : null) }}>
            {bullet ? renderBoldInline(shown.trimStart()) : haltLead(renderBoldInline(shown))}
          </p>
        );
      })}
    </>
  );
}

// 回答（【結論】【参照した本のメモ】【あなたの状況に合わせた解釈】【あなたに聞きたいこと】か【明日からできる 1 つの行動】）を
// 「結論 → 聞きたいこと／明日の一歩 → 根拠（畳む）」の順に組み替える（SPEC §3: 結論と、次にすることを先に）。
// 🎯 行動は会話で決める（2026-09-30）: 最初の答えは【あなたに聞きたいこと】（問い 1 文＋候補「・…」）で終わる。
//   question＝問い（カードに出す）・replies＝候補（入力欄の上の返事のチップ）。前の形の答え（一歩つき）はこれまでどおり action。
// 見出しが 1 つも取れなければ null（→ PlainAnswer）。
// ⚡ 同じ答えを描き直すたびに組み替え直さない（入力の 1 文字ごと・答えの流れる 1 コマごとに全部の答えを
//   組み替えていた・2026-11-20）。答えの文ごとに覚える（古いものから捨てる・流れている途中の文も入るので 300 件まで）。
const parsedAnswerCache = new Map();
export function parseAnswer(text) {
  const key = String(text || '');
  if (parsedAnswerCache.has(key)) return parsedAnswerCache.get(key);
  const out = parseAnswerUncached(key);
  parsedAnswerCache.set(key, out);
  if (parsedAnswerCache.size > 300) parsedAnswerCache.delete(parsedAnswerCache.keys().next().value);
  return out;
}

function parseAnswerUncached(text) {
  const src = String(text || '');
  const notes = [];
  const body = src
    .split('\n')
    .filter((line) => {
      const t = line.trim();
      // 以前の答えに付いていた内部向けの「（参照: 10/43 件、内訳: …）」は見せない（2026-09-27）。
      if (REF_NOTE_RE.test(t)) return false;
      if (/^—\s/.test(t)) { notes.push(t.replace(/^—\s*/, '')); return false; }
      return true;
    })
    .join('\n');
  const sections = {};
  let key = null;
  let actionLabel = '明日からできる一歩';
  const lines = body.split('\n');
  // 書いている途中の、まだ閉じていない見出し（「【参照した本のメモ」）は本文に混ぜない（1〜2 秒見えて壊れて見えた・2026-10-30 点検）。
  if (lines.length && /^\s*【[^】]*$/.test(lines[lines.length - 1])) lines.pop();
  lines.forEach((line) => {
    const h = line.match(/^\s*【(.+?)】\s*(.*)$/);
    if (h) {
      const name = h[1];
      key = /結論/.test(name) ? 'conclusion'
        : /本ごと/.test(name) ? 'books'
        : /(共通点|違い)/.test(name) ? 'compare'
        : /参照/.test(name) ? 'refs'
        : /解釈/.test(name) ? 'interp'
        : /聞きたい/.test(name) ? 'ask'
        : /(明日|行動|一歩|心に残る)/.test(name) ? 'action'
        : 'other';
      // 小説など行動がそぐわない問いでは見出しが「心に残るもの」になる（prompts の規約）。
      if (key === 'action' && !/明日/.test(name)) actionLabel = name;
      sections[key] = sections[key] || [];
      if (h[2]) sections[key].push(h[2]);
      return;
    }
    if (key) (sections[key] = sections[key] || []).push(line);
  });
  const join = (k) => (sections[k] || []).join('\n').replace(/^\s+|\s+$/g, '').replace(/\n{3,}/g, '\n\n');
  const conclusion = join('conclusion');
  if (!conclusion) return null;
  // 一歩は最初の段落だけ。後ろに続く補足（お試しモードの注記など）は note へ。
  const [actionHead, ...actionRest] = join('action').replace(/^[\s:：・\-*>]+/, '').split(/\n\s*\n/);
  // 🎯 【あなたに聞きたいこと】の問いと候補（候補の後ろの段落＝お試しの注記などは note へ）
  const ask = sections.ask ? parseAskSection(join('ask')) : null;
  // 📚 答え方「本ごとに」（【本ごとの視点】があるときだけ books を返す。無ければ null＝いつもの答え）
  const bookViews = sections.books ? parseBookViews(join('books')) : null;
  return {
    // 引用の入れ子（「…「…」…」）は中を『』に（nestQuotes・2026-11-18）。
    conclusion: nestQuotes(conclusion),
    refs: join('refs'),
    interp: nestQuotes(join('interp')),
    action: nestQuotes((actionHead || '').trim()),
    actionLabel,
    question: ask ? nestQuotes(ask.question) : '',
    replies: ask ? ask.replies : [],
    note: [...actionRest.map((t) => t.trim()).filter(Boolean), ...(ask && ask.rest ? [ask.rest] : []), ...notes].join('\n'),
    books: bookViews ? bookViews.books : null,
    // ◆ の形が崩れて本を 1 冊も取り出せなかったときは、その節をそのまま段落で見せる（捨てない）
    booksRaw: bookViews && bookViews.books.length === 0 ? join('books') : '',
    // （本を取り出せなかったときは節まるごとが booksRaw に入るので、同じ文を前置きとして二重に出さない）
    booksLead: bookViews && bookViews.books.length > 0 ? bookViews.lead : '',
    compare: join('compare'),
  };
}

// 【本ごとの視点】の中身を本ごとに分ける。
//   ◆『書名』｜著者
//   視点：…（続く行も視点に足す）
//   根拠：p.25「…」
// 書いている途中（閉じていない『）でも、その時点までの書名で 1 冊として返す。
export function parseBookViews(text) {
  const books = [];
  const lead = [];
  let cur = null;
  let field = 'view';
  const add = (a, b) => (a ? `${a}\n${b}` : b);
  String(text || '').split('\n').forEach((raw) => {
    const line = raw.trim();
    if (!line) return;
    const h = line.match(/^(?:[-*・]\s*)?[◆◇■]\s*(.*)$/);
    if (h) {
      const rest = h[1].trim();
      let title = '';
      let author = '';
      // titleDone: 書名が書き終わっている（『』が閉じた・「｜」で著者に進んだ・次の行が来た）＝本棚の本か確かめてよい
      let titleDone = false;
      const closed = rest.match(/^『([^』]*)』(.*)$/);
      if (closed) { title = closed[1]; author = closed[2]; titleDone = true; }
      else if (rest.startsWith('『')) title = rest.slice(1);
      else { const [t, ...a] = rest.split(/[｜|]/); title = t; author = a.join(' '); titleDone = a.length > 0; }
      author = author.replace(/^[\s｜|／/:：・\-—（(]+/, '').replace(/[)）]\s*$/, '').trim();
      cur = { title: title.replace(/\*\*/g, '').trim(), author, view: '', basis: '', page: null, titleDone };
      books.push(cur);
      field = 'view';
      return;
    }
    if (!cur) { lead.push(line); return; }
    cur.titleDone = true; // 次の行が来た＝書名の行は書き終わった
    const f = line.match(/^(?:[-*・]\s*)?(?:\*\*)?(視点|根拠|引用)(?:\*\*)?\s*[：:]\s*(.*)$/);
    if (f) {
      field = f[1] === '視点' ? 'view' : 'basis';
      if (f[2]) cur[field] = add(cur[field], f[2]);
      return;
    }
    cur[field] = add(cur[field], line);
  });
  const out = books.filter((b) => b.title || b.view);
  out.forEach((b) => {
    // 視点の書き出しの「『書名』の視点では、」は見出しの繰り返しなので外す。
    b.view = stripViewLead(b.view, b.title);
    const pm = b.basis.match(/(?:^|[^A-Za-z])[pP]\.?\s*(\d+)/);
    b.page = pm ? Number(pm[1]) : null;
  });
  return { books: out, lead: lead.join('\n') };
}

// 「『書名』の視点では、」「『書名』では、」など、見出しと同じ書名で始まる書き出しを外す。
function stripViewLead(view, title) {
  const v = String(view || '');
  const t = String(title || '').trim();
  if (!t || !v.startsWith(`『${t}』`)) return v;
  const rest = v.slice(t.length + 2);
  const m = rest.match(/^(?:の視点(?:では|から(?:見ると|は)?|で)?|では|からは|から見ると)[、,，]\s*/);
  return m ? rest.slice(m[0].length) : v;
}

// 答えの直前の相談（本ごとの答えの「この本にくわしく聞く」で、同じ相談をその本に聞き直すため）。
function precedingQuestion(list, idx) {
  for (let j = idx - 1; j >= 0; j -= 1) if (list[j].role === 'user') return list[j].content || '';
  return '';
}

// 回答末尾の「【明日からできる 1 つの行動】」セクション本文を取り出す。
// 見出しが崩れても空振りしないよう、見出しが無ければ「行動」を含む最終文へ。
function extractActionLine(text) {
  if (!text || typeof text !== 'string') return '';
  const m = text.match(/【\s*明日からできる[^】]*】\s*([\s\S]*?)(?:\n\s*【|\n\s*（参照:|REFS_START|$)/);
  let body = m ? m[1] : '';
  if (!body) {
    // フォールバック: 「明日からできる」を含む行以降を拾う。
    const idx = text.indexOf('明日からできる');
    if (idx !== -1) body = text.slice(idx).replace(/^明日からできる[^\n:：]*[:：]?/, '');
  }
  return body
    .replace(/^[\s:：・\-*>]+/, '')
    .split(/\n\s*\n/)[0]
    .replace(/\s*\n\s*/g, ' ')
    .replace(/\*\*/g, '')
    .trim()
    .slice(0, 280);
}

// チャット回答の参照（📚 著者『書名』…）から、行動を紐づける本を解決する。
// クロスブックなので最初に一致した本へ。完全一致 → 部分一致の順。
// いちばんの根拠が自分の学び（💡・本に結びつかない学びログ）なら、2 つ目の根拠の本に勝手に付けない
// （null を返す＝本を選ぶシートで、行動の文を入れたまま本を選んでもらう・2026-09-29）。
function resolveActionBookId(refs, books) {
  if (!Array.isArray(refs) || !Array.isArray(books) || books.length === 0) return null;
  if (refs.length > 0 && String(refs[0]).trim().startsWith('💡')) return null;
  for (const r of refs) {
    const id = resolveRefBookId(r, books);
    if (id) return id;
  }
  return null;
}

// 単一の参照文字列（📚 著者『書名』…）から本 ID を解決する。解決できた参照だけ
// タップで本へ飛べるリンクにする（「本当に私の記録から答えている」を確認できる）。
function resolveRefBookId(ref, books) {
  if (!Array.isArray(books) || books.length === 0) return null;
  const tm = String(ref).match(/『([^』]+)』/);
  if (!tm) return null;
  const title = tm[1].trim();
  if (!title) return null;
  const exact = books.find((b) => (b.title || '').trim() === title);
  if (exact) return exact.id;
  const partial = books.find((b) => (b.title || '').trim() && title.includes((b.title || '').trim()));
  return partial ? partial.id : null;
}

// 学びの記録日（'YYYY-MM-DD'）→「（9月29日）」。分からなければ空。
function learningDateLabel(d) {
  const m = String(d || '').match(/^\d{4}-(\d{2})-(\d{2})/);
  return m ? `（${Number(m[1])}月${Number(m[2])}日）` : '';
}

// 参照の先頭の絵文字（📚 📖 💡）は外す（DESIGN §3: 絵文字をアイコン代わりにしない）。
function refText(r) {
  return String(r || '').replace(/^[^\p{L}\p{N}『「(（]+/u, '').trim();
}

// 参照 1 件を 2 行に: 1 行目『書名』（長ければ …）、2 行目 著者・ページ（付随情報）。
function RefLines({ r }) {
  const t = tidyQuotes(refText(r));
  // 学びの参照「自分の学び (2026-08-15 / 仕事)」は、根拠の表示と同じ「自分の学び（8月15日）」に（カテゴリは 2 行目）。
  const lm = t.match(/^自分の学び\s*[（(]\s*(\d{4}-\d{2}-\d{2})?\s*(?:[/／]\s*([^)）]*))?[)）]/);
  if (lm) {
    const cat = String(lm[2] || '').trim();
    return (
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{`自分の学び${learningDateLabel(lm[1])}`}</span>
        {cat && <span style={{ fontSize: 'var(--text-meta)', color: 'var(--text-2)', fontWeight: 400 }}>{cat}</span>}
      </span>
    );
  }
  const m = t.match(/^(.*?)(『[^』]+』)(.*)$/);
  const title = m ? m[2] : t;
  const meta = m ? [m[1], m[3]].map((x) => x.trim()).filter(Boolean) : [];
  return (
    <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      {/* 『 はぶら下げる（かぎ括弧の空きの分だけ左へ出して、文字の端を揃える）。 */}
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', ...(title.startsWith('『') ? { marginLeft: '-0.5em' } : null) }}>{title}</span>
      {meta.length > 0 && (
        <span style={{ display: 'flex', flexWrap: 'wrap', columnGap: 'var(--space-2)', fontSize: 'var(--text-meta)', color: 'var(--text-2)', fontWeight: 400 }}>
          {meta.map((x, i) => <span key={i}>{x}</span>)}
        </span>
      )}
    </span>
  );
}

// 案内文の「10月1日」を途中で改行させない。
function renderNoticeText(text) {
  const parts = String(text || '').split(/(\d{1,2}月\d{1,2}日)/);
  return parts.map((p, i) => (/^\d{1,2}月\d{1,2}日$/.test(p) ? <span key={i} style={{ whiteSpace: 'nowrap' }}>{p}</span> : p));
}

// 📚 本ごとの答えの 1 冊分（DESIGN §5 カード）。書名と著者はカードの上の名前の行（PartnerRow・表紙のアイコンつき）→
// 視点（読む文章＝明朝 18）→ 根拠 13/--text-2（p.N「メモの一節」）→ 文字ボタン「この本にくわしく聞く」。
function PerBookCard({ book, streaming, onAsk, askBusy, basisCheck = null, showTitle = false }) {
  const cursor = streaming ? <span className="streaming-cursor" aria-hidden="true" /> : null;
  // 根拠の引用がメモと一致しなかったとき（evidenceCheck.js）は、引用を外してページだけ残し、その旨を書く。
  const basisNg = basisCheck?.s === 'ng';
  // その本のメモに無い・一致したメモと違うページ（w・2026-10-04）は根拠の文から外し、一致したメモのページがあればそれに替える
  // （作ったページを見せない）。
  const basisRaw0 = tidyQuotes(String(book.basis || '').replace(/\*\*/g, ''));
  const basisRaw = basisCheck?.w
    ? `${Number.isFinite(basisCheck.p) ? `p.${basisCheck.p}` : ''}${stripPageRefs(basisRaw0)}`
    : basisRaw0;
  const basis = basisNg ? stripQuotes(basisRaw) : basisRaw;
  return (
    <article aria-label={`『${book.title}』の視点`} style={cardStyle}>
      {/* 書名と著者は、カードの上の名前の行（「著者『書名』」・表紙のアイコンつき・PartnerRow）に出す（2026-09-30）。
          語り口の答えは名前の行が「著者名（本の語り口で・AI）」なので、書名をカードの 1 行目に（『 はぶら下げる）。 */}
      {showTitle && book.title && (
        <p style={{ margin: '0 0 var(--space-2)', fontSize: 'var(--text-body)', fontWeight: 600, color: 'var(--text)', lineHeight: 1.3, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}><span style={HALT}>『</span>{withPhraseBreaks(book.title)}』</p>
      )}
      {book.view && (
        <div style={readText}>
          {book.view.split('\n').filter((l) => l.trim()).map((l, i, arr) => (
            <p key={i} style={{ margin: i ? 'var(--space-2) 0 0' : 0 }}>{haltLead(renderBoldInline(l))}{!basis && i === arr.length - 1 && cursor}</p>
          ))}
        </div>
      )}
      {(basis || basisNg) && (
        <p style={{ margin: book.view ? 'var(--space-2) 0 0' : 0, fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>
          {basis}{basisNg && <>{basis ? '　' : ''}メモと一致しない引用は表示していません</>}{cursor}
        </p>
      )}
      {!book.view && !basis && !basisNg && cursor}
      {onAsk && (
        // 文字の端をカードの内側の余白（16）にそろえる（btnLink の左右 4 を負の余白で打ち消す）。
        <button
          type="button"
          onClick={onAsk}
          disabled={askBusy}
          style={{ ...uiBtnLink, margin: 'var(--space-2) 0 calc(-1 * var(--space-2)) calc(-1 * var(--space-1))', ...(askBusy ? { color: 'var(--text-3)', opacity: 1, cursor: 'default' } : null) }}
        >
          この本にくわしく聞く
        </button>
      )}
    </article>
  );
}

// 「✓ 行動に追加しました（期限は明日）見る」。狭い幅で折り返しても「見る」だけが次の行に落ちないよう、
// 「（期限は明日）見る」をひとまとまり（nowrap）にする。「見る」は押せる範囲 44×44（幅も 44・2026-09-30）のまま、上下の負の余白で行の高さを変えない。
// ✓ は 2 行になっても 1 行目の高さの中央に置く。
// deadline: null = 明日（既定）。本を選んで追加するときに期限を変えたら、その期限（'' = 期限なし・2026-09-30）。
// focus: 追加した行動（{ bookId, text }）。「見る」で行動の一覧のその行まで送る（2026-09-30）。
// already: 前に（ほかの画面で）足した答えを開き直したとき＝「行動に追加済み」（期限は書かない・画面を送らない・2026-10-09）。
// onUndo: 「元に戻す」（いま足した行動を消す・控えめな文字ボタン＝次の一歩は「見る」・2026-11-23）。already のときは出さない。
function ActionAddedNote({ onOpenActions, deadline = null, focus = null, already = false, onUndo = null, undoBusy = false }) {
  const deadlineText = already ? ''
    : deadline == null ? '（期限は明日）'
    : deadline ? `（期限は${Number(deadline.slice(5, 7))}月${Number(deadline.slice(8, 10))}日）` : '';
  // 出たら、画面の外（下）に隠れないよう最小限だけ送って見せる（キーボードや下の欄に隠れていた・2026-09-29）。
  const ref = useRef(null);
  useEffect(() => {
    if (already) return;
    revealInScroller(ref.current);
  }, []);
  return (
    <p ref={ref} role={already ? undefined : 'status'} style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-1)', minHeight: 'var(--tap-min)', boxSizing: 'border-box', paddingBlock: 'calc((var(--tap-min) - 1.5em) / 2)', margin: 'var(--space-3) 0 0', fontSize: 'var(--text-sub)', fontWeight: 600, lineHeight: 1.5, color: 'var(--success)' }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', height: '1.5em', flexShrink: 0 }}>
        <Check size="1.1em" aria-hidden="true" />
      </span>
      <span style={{ minWidth: 0 }}>
        {/* 文字が大きいと「追加しまし／た」と割れていたので文節の切れ目で（2026-11-23） */}
        {withPhraseBreaks(already ? '行動に追加済み' : '行動に追加しました')}
        {/* かっこは詰める（palt）: 行頭に来ても左が空いて見えず、「）」と「見る」の間も空きすぎない。 */}
        <span style={{ whiteSpace: 'nowrap' }}>
          {deadlineText && <span style={{ fontFeatureSettings: '"palt"' }}>{deadlineText}</span>}
          {/* 入った先（振り返り › 行動）をその場で見られる（2026-09-29）。左右 4 の内側余白が文字との間になる。 */}
          {onOpenActions && (
            <button type="button" onClick={() => onOpenActions(focus)} aria-label="追加した行動を見る" style={{ ...uiBtnLink, minWidth: 'var(--tap-min)', justifyContent: 'center', verticalAlign: 'middle', marginBlock: 'calc((1.5em - var(--tap-min)) / 2)' }}>見る</button>
          )}
        </span>
        {/* 「見る」の後ろ（狭いときは「元に戻す」ごと次の行へ・割らない）。 */}
        {!already && onUndo && (
          <>
            {' '}
            <button type="button" onClick={onUndo} disabled={undoBusy} aria-label="追加した行動を取り消す" style={{ ...uiBtnLinkQuiet, display: 'inline-flex', whiteSpace: 'nowrap', minWidth: 'var(--tap-min)', justifyContent: 'center', verticalAlign: 'middle', marginBlock: 'calc((1.5em - var(--tap-min)) / 2)', ...(undoBusy ? { color: 'var(--text-3)', cursor: 'default' } : null) }}>元に戻す</button>
          </>
        )}
      </span>
    </p>
  );
}

// 🎯 この答えの一歩を行動に入れるときの文（handleAnswerToAction・本を選ぶシートと同じ形）。
function answerActionText(content, question) {
  const line = extractActionLine(content);
  if (!line) return '';
  return stripScenePrefix(answerStepToAction(standaloneAction(line, question, LIMITS.actionText)));
}

// 🎯 前に（ほかの画面・ほかの端末で）この答えから行動を足したか（lib/consultActionAdded.js・2026-10-09）。
function answerActionAddedBefore(message, question, actions) {
  const text = answerActionText(message?.content, question);
  if (!text) return false;
  return answerActionStatus({ answerId: message.id, actionText: text, actions }).added;
}

function ChatMessage({ message, onOpenBook, stage, slow = false, books, actions = null, onAddAction, onAddActionPickBook, onRetry, onWriteLearning, showTime = false, question = '', onAskBook = null, askBusy = false, onActionAdded = null, onOpenActions = null, memoBookIds = null, onShowPartner = null, askProgress = '', onDecide = null, primaryAction = false, quietAction = false, onRemoveAction = null, onActionUndone = null }) {
  const isUser = message.role === 'user';
  const isStreaming = !!message.streaming;
  const hasBody = typeof message.content === 'string' && message.content.length > 0;
  const showStageBlock = isStreaming && !hasBody;

  // 🧠→🎯 回答の「明日からできる一歩」を、紐づく本の行動リストへ 1 タップ追加。
  const [actionAdded, setActionAdded] = useState(false);
  // 本を選んで追加したとき、期限を変えていたらその期限（'' = 期限なし）。null = 明日のまま。
  const [addedDeadline, setAddedDeadline] = useState(null);
  // 追加した行動の目印（{ bookId, text }・「見る」でその行へ）。
  const [addedFocus, setAddedFocus] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const canAct = !isUser && !isStreaming && !message.error && (!!onAddAction || !!onAddActionPickBook);
  const actionLine = canAct ? extractActionLine(message.content) : '';
  // 行動の一覧では相談の文脈なしに読まれるので、「この件」「それ」で始まる一歩には相談の要約を頭に付ける（lib/consultHelpers.js）。
  const actionForList = actionLine ? standaloneAction(actionLine, question, LIMITS.actionText) : '';
  // 参照メモから本を特定できれば直接その本へ。特定できない一般回答は本選択シートへ。
  const actionBookId = actionLine && onAddAction ? resolveActionBookId((message.refs || []).filter((r) => !isMetaRef(r)), books) : null;
  // 関係するメモが無かった答えの一歩（「次に読む本で…」など）は行動にしない（下に「本を追加」「学びを書く」を出す）。
  const canShowAction = !!actionLine && (!!actionBookId || !!onAddActionPickBook) && !isNoInfoAnswer(message);
  // 前にこの答えから行動を足していたら（過去の相談・この続きを相談するで開き直したとき）、「行動に追加済み」で押せない（2026-10-09）。
  const priorAdded = useMemo(() => {
    if (!canShowAction || actionAdded) return null;
    const st = answerActionStatus({ answerId: message.id, actionText: stripScenePrefix(answerStepToAction(actionForList)), actions });
    if (!st.added) return null;
    return { focus: st.action ? { bookId: st.action.bookId, text: st.action.text } : null };
  }, [canShowAction, actionAdded, message.id, actionForList, actions]);
  const handleAddAction = async () => {
    if (!actionLine || actionBusy || priorAdded) return;
    if (actionBookId && onAddAction) {
      setActionBusy(true);
      const ok = await onAddAction(actionBookId, actionForList);
      setActionBusy(false);
      if (ok) { rememberAnswerActionAdded(message.id, (typeof ok === 'object' && ok?.text) || stripScenePrefix(answerStepToAction(actionForList))); setAddedFocus(typeof ok === 'object' ? ok : null); setActionAdded(true); onActionAdded?.(); }
    } else if (onAddActionPickBook) {
      // 本を特定できない（いちばんの根拠が自分の学びなど）→ 本選択シートで行動文をプレフィル（確定は本を選んだ時点）。
      // 本を選んで追加できたら、答えの中を「行動に追加しました（期限は明日）見る」に変える（二重に足さない・2026-09-30）。
      // シートの上には、この答えの根拠になった本を先に並べる。
      const evidenceBookIds = [...new Set((message.refs || []).filter((r) => !isMetaRef(r)).map((r) => resolveRefBookId(r, books)).filter(Boolean))];
      onAddActionPickBook(stripScenePrefix(answerStepToAction(actionForList)), (deadline, focus) => {
        setAddedDeadline(deadline === tomorrowLocal() ? null : (deadline ?? null));
        setAddedFocus(focus && typeof focus === 'object' ? focus : null);
        rememberAnswerActionAdded(message.id, (focus && typeof focus === 'object' && focus.text) || stripScenePrefix(answerStepToAction(actionForList)));
        setActionAdded(true);
        onActionAdded?.();
      }, { evidenceBookIds });
    }
  };

  // ↶ 「行動に追加しました」の「元に戻す」（2026-11-23 点検: 押し間違えても、行動の一覧へ行って消すしかなかった）。
  //   いま足した行動（addedFocus＝{ bookId, text }）だけを消す。消せたら「行動に追加」に戻す（もう一度足せる）。
  //   消すのは App（onRemoveAction・本ごとの直列の保存）。渡されていなければ出さない。
  const [undoBusy, setUndoBusy] = useState(false);
  const handleUndoAdd = onRemoveAction && addedFocus ? async () => {
    if (undoBusy) return;
    setUndoBusy(true);
    let ok = false;
    try { ok = !!(await onRemoveAction(addedFocus)); } catch { ok = false; }
    setUndoBusy(false);
    if (!ok) return; // 消せなかった知らせは App が出す
    forgetAnswerActionAdded(message.id);
    setActionAdded(false);
    setAddedFocus(null);
    setAddedDeadline(null);
    onActionUndone?.();
  } : null;

  // 日時は相談（user）の吹き出しにだけ出す（答えの下に同じ時刻を重ねない）。
  const time = showTime && isUser && !isStreaming && message.createdAt ? (
    // 相談の吹き出し（--fill の面）の上では --text-2（--text-3 は --fill の上で 4.5:1 に届かない・DESIGN §6）。
    <p style={{ fontSize: 'var(--text-meta)', fontWeight: 400, color: isUser ? 'var(--text-2)' : 'var(--text-3)', lineHeight: 1.5, margin: 'var(--space-2) 0 0' }}>{fmtDate(message.createdAt)}</p>
  ) : null;

  if (isUser) {
    return (
      <div style={{ display: 'flex', justifyContent: 'flex-end' }} role="article" aria-label="あなたの相談">
        {/* 文字に沿って縮む（いちばん長い行＋内側余白・最大 85%）。文節の切れ目（BudouX の <wbr>）でだけ折り返す。 */}
        <TightBubble
          text={`${message.scopeLabel || ''}\n${message.content || ''}\n${time ? message.createdAt : ''}`}
          className="text-pretty"
          style={{ maxWidth: '85%', padding: 'var(--space-3) var(--space-4)', borderRadius: 'var(--radius)', background: 'var(--fill)', color: 'var(--text)', fontSize: 'var(--text-body)', lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'keep-all', overflowWrap: 'anywhere', textWrap: 'pretty' }}
        >
          {message.scopeLabel && message.scopeLabel !== SCOPE_ALL_LABEL && (
            <span style={{ display: 'block', fontSize: 'var(--text-meta)', color: 'var(--text-2)', marginBottom: 'var(--space-1)' }}>相談相手：{withPhraseBreaks(message.scopeLabel)}</span>
          )}
          {withPhraseBreaks(message.content)}
          {time}
        </TightBubble>
      </div>
    );
  }

  const parsed = !isStreaming && !message.error && !message.notice ? parseAnswer(message.content) : null;
  // 📕 答えに出てきた、まだ読んでいない本（積読・読みたい）。書き終えた答えだけ（lib/unreadBooks.js）。
  //   （この上で相談の吹き出しを先に返すので hook にしない・軽い計算）
  const unreadInAnswer = parsed && onOpenBook ? unreadBooksInAnswer(message.content, books) : [];
  // 💬 相談相手のアイコン（2026-09-30・lib/consultPartner.js）: 書き終えた答えは根拠の本から、書いている途中・失敗・
  //   案内・関係するメモが無かった答えは相談相手（送ったときのすべての本／1 冊／選んだ数冊）から。
  // 🗣 著者の語り口で書いた答え（2026-09-30）: 名前を「著者名（本の語り口で・AI）」に。本ごとには本のカードごと。
  const voice = message.error || message.notice ? null : (message.voice || decodeVoice(message.refs));
  const partner = consultPartner({
    refs: message.refs,
    scopeIds: message.scopeIds || [],
    books,
    memoBookIds,
    body: isStreaming ? '' : String(message.content || ''),
    useScope: isStreaming || !!message.error || !!message.notice || isNoInfoAnswer(message),
    voice: voice && !voice.perbook ? voice : null,
  });
  // 数冊の本から答えたときは、名前（アイコン）を押すと本の一覧（「あなたの本棚」は全部の本なので一覧にしない）。
  const openPartnerList = onShowPartner && partner.kind === 'group' && !partner.shelf && partner.books.length > 0
    ? () => onShowPartner(partner)
    : null;
  // 🌱 「使ったメモ」の一行は refs の先頭に目印付きで保存している（表を増やさずに履歴にも残す）。
  const allRefs = Array.isArray(message.refs) ? message.refs : [];
  const evidence = (allRefs.find((r) => String(r).startsWith(EVIDENCE_PREFIX)) || '').slice(EVIDENCE_PREFIX.length);
  // 「前の相談から メモ +N 件」（積み重ねが効いていることを事実で・点数やバッジにしない）
  //   前の版で残した「前の相談から メモ +N 件」も、今の言い方で出す（2026-10-11 リリース前の採点）。
  const growth = (allRefs.find((r) => String(r).startsWith(GROWTH_PREFIX)) || '').slice(GROWTH_PREFIX.length)
    .replace(/^前の相談から メモ \+(\d+) 件$/, '前の相談のあと、メモが $1 件増えました');
  // 相談の材料に入れた「最近完了した行動」の件数（0＝行を出さない）
  const actedCount = Math.max(0, parseInt((allRefs.find((r) => String(r).startsWith(ACTED_PREFIX)) || '').slice(ACTED_PREFIX.length), 10) || 0);
  // 引用を実際のメモと突き合わせた結果（無い＝古い答え。そのときは AI の文のまま見せる）
  const quoteChecks = decodeQuoteRefs(allRefs);
  // 渡したメモに無い本・学びの参照（'x'・2026-10-04）は出さない。照合の結果があるのに全部 'x' なら、AI の文（p.refs）にも戻さない。
  const refChecksAll = quoteChecks.filter((c) => c.k === 'r');
  const refChecks = refChecksAll.filter((c) => c.s !== 'x');
  const basisCheckFor = (title) => quoteChecks.find((c) => c.k === 'b' && c.t === title) || null;
  // 「もとになった本」から、引用がすべてメモと一致しなかった本を外す（作った引用の本を根拠として並べない・2026-09-29）。
  //   一致しない引用が 1 つでもあり、同じ本に一致した引用も要約の行も無い本だけを外す。
  const failedTitles = (() => {
    const byTitle = new Map();
    quoteChecks.forEach((c) => {
      const t = String(c.t || '').trim();
      if (!t) return;
      if (!byTitle.has(t)) byTitle.set(t, []);
      byTitle.get(t).push(c.s);
    });
    return [...byTitle].filter(([, ss]) => ss.every((x) => x === 'ng' || x === 'x')).map(([t]) => t);
  })();
  const shelfLoaded = Array.isArray(books) && books.length > 0;
  const refsList = allRefs.filter((r) => {
    if (isMetaRef(r)) return false;
    const m = String(r).match(/『([^』]+)』/);
    const t = m ? m[1].trim() : '';
    // 本棚に無い本の参照は「もとになった本」に出さない（以前の答えにも効く・2026-10-04。新しい答えは ai.js の groundRefs で外してある）
    if (t && shelfLoaded && !shelfBookForTitle(t, books)) return false;
    if (failedTitles.length === 0) return true;
    return !t || !failedTitles.some((f) => f === t || f.includes(t) || t.includes(f));
  });
  // 🔎 本を探す問い（「『…』みたいなことを書いた本はどれ？」・2026-09-30）: 照合で一致したメモを、結論のすぐ下に
  //   開いたまま並べる（すべての本の検索のメモの行と同じ組み立て・押すとその本のそのメモ）。「根拠を見る」は出さない。
  const isLookup = message.expect === 'lookup' || isBookLookup(question);
  const lookupRows = isLookup && parsed ? (() => {
    const compiled = compileTerms(splitQuery(lookupTerm(question)));
    const seen = new Set();
    return refChecks.filter((c) => c.s === 'ok' && !c.u && c.x).map((c, i) => {
      const book = (c.b && (books || []).find((b) => b.id === c.b)) || bookForRef(`『${c.t}』`, books) || { id: null, title: c.t || '', author: '' };
      const key = c.i || `${book.id || c.t}-${c.p ?? ''}-${i}`;
      if (seen.has(key)) return null;
      seen.add(key);
      return { key, book, hit: { kind: 'memo', memoId: c.i || undefined, page: Number.isFinite(c.p) ? c.p : null, createdAt: c.c || null, segments: buildSnippet(c.x, compiled) } };
    }).filter(Boolean);
  })() : [];
  // 関係するメモが無くてトークンを返したとき（答えの下に 13/--text-2 の一行）
  const refundNote = allRefs.some((r) => String(r).startsWith(REFUND_PREFIX)) ? REFUND_NOTE : '';
  const renderRefund = () => (refundNote && !isStreaming ? (
    <p style={{ margin: 'var(--space-3) 0 0', fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks(refundNote)}</p>
  ) : null);
  // 📚 本ごとの答え。書いている途中も同じ形で見せる（出来上がりで形が跳ねないように）。
  //   ただし「本ごとに」で送っても、並べる本が足りずに「まとめて」で答えたとき（参照・解釈の節がある）は、いつもの形。
  const liveAny = isStreaming && hasBody ? parseAnswer(message.content) : null;
  const live = message.mode === 'perbook' ? liveAny : null;
  const perBook = parsed && Array.isArray(parsed.books)
    ? parsed
    : (live && !live.refs && !live.interp ? live : null);
  // 「まとめて」も書いている途中から出来上がりと同じ形（結論 → 一歩 → 根拠を見る）で見せる
  // （【…】の見出しのまま流して、書き終わった瞬間に高さが半分になるのをやめる・2026-09-29）。
  const liveFused = !perBook && liveAny && !Array.isArray(liveAny.books) ? liveAny : null;
  // 見出しは来たが結論の文がまだ無い間は、書き始める前と同じ形（点＋骨組み）で待つ。
  const waitingHead = isStreaming && hasBody && !liveAny && /^\s*【/.test(message.content);
  const fusedTail = !liveFused ? null : liveFused.action ? 'action' : liveFused.question ? 'ask' : (liveFused.refs || liveFused.interp) ? 'middle' : 'conclusion';
  // 書いている途中は、最後が行動の箱か問いの箱かを先に決めて待つ（行動を決める回だけ行動の箱・message.expect）。
  const expectAction = message.expect === 'action';
  const cursor = <span className="streaming-cursor" aria-hidden="true" />;
  const fallbackNote = !message.error && !message.notice && message.perbookFallback
    ? (message.perbookFallback === 'none' ? '並べられる本がまだないので、' : '並べられる本が 1 冊だけなので、')
    : '';
  const perBookTail = !isStreaming || !perBook ? null
    : perBook.action ? 'action' : perBook.question ? 'ask' : perBook.compare ? 'compare' : perBook.books?.length ? 'book' : 'conclusion';
  const tail = perBookTail || fusedTail;

  // 明日からできる一歩（＋ 行動に追加）
  const renderAction = (p, marginTop) => (p.action ? (
    <div data-next-step="" style={{ marginTop, ...nextStepBox }}>
      {/* 行動の箱だけ 🎯 の印（Target）を見出しの頭に（問いの箱・「心に残るもの」には付けない＝行動と見分ける・2026-09-30 ui-critic）。 */}
      {isActionAnswer(p) ? (
        <p style={{ ...subLabel, display: 'flex', alignItems: 'center', gap: 'var(--space-1)' }}>
          <Target size="1.2em" aria-hidden="true" style={{ flexShrink: 0 }} />{p.actionLabel}
        </p>
      ) : (
        <p style={subLabel}>{p.actionLabel}</p>
      )}
      {/* 書いている間は、書き始める前の形（3 行）と同じ高さを取っておく（一歩の 1 行目が出た瞬間に
          箱が 2 行ぶん縮み、書き進むとまた伸びて「行動に追加」が上下していた・2026-09-29）。 */}
      <p style={{ ...readText, margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'keep-all', overflowWrap: 'break-word', ...(isStreaming ? { minHeight: STEP_SKELETON_HEIGHT } : null) }}>{haltLead(renderBoldPhrased(p.action))}{tail === 'action' && cursor}</p>
      {/* 書いている間は、押せない形で同じ場所に置く（書き終わったときに下が押し下がらないように） */}
      {isStreaming && (onAddAction || onAddActionPickBook) && (
        <button type="button" disabled aria-hidden="true" tabIndex={-1} style={(!quietAction && (primaryAction || isActionAnswer(p))) ? { ...uiBtnPrimaryOff, marginTop: 'var(--space-3)', gap: 'var(--space-2)' } : { ...rowBtn, ...rowBtnOffOnFill, marginTop: 'var(--space-3)' }}>
          <Target size={(!quietAction && (primaryAction || isActionAnswer(p))) ? '1.1em' : '1.2em'} aria-hidden="true" />行動に追加
        </button>
      )}
      {canShowAction && (
        actionAdded ? (
          <ActionAddedNote onOpenActions={onOpenActions} deadline={addedDeadline} focus={addedFocus} onUndo={handleUndoAdd} undoBusy={undoBusy} />
        ) : priorAdded ? (
          <ActionAddedNote already onOpenActions={onOpenActions} focus={priorAdded.focus} />
        ) : (
          // はじめての相談で行動が出た回は、主ボタン（次にすることを 1 つに・2026-10-10 第 9 回 総点検）。
          //   行動が決まった回（【明日からできる…】）も、いつも主ボタン（次にすることは行動に追加・2026-10-11 リリース前の採点）。
          <button type="button" onClick={handleAddAction} disabled={actionBusy} style={(!quietAction && (primaryAction || isActionAnswer(p))) ? { ...(actionBusy ? uiBtnPrimaryOff : uiBtnPrimary), marginTop: 'var(--space-3)', gap: 'var(--space-2)' } : { ...rowBtn, marginTop: 'var(--space-3)', ...(actionBusy ? rowBtnOffOnFill : null) }}>
            <Target size={(!quietAction && (primaryAction || isActionAnswer(p))) ? '1.1em' : '1.2em'} aria-hidden="true" />行動に追加
          </button>
        )
      )}
    </div>
  ) : null);
  // 🎯 あなたに聞きたいこと（行動を決めない回の締め・2026-09-30）。候補はカードに並べず、入力欄の上の返事のチップだけ
  //   （次にすることは 1 か所）。行動の箱と同じ面・同じ場所（結論のすぐ下）。
  const renderAsk = (p, marginTop) => (p.question ? (
    <div data-ask-box="" style={{ marginTop, ...nextStepBox, containerType: 'inline-size' }}>
      <p style={subLabel}>{ASK_LABEL}</p>
      <p data-ask-text="" style={{ ...readText, ...askQuestionSize, margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'normal', lineBreak: 'strict', textWrap: 'pretty', overflowWrap: 'break-word', ...(isStreaming ? { minHeight: ASK_SKELETON_HEIGHT } : null) }}>{/* AI の文は文節で止めずに流す（DESIGN §2・右が空いていた・2026-11-18 ui-critic） */}{haltLead(renderBoldInline(p.question))}{tail === 'ask' && cursor}</p>
      {/* 🏁 いまどこにいるか（2026-10-08）: 問いの下 8 に 13/--text-2 の 1 行（状態色・段階のバーは使わない）。
          送った直後の 1 画面（答えの上端＝問いの箱が見える位置）で読めるよう、答えの下ではなく箱の中に置く。 */}
      {askProgress && !isStreaming && (
        <p style={{ margin: 'var(--space-2) 0 0', fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
          {withPhraseBreaks(askProgress)}
        </p>
      )}
      {/* 🎯 聞き返しを待たずにまとめてもらう入口を、問いの箱の中にも（チップの行は返事の候補で埋まり、390 幅では
          「ここで答えと行動を」が画面の外に出ていた・2026-11-22 点検）。 */}
      {askProgress && !isStreaming && onDecide && (
        <button type="button" onClick={onDecide} style={{ ...uiBtnLink, display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', marginLeft: 'calc(-1 * var(--space-1))', fontSize: 'var(--text-sub)' }}>
          <Target size="1.05em" aria-hidden="true" style={{ flexShrink: 0 }} />{DECIDE_CHIP}
        </button>
      )}
    </div>
  ) : null);
  // 積み重ねが効いていることを、事実だけで一行（盛らない・渡したメモと一致したものだけ）
  const renderEvidence = () => ((evidence || growth) ? (
    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 'var(--space-1)', margin: 'var(--space-3) 0 0', fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5 }}>
      {/* 2 行に折り返しても、アイコンは 1 行目の高さの中央に置く。 */}
      <span style={{ display: 'inline-flex', alignItems: 'center', height: '1.5em', flexShrink: 0 }}>
        <Sprout size="1.2em" aria-hidden="true" style={{ color: 'var(--text-3)' }} />
      </span>
      <span style={{ minWidth: 0 }}>
        {/* 文節の切れ目でだけ折り返す（「いちば／ん古いのは」のように語の途中で割らない・2026-10-02 ui-critic）。 */}
        {/* 「（…）」は別の塊に（その前で折り返せる）・「（」は字の幅を半分に（halt）＝行の頭でも字下げに見えず、行の途中でも前の字に重ならない（前は -0.5em で「た」に重なっていた・2026-11-17 点検）。 */}
        {evidence && (() => {
          const i = evidence.indexOf('（');
          if (i <= 0) return <span style={{ display: 'block', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks(evidence)}</span>;
          return (
            // 「（…）」は括弧を外して次の行に（括弧が行の頭に来ると、字の空きで 1 行目より右から見えていた・2026-11-27 ui-critic）
            <>
              <span style={{ display: 'block', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks(evidence.slice(0, i))}</span>
              <span style={{ display: 'block', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks(evidence.slice(i + 1).replace(/）\s*$/, ''))}</span>
            </>
          );
        })()}
        {/* 前の相談から増えたメモ（事実だけ・点数やバッジにしない）。数字は等幅。 */}
        {growth && <span style={{ display: 'block', fontVariantNumeric: 'tabular-nums', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks(growth)}</span>}
      </span>
    </div>
  ) : null);
  // 根拠（参照したメモ・解釈・もとになった本）は畳む
  // 参照したメモを出すか: 照合の結果があればそのうち出せるもの（'x' 以外）・結果が無い古い答えは AI の文（p.refs）。
  //   全部が渡したメモに無い参照（'x'）で、解釈・もとになった本・踏まえたことも無ければ「根拠を見る」ごと出さない（2026-10-04 ui-critic）。
  const showRefChecks = (p) => (refChecksAll.length > 0 ? refChecks.length > 0 : !!p.refs);
  // 🔖 あなたが書いたメモを 1 つ、結論のすぐ下に（2026-10-20 オーナー「¥1,500 以上の価値に」・点検「一番の価値が畳まれていて見えない」）。
  //   渡したメモと一致した引用（refChecks の s === 'ok'）の最初の 1 つだけ。書名・ページ・いつ書いたか＋本文 3 行まで。押すとそのメモを開く。
  //   一致した引用が無い答え（作った引用・関係するメモが無い答え）には出さない。全部は今までどおり「根拠を見る」の中。
  //   結論が引いているメモを先に（結論の下のメモが結論を裏づける＝「自分のメモから答えた」が一目で分かる・2026-10-21 ui-critic 2 回目。
  //   結論の引用は短い断片で、ここは全文なので繰り返しには見えない）。引いていなければ最初に確かめられたメモ。
  const conclusionText = String(parsed?.conclusion || '').replace(/\s+/g, '');
  const cited = (c) => c.s === 'ok' && c.x && conclusionText.includes(String(c.x).replace(/\s+/g, '').slice(0, 20));
  const spot = refChecks.find(cited) || refChecks.find((c) => c.s === 'ok' && c.x);
  const renderSpotlight = () => {
    if (!spot) return null;
    const ago = spot.c ? consultAgoLabel(spot.c) : '';
    const headTitle = spot.t ? `『${spot.t}』` : spot.u ? '自分の学び' : '';
    // 読書準備（読む前に書いた仮説など）は「読む前の仮説」（本から学んだメモに見せない・2026-11-27 オーナー「まだメモも何も入れていないのに」）
    const headTail = spot.q
      ? [`読む前の${spot.q}`, ago].filter(Boolean).join(' · ')
      : [spot.p != null ? `p.${spot.p}` : '', ago ? `${ago}のあなた` : 'あなたのメモ'].filter(Boolean).join(' · ');
    const head = [headTitle, headTail].filter(Boolean).join(' · ');
    const bookId = spot.b || null;
    const open = bookId && onOpenBook ? () => onOpenBook(bookId, spot.i || undefined) : null;
    // 結論がこのメモの文を半分以上そのまま引いているときは、本文を繰り返さず見出しの 1 行だけ（同じ文が続けて 2 回出ていた・2026-11-26 全体の UX 監査）。
    const spotText = String(spot.x || '').replace(/\s+/g, '');
    const repeated = spotText.length >= 8 && conclusionText.includes(spotText.slice(0, Math.max(8, Math.ceil(spotText.length * 0.5))));
    const body = (
      <>
        <span style={{ display: 'block', fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{/* 書名だけ別の塊・後ろの「p.N · いつ」は 1 つの塊（行の頭に「·」が来ない・「p.184 か月」と数字が続いて読めない・2026-10-21 ui-critic）。 */}{headTitle && <>{haltLead(withPhraseBreaks(headTitle))}{' · '}</>}<span style={{ display: 'inline-block', whiteSpace: 'nowrap' }}>{headTail}</span></span>
        {!repeated && <span style={{ display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 3, overflow: 'hidden', marginTop: 'var(--space-1)', fontFamily: 'var(--font-read)', fontSize: 'var(--text-sub)', color: 'var(--text)', lineHeight: 1.6, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{haltLead(spot.x)}</span>}
      </>
    );
    const box = { position: 'relative', display: 'block', width: '100%', fontSize: 'var(--text-sub)', textAlign: 'left', marginTop: 'var(--space-3)', padding: `var(--space-3) ${open ? 'var(--space-6)' : '0'} var(--space-3) var(--space-3)`, borderLeft: '2px solid var(--border)', background: 'none', borderTop: 'none', borderRight: 'none', borderBottom: 'none', borderRadius: 0, fontFamily: 'inherit', cursor: open ? 'pointer' : 'default' };
    return open
      ? <button type="button" onClick={open} aria-label={`あなたのメモを開く：${head}`} style={box}>{body}<ChevronRight size="1.2em" aria-hidden="true" style={{ position: 'absolute', right: 0, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-3)' }} /></button>
      : <div style={box}>{body}</div>;
  };
  // 📕 答えに出てきた、まだ読んでいない本の行（本の行＝表紙 44・書名・状態 · 著者・›）。
  const renderUnreadBooks = (mt) => (unreadInAnswer.length > 0 ? (
    <div style={{ marginTop: mt }} role="list" aria-label="まだ読んでいない本">
      <p style={subLabel}>本棚にある、まだ読んでいない本</p>
      {unreadInAnswer.map((b, i) => (
        <div role="listitem" key={b.id}>
          <LibrarySearchHit inline divider={i > 0} showRating={false} result={{ book: b, hit: null }} onOpen={(bk) => { if (bk?.id && onOpenBook) onOpenBook(bk); }} />
        </div>
      ))}
    </div>
  ) : null);
  const renderDetails = (p) => ((showRefChecks(p) || p.interp || refsList.length > 0 || actedCount > 0 || (p.question && unreadInAnswer.length > 0)) ? (
    <details style={{ marginTop: 'var(--space-3)' }}>
      <summary style={summaryStyle}>
        {/* 見出しは書いたばかりの答えと過去の相談で同じ「根拠を見る」だけ（過去の相談にだけ「（N 冊のメモ）」が付いて
            食い違っていた・2026-09-30）。何冊かは中の「もとになった本」で分かる。 */}
        <span>根拠を見る</span>
        <ChevronDown size={20} aria-hidden="true" className="fold-chevron" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
      </summary>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', paddingBottom: 'var(--space-1)' }}>
        {/* 聞き返している回は、まだ読んでいない本を根拠の中のいちばん上に（結論の下に置くと問いの箱が押し下げられる・2026-10-11 ui-critic） */}
        {p.question && renderUnreadBooks(0)}
        {!showRefChecks(p) ? null : refChecks.length > 0 ? (
          // 引用を実際のメモと突き合わせた結果（evidenceCheck.js）: 一致したものは保存しているメモの文そのもの、
          // 一致しない引用は見せない（作った引用を「あなたのメモ」として出さない）。
          <div>
            <p style={subLabel}>参照したメモ</p>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              {refChecks.map((c, i) => (
                <li key={i}>
                  {c.s === 'none' ? (
                    <div style={subText}><PlainAnswer text={c.l} /></div>
                  ) : (
                    <>
                      {(c.t || c.p != null || c.u) && (
                        // 書名・メモは文節の切れ目でだけ折り返す（BudouX の <wbr>＋keep-all・2026-09-29）。
                        <p style={{ margin: 0, fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                          {/* 学び（本の無いメモ）は書名の代わりに「自分の学び（M月D日）」（2026-09-29） */}
                          {haltLead(withPhraseBreaks(c.t ? `『${c.t}』` : c.u ? `自分の学び${learningDateLabel(c.d)}` : ''))}{c.p != null ? <span style={{ whiteSpace: 'nowrap' }}>p.{c.p}</span> : ''}
                        </p>
                      )}
                      {c.s === 'ok' ? (
                        // 引いたメモの本文はそのまま流す（文節の区切りで止めると、長い一節の右端がぎざぎざに空く・2026-09-30）。
                        // 文節で折り返すのは上の書名の行だけ。
                        <p style={{ ...subText, margin: 'var(--space-1) 0 0', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{haltLead(c.x)}</p>
                      ) : (
                        <p style={{ margin: 'var(--space-1) 0 0', fontSize: 'var(--text-sub)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                          {withPhraseBreaks('メモと一致しない引用は表示していません')}
                        </p>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : p.refs ? (
          <div>
            <p style={subLabel}>参照したメモ</p>
            <div style={subText}><PlainAnswer text={p.refs} /></div>
          </div>
        ) : null}
        {p.interp && (
          <div>
            <p style={subLabel}>あなたの状況に合わせると</p>
            {/* 解釈は答えそのもの（長い段落）なので読む文章の 18（根拠の引用だけ 15・2026-10-21 ui-critic 2 回目） */}
            <div style={readText}><PlainAnswer text={p.interp} /></div>
          </div>
        )}
        {refsList.length > 0 && (
          <div>
            <p style={subLabel}>もとになった本</p>
            <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
              {refsList.map((r, i) => {
                const refBookId = onOpenBook ? resolveRefBookId(r, books) : null;
                return (
                  <li key={i}>
                    {refBookId ? (
                      <button type="button" onClick={() => onOpenBook(refBookId)} style={refBtn} aria-label={`${refText(r)} を開く`}>
                        <RefLines r={r} />
                        <ChevronRight size={16} aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
                      </button>
                    ) : (
                      <div style={{ display: 'flex', minHeight: 44, padding: 'var(--space-2) 0', fontSize: 'var(--text-sub)', color: 'var(--text)', lineHeight: 1.5 }}><RefLines r={r} /></div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {/* 答えが踏まえた歩み（事実だけの一行・2026-09-29）。 */}
        {actedCount > 0 && (
          <p style={{ margin: 0, fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5 }}>
            踏まえたこと: <span style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>完了した行動 {actedCount} 件</span>
          </p>
        )}
      </div>
    </details>
  ) : null);
  // 🗣 語り口の答えには、いつも答えの最後に一行（名前の行と、この最後の一行でいつも分かる・2026-09-30）。
  const renderVoiceLine = () => (voice && !isStreaming ? (
    <p style={{ margin: 'var(--space-3) 0 0', fontSize: 'var(--text-meta)', color: 'var(--text-3)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks(VOICE_FOOT_TEXT)}</p>
  ) : null);
  // 注記は段落ごとに分け、文節で折り返す（DESIGN・SPEC §3）。先頭の「（」はぶら下げず、字の幅を半分に（halt）＝
  //   文字の左端が本文の左端にそろう（ぶら下げると本文より約 5pt 左に出ていた・2026-11-18 ui-critic）。
  const renderNote = (p) => (p.note ? p.note.split(/\n+/).map((l) => l.trim()).filter(Boolean).map((line, i) => (
    <p key={i} style={{ fontSize: 'var(--text-meta)', color: 'var(--text-3)', lineHeight: 1.5, margin: 'var(--space-2) 0 0', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
      {/^[（「『]/.test(line)
        ? <><span style={{ fontFeatureSettings: '"halt"' }}>{line[0]}</span>{withPhraseBreaks(line.slice(1))}</>
        : withPhraseBreaks(line)}
    </p>
  )) : null);

  // 答えが 1 文字も返らなかった失敗は、答えのカードに入れず ErrorMessage だけを置く
  // （カードの中に --error-soft の面を重ねない・DESIGN §5「カードの中にカードを入れない」・2026-09-30）。
  if (!isStreaming && !message.notice && message.error && typeof message.content === 'string' && message.content.startsWith(`${ANSWER_FAILED_TITLE}。`)) {
    return (
      <div role="article" aria-label="相談への答え">
        <PartnerRow partner={partner}>
          <ErrorMessage
            title={ANSWER_FAILED_TITLE}
            description={message.content.slice(ANSWER_FAILED_TITLE.length + 1) || ANSWER_FAILED_DESC}
            actions={onRetry ? [{ label: 'もう一度', onClick: onRetry, variant: 'secondary' }] : []}
          />
        </PartnerRow>
      </div>
    );
  }

  if (perBook) {
    // 渡していない本（本棚に無い本）のカードは出さない（AI が材料の外から本を持ち出したとき・2026-10-04）。
    //   書いている途中も、◆ の書名の行が書き終わった時点で確かめる（書き終えた瞬間にカードが消えないように・ui-critic）。
    //   書名を書いている途中のカードは、書き終わるまで出さない（本棚に無い本を一瞬でも見せない）。
    const perBookBooks = (perBook.books || []).filter((b) => {
      if (!b.title) return !isStreaming;
      if (isStreaming && !b.titleDone) return false;
      return !shelfLoaded || !!shelfBookForTitle(b.title, books);
    });
    const lastBook = perBookBooks.length - 1;
    // ◆ の形が崩れて本を取り出せなかった答え（booksRaw）も、本棚に無い本の書名を含む行は出さない（確かめていない書名を見せない）。
    const booksRaw = !perBook.booksRaw ? '' : perBook.booksRaw.split('\n').filter((l) => {
      const ts = [...l.matchAll(/『([^』\n]+)』/g)].map((m) => m[1].trim()).filter(Boolean);
      return !shelfLoaded || ts.every((t) => shelfBookForTitle(t, books));
    }).join('\n').trim();
    const hasBooks = perBookBooks.length > 0 || !!booksRaw || !!perBook.booksLead;
    const showFoot = !!(perBook.compare || perBook.action || perBook.question || (!isStreaming && (evidence || refsList.length > 0 || perBook.note || refundNote)));
    return (
      // 本ごとの答えは、結論のカード → 本のカード（1 冊 1 枚）→ 共通点と違い・一歩・根拠のカード。
      // 外側は枠を付けない（カードの中にカードを入れない）。
      <div role="article" aria-label="相談への答え" aria-busy={isStreaming || undefined} style={{ display: 'flex', flexDirection: 'column', wordBreak: 'break-word' }}>
        {/* 結論のカードには、並べた本たちのアイコン（数冊）。本のカードには、それぞれの本の表紙と「著者『書名』」。
            見出し・共通点と違いのカードは、アイコンの列の分だけ下げて左端をそろえる（PartnerRow の空き）。 */}
        <PartnerRow partner={perbookSummaryPartner(partner)} onOpenList={openPartnerList}>
          <div style={answerCard}>
            <div style={readText}>
              {perBook.conclusion.split('\n').filter((l) => l.trim()).map((l, i, arr) => (
                <p key={i} style={{ margin: i ? 'var(--space-2) 0 0' : 0 }}>{haltLead(renderBoldInline(l))}{perBookTail === 'conclusion' && i === arr.length - 1 && cursor}</p>
              ))}
            </div>
          </div>
        </PartnerRow>
        {hasBooks && (
          <section aria-label="本ごとの視点" style={{ marginTop: 'var(--space-6)' }}>
            <PartnerRow partner={null}>
              <h3 style={{ ...groupTitle, marginBottom: 'var(--space-2)' }}>本ごとの視点</h3>
              {perBook.booksLead && <p style={{ ...readText, margin: '0 0 var(--space-3)' }}>{renderBoldInline(perBook.booksLead)}</p>}
            </PartnerRow>
            {booksRaw ? (
              <PartnerRow partner={null}>
                <div style={answerCard}><div style={readText}><PlainAnswer text={booksRaw} gap="var(--space-4)" /></div></div>
              </PartnerRow>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                {perBookBooks.map((b, i) => {
                  const shelfBook = b.title ? shelfBookForTitle(b.title, books) : null;
                  const bookId = !isStreaming && onAskBook && shelfBook ? shelfBook.id : null;
                  // 本のアイコンと名前（本棚の本と合えばその表紙・著者。合わなければ答えの書名と著者だけ）。
                  const plainPartner = consultPartner({ refs: [`📚 『${shelfBook ? shelfBook.title : b.title}』`], scopeIds: [], books: shelfBook ? [shelfBook] : [{ id: `perbook-${i}`, title: b.title, author: b.author, cover: null }] });
                  // 語り口の答えは「著者名（本の語り口で・AI）」＋カードの中に『書名』。それより前の答えは「著者『書名』」。
                  const bookPartner = voice?.perbook ? withVoice(plainPartner) : plainPartner;
                  return (
                    <PartnerRow key={i} partner={bookPartner} nameAs="h4">
                      <PerBookCard
                        showTitle={!!voice?.perbook}
                        book={b}
                        basisCheck={isStreaming ? null : basisCheckFor(b.title)}
                        streaming={perBookTail === 'book' && i === lastBook}
                        onAsk={bookId ? () => onAskBook(bookId, b.title, question) : null}
                        askBusy={askBusy}
                      />
                    </PartnerRow>
                  );
                })}
              </div>
            )}
          </section>
        )}
        {showFoot && (
          <PartnerRow partner={null} style={{ marginTop: 'var(--space-6)' }}>
          <div style={answerCard}>
            {perBook.compare && (
              <>
                <p style={subLabel}>共通点と違い</p>
                <div style={readText}>
                  {perBook.compare.split('\n').filter((l) => l.trim()).map((l, i, arr) => (
                    <p key={i} style={{ margin: i ? 'var(--space-2) 0 0' : 0 }}>{haltLead(renderBoldInline(l))}{perBookTail === 'compare' && i === arr.length - 1 && cursor}</p>
                  ))}
                </div>
              </>
            )}
            {renderAction(perBook, perBook.compare ? 'var(--space-4)' : 0)}
            {renderAsk(perBook, perBook.compare || perBook.action ? 'var(--space-4)' : 0)}
            {!isStreaming && renderEvidence()}
            {!isStreaming && renderDetails(perBook)}
            {!isStreaming && renderNote(perBook)}
            {renderRefund()}
            {renderVoiceLine()}
          </div>
          </PartnerRow>
        )}
        {/* 書いている間は、最後のカードの下に「答えを書いています…」（本のカードが順に増えるので、続きがあると分かるように）。
            中止を押したら（stage が消える）すぐに外す。親が role="log" aria-live なので live 領域は重ねない。 */}
        {isStreaming && stage === 'generate' && (
          // 左端は本のカードの列（アイコン 32＋間 8＝40）にそろえる（2026-10-04 ui-critic）
          <div className="ai-thinking" style={{ alignSelf: 'stretch', marginTop: 'var(--space-3)', position: 'sticky', bottom: 0, background: 'var(--bg)', paddingBlock: 'var(--space-2)', paddingLeft: 'var(--space-10)' }}>
            <span className="ai-thinking-dot" aria-hidden="true" />
            <span>{STAGE_LABEL.generate}</span>
          </div>
        )}
        {time}
      </div>
    );
  }

  return (
    <div
      role="article"
      aria-label="相談への答え"
      // ストリーミング中は aria-busy=true。完了時にまとまった本文として読まれるようにする。
      aria-busy={isStreaming || undefined}
    >
    {/* 💬 相手のアイコン（左）＋名前の行（13/--text-2）＋答えのカード（LINE の相手の吹き出しと同じ並び・2026-09-30） */}
    {/* 本を探す問いは、見つかった本を並べる答えなので、ひとりの著者の名前にしない（「N 冊の本」・本ごとにの結論と同じ）。 */}
    <PartnerRow partner={isLookup ? perbookSummaryPartner(partner) : partner} onOpenList={openPartnerList}>
    <div style={answerCard}>
      {/* 本ごとにで送ったのに、並べる本が足りずに「まとめて」で答えたとき（SPEC §3）。書き始める前から出す。 */}
      {fallbackNote && (
        <p style={{ margin: '0 0 var(--space-2)', fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5 }}>
          {/* 折り返すときは「、」のあとで（「まと／めて」と切らない）。 */}
          {fallbackNote}<span style={{ whiteSpace: 'nowrap' }}>まとめて答えました</span>
        </p>
      )}
      {showStageBlock || waitingHead ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          {/* 親が role="log" aria-live なので、ここで二重に live 領域を作らない。 */}
          <div className="ai-thinking">
            <span className="ai-thinking-dot" aria-hidden="true" />
            <span>{STAGE_LABEL[stage] || (waitingHead ? STAGE_LABEL.generate : '答えを準備しています…')}</span>
          </div>
          <div className="ai-skeleton" aria-hidden="true">
            <div className="ai-skeleton-line" style={{ width: '88%' }} />
            <div className="ai-skeleton-line" style={{ width: '74%' }} />
            <div className="ai-skeleton-line" style={{ width: '62%' }} />
          </div>
          {/* 8 秒たっても 1 文字も来ないとき（止めるのは入力欄の右のボタン）。形の下に足すので、骨組みは動かさない。 */}
          {slow && (
            // 文節の切れ目でだけ折り返す（「お待ちくだ／さい」と語の途中で切らない・2026-10-04）。
            <p style={{ margin: 0, fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
              {/* 折り返すときは「。」のあとで（文ごとのまとまり）。 */}
              <span style={{ display: 'inline-block' }}>時間がかかっています。</span><span style={{ display: 'inline-block' }}>もう少しお待ちください</span>
            </p>
          )}
        </div>
      ) : liveFused ? (
        <>
          {/* 1. 結論 → 2. 一歩（まだなら「答えを書いています…」を同じ場所に）→ 3. 根拠を見る（書き終わるまで押せない） */}
          <div style={readText}>
            {liveFused.conclusion.split('\n').filter((l) => l.trim()).map((l, i, arr) => (
              <p key={i} style={{ margin: i ? 'var(--space-2) 0 0' : 0 }}>{haltLead(renderBoldInline(l))}{tail === 'conclusion' && i === arr.length - 1 && cursor}</p>
            ))}
          </div>
          {/* 一歩がまだの間は、一歩の箱と同じ形（面・1 行目に「答えを書いています…」・3 行・押せない「行動に追加」）で待つ
              （以前は 44 の「答えを書いています…」→ 約 130 の箱に変わって、下が 87px 跳ねていた・2026-09-29）。 */}
          {/* 結論を書いている間は、その下に一歩の形も「根拠を見る」も出さない（結論が伸びるたびに下の箱が押し下げられて
              揺れていた・2026-09-30）。結論を書き終えてから一歩の形を出す（新しいものは下に足されるだけ＝読んでいる行は動かない）。 */}
          {tail === 'conclusion' || ((message.expect === 'lookup' || message.expect === 'lens') && !liveFused.action && !liveFused.question) ? null : liveFused.action ? renderAction(liveFused, 'var(--space-4)') : liveFused.question ? renderAsk(liveFused, 'var(--space-4)') : (
            <div aria-hidden="true" style={{ marginTop: 'var(--space-4)', ...nextStepBox }}>
              {/* 1 行目は点つきの「答えを書いています…」（SPEC §3・骨組みだけだと何を待っているか分からない）。
                  高さは小さな見出し（subLabel: 12・行間 1.5・下 4）と同じにして、一歩が来たときに跳ねさせない。 */}
              <div style={{ display: 'flex', alignItems: 'center', height: 'calc(var(--text-caption) * 1.5)', marginBottom: 'var(--space-1)' }}>
                <span className="ai-thinking" style={{ paddingBlock: 0 }}>
                  <span className="ai-thinking-dot" />
                  <span>{STAGE_LABEL.generate}</span>
                </span>
              </div>
              {/* 一歩はふつう 3 行（2 行だと、書き終わったときに「行動に追加」が一度上がってから下がっていた）。
                  書き始めてからも同じ 3 行ぶんを取っておく（renderAction の STEP_SKELETON_HEIGHT）。 */}
              {/* 最初の答え・続きの返事は問いの箱（2 行・ボタンなし）、行動を決める回は行動の箱（3 行＋押せない「行動に追加」）で待つ。 */}
              {(expectAction ? ['92%', '84%', '56%'].slice(0, STEP_SKELETON_LINES) : ['88%', '52%'].slice(0, ASK_SKELETON_LINES)).map((w) => (
                <div key={w} style={{ display: 'flex', alignItems: 'center', height: 'calc(var(--text-read) * 1.6)' }}>
                  <SkeletonBlock width={w} height={14} />
                </div>
              ))}
              {expectAction && (onAddAction || onAddActionPickBook) && (
                <button type="button" disabled tabIndex={-1} style={{ ...rowBtn, ...rowBtnOffOnFill, marginTop: 'var(--space-3)' }}>
                  <Target size="1.2em" aria-hidden="true" />行動に追加
                </button>
              )}
            </div>
          )}
          {/* 「根拠を見る」は書いている間も同じ場所に見せ、書き終わるまで押せない（--text-3・aria-disabled・SPEC §3）。
              見えない場所取りにすると、書き終わった瞬間に行が現れて目が跳ねていた。 */}
          {tail !== 'conclusion' && (
            <button type="button" aria-disabled="true" tabIndex={-1} style={evidencePending}>
              <span>根拠を見る</span>
              <ChevronDown size={20} aria-hidden="true" style={{ flexShrink: 0 }} />
            </button>
          )}
        </>
      ) : isStreaming ? (
        <div style={{ ...readText, whiteSpace: 'pre-wrap' }}>
          {message.content}
          <span className="streaming-cursor" aria-hidden="true" />
        </div>
      ) : message.notice ? (
        // 運営からの案内（月の上限・お試しの終了）。答え用の明朝ではなく UI の書体で。
        <>
          <p style={{ margin: 0, fontSize: 'var(--text-body)', color: 'var(--text)', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>
            {renderNoticeText(message.content)}
          </p>
          {onWriteLearning && /今月の AI/.test(message.content) && (
            <>
              <button type="button" onClick={onWriteLearning} style={{ ...rowBtn, marginTop: 'var(--space-3)' }}>
                <PencilLine size={16} aria-hidden="true" />学びを書く
              </button>
            </>
          )}
        </>
      ) : message.error ? (
        // 途中まで書けていた答え（通信が中断）は、書けたところを残して「もう一度」を添える。
        <>
          <p style={{ margin: 0, fontSize: 'var(--text-body)', color: 'var(--text)', lineHeight: 1.6, whiteSpace: 'pre-wrap', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks(message.content)}</p>
          {onRetry && (
            <button type="button" onClick={onRetry} style={{ ...rowBtn, marginTop: 'var(--space-3)' }}>
              <RotateCw size={16} aria-hidden="true" />もう一度
            </button>
          )}
        </>
      ) : parsed ? (
        <>
          {/* 1. 結論（読む文章＝明朝 18・行間 1.6） */}
          <div style={readText}>
            {parsed.conclusion.split('\n').filter((l) => l.trim()).map((l, i) => (
              <p key={i} style={{ margin: i ? 'var(--space-2) 0 0' : 0 }}>{haltLead(renderBoldInline(l))}</p>
            ))}
          </div>
          {/* 📕 積読から答える（2026-10-11）: 答えに『書名』で出てきた、まだ読んでいない本（本棚の本と同じ確かめ方）。押すと本の詳細へ。
              答えと行動をまとめた回（問いの無い答え）だけ結論のすぐ下。聞き返している回は「根拠を見る」の中（renderDetails）。 */}
          {!parsed.question && renderUnreadBooks('var(--space-3)')}
          {/* 本を探す問い: 見つかったメモの行を結論のすぐ下に開いて並べる（「根拠を見る」の代わり）。 */}
          {lookupRows.length > 0 && (
            <div style={{ marginTop: 'var(--space-3)' }} role="list" aria-label="見つかったメモ">
              {lookupRows.map((r) => (
                <div role="listitem" key={r.key}>
                  <LibrarySearchHit inline showStatus={false} result={{ book: r.book, hit: r.hit }} onOpen={(b, id) => { if (b?.id && onOpenBook) onOpenBook(b, id); }} />
                </div>
              ))}
            </div>
          )}
          {/* 🔖 結論のすぐ下のメモ 1 つは 2026-11-29 にやめた（オーナー「根拠を見るで同じことを見られる」・本と話している答えを主役に）。
              renderSpotlight は残す（戻すときはここで呼ぶ）。 */}
          {/* 2. 明日からできる一歩（＋ 行動に追加）か、あなたに聞きたいこと → 使ったメモの一行 → 3. 根拠（畳む） */}
          {/* まだ読んでいない本の行の下は、行の下の余白 12＋12＝24 で行動の箱へ（2026-10-11 ui-critic） */}
          {renderAction(parsed, !parsed.question && unreadInAnswer.length > 0 ? 'var(--space-3)' : 'var(--space-4)')}
          {renderAsk(parsed, 'var(--space-4)')}
          {renderEvidence()}
          {lookupRows.length === 0 && renderDetails(parsed)}
          {renderNote(parsed)}
        </>
      ) : (
        <div style={readText}><PlainAnswer text={message.content} /></div>
      )}
      {renderRefund()}
      {/* 語り口の一行はカードのいちばん最後（本ごとにと同じ順） */}
      {parsed && renderVoiceLine()}
      {/* 旧形式（見出しなし）でも行動化できるように */}
      {!parsed && canShowAction && !message.error && (
        actionAdded ? (
          <ActionAddedNote onOpenActions={onOpenActions} deadline={addedDeadline} focus={addedFocus} onUndo={handleUndoAdd} undoBusy={undoBusy} />
        ) : priorAdded ? (
          <ActionAddedNote already onOpenActions={onOpenActions} focus={priorAdded.focus} />
        ) : (
          // 答えのカード（--surface）の上なので、押せない間は副ボタンの押せない形（--separator の枠＋--text-3）。
          <button type="button" onClick={handleAddAction} disabled={actionBusy} style={primaryAction ? { ...(actionBusy ? uiBtnPrimaryOff : uiBtnPrimary), marginTop: 'var(--space-3)', gap: 'var(--space-2)' } : { ...rowBtn, marginTop: 'var(--space-3)', ...(actionBusy ? { color: 'var(--text-3)', borderColor: 'var(--separator)', opacity: 1, cursor: 'default' } : null) }}>
            <Target size="1.2em" aria-hidden="true" />行動に追加
          </button>
        )
      )}
      {time}
    </div>
    </PartnerRow>
    </div>
  );
}


// ===== 🎯 相談相手の選択（すべての本 / 1 冊 / 数冊） =====
const SCOPE_ALL_LABEL = 'すべての本';

function scopeLabelFor(ids, books) {
  if (!ids || ids.length === 0) return SCOPE_ALL_LABEL;
  if (ids.length === 1) {
    const b = (books || []).find((x) => x.id === ids[0]);
    return b ? `『${b.title}』` : '1 冊';
  }
  return `選んだ ${ids.length} 冊`;
}

// 入力欄のすぐ上のチップ（見た目 32・押せる範囲 44。DESIGN §5 チップ）。
// 見た目の文字（相談相手：…）がそのまま読み上げ名になる（label-in-name）。
// 押せる範囲 44 は保ったまま、上下のはみ出し（(32-44)/2）を負の余白で打ち消す。
// 既定から変えているとき（絞った相談相手・本ごとに）は --accent-soft の面。
function BarChip({ name, value, active, disabled, onClick, compact = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-haspopup="dialog"
      aria-label={compact ? `${name.replace(/：$/, '')}：${value}` : undefined}
      // 答えを作っている間も薄くしない（DESIGN §5 押せないボタン）。文字色を 1 段落として示す。
      // 外側の負の余白は見た目の高さ（32 か文字の 1.8 倍）に合わせる（文字最大で上下が欠けていた・2026-10-11 リリース前の採点）。
      style={{ minWidth: 0, maxWidth: '100%', minHeight: 44, margin: 'min(0px, calc((max(var(--space-8), 1.8em) - 44px) / 2)) 0', display: 'inline-flex', alignItems: 'center', padding: 0, background: 'none', border: 'none', cursor: disabled ? 'default' : 'pointer', fontFamily: 'inherit', fontSize: 'var(--text-meta)', opacity: 1 }}
    >
      <span style={{
        // 高さは 32 か文字の 1.8 倍の高いほう（文字を大きくしたときに字がチップの上下に詰まった・2026-10-10 ui-critic）。
        minWidth: 0, display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', height: 'max(var(--space-8), 1.8em)', padding: '0 var(--space-3)',
        borderRadius: 'var(--radius)', background: active ? 'var(--accent-soft)' : 'var(--fill)', color: disabled ? 'var(--text-2)' : 'var(--text)',
        fontSize: 'var(--text-meta)', fontWeight: 600,
      }}>
        {/* 会話が始まったら（compact）名前を外して中身だけ（「すべての本 ▾」「まとめて ▾」・1 行に収める・2026-10-10）。 */}
        {!compact && <span style={{ color: 'var(--text-2)', fontWeight: 400, flexShrink: 0 }}>{name}</span>}
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{value}</span>
        {/* 文字の横のアイコンは em で（文字サイズの設定に合わせて大きくなる・DESIGN §5） */}
        <ChevronDown size="1.2em" aria-hidden="true" style={{ color: 'var(--text-2)', flexShrink: 0 }} />
      </span>
    </button>
  );
}

// 相談相手 ＋ 答え方（2026-09-27）。答え方は相談相手が 1 冊のときは出さない（mode=null・並べる本が無い）。
// 1 行に収めるため、「すべてに戻す」は答え方のチップが無いとき（1 冊に絞ったとき）だけ。
// 数冊に絞ったときは相談相手のシートの「すべての本」から戻す。
// compact（会話が始まったあと）: チップの名前（相談相手：・答え方：）を外し、いつも 1 行に収める（長いほうが … で縮む・2026-10-10 ui-critic）。
function ScopeBar({ label, scoped, onOpen, onReset, disabled, mode = null, onOpenMode, noBorder = false, compact = false }) {
  const showMode = mode != null && !!onOpenMode;
  return (
    // 「すべてに戻す」を出すときは折り返さず、長い書名のチップの方を縮めて（… で省略）1 行に収める。
    <div style={{ display: 'flex', flexWrap: compact || (scoped && !showMode) ? 'nowrap' : 'wrap', alignItems: 'center', columnGap: 'var(--space-2)', rowGap: 'var(--space-3)', padding: 'var(--space-2) var(--space-4) 0', flexShrink: 0, minWidth: 0, borderTop: noBorder ? 'none' : '1px solid var(--separator)' }}>
      <BarChip name="相談相手：" value={label} active={scoped} disabled={disabled} onClick={onOpen} compact={compact} />
      {/* 名前を外した形で文字が大きいときは「まとめて答える」（「まとめて」だけだと頼みごとに読めた・2026-12-02 ui-critic） */}
      {showMode && (
        <BarChip name="答え方：" value={compact && isLargeText() ? `${answerModeLabel(mode)}答える` : answerModeLabel(mode)} active={mode === 'perbook'} disabled={disabled} onClick={onOpenMode} compact={compact} />
      )}
      {scoped && !showMode && (
        <button type="button" onClick={onReset} disabled={disabled} style={{ ...uiBtnLink, margin: 'calc((var(--space-8) - 44px) / 2) 0', marginRight: 'calc(-1 * var(--space-1))', flexShrink: 0, whiteSpace: 'nowrap', ...(disabled ? { color: 'var(--text-3)', opacity: 1, cursor: 'default' } : null) }}>
          すべてに戻す
        </button>
      )}
    </div>
  );
}

// 📚 答え方のシート（まとめて / 本ごとに）。行を押すと選んで閉じる＝右上は何も変えずに閉じる「キャンセル」
// （相談相手のシート・ほかのシートと同じ閉じ方・2026-09-29）。下の決定ボタンは無し。
// 行の形は相談相手のシートと同じ（選んだ行は右端のチェックだけ）。
function AnswerModeSheet({ value, onClose, onSelect }) {
  const rowStyle = {
    width: '100%', display: 'flex', alignItems: 'center', gap: 'var(--space-3)', padding: 'var(--space-3) var(--space-4)', minHeight: 56,
    borderRadius: 'var(--radius)', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
    border: '1px solid var(--separator)', background: 'var(--surface)',
  };
  return (
    <BottomSheet title="答え方" onClose={onClose}>
      <div role="radiogroup" aria-label="答え方" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', paddingBottom: 'var(--space-2)' }}>
        {ANSWER_MODES.map((m) => {
          const on = value === m.id;
          return (
            <button key={m.id} type="button" role="radio" aria-checked={on} onClick={() => onSelect(m.id)} style={rowStyle}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: 'var(--text-body)', fontWeight: 600, color: 'var(--text)', lineHeight: 1.3 }}>{m.label}</span>
                <span style={{ display: 'block', marginTop: 'var(--space-1)', fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5 }}>{m.sub}</span>
              </span>
              <span aria-hidden="true" style={{ width: 24, height: 24, flexShrink: 0, color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                {on && <Check size={22} strokeWidth={2} />}
              </span>
            </button>
          );
        })}
      </div>
    </BottomSheet>
  );
}

// 本ごとのメモ件数を、同じアプリの起動中は覚えておく（2 回目からは開いた瞬間に一覧を出す＝
// 骨組みの短いシートが出てから高さが伸びる、をなくす・数え直しは裏で・2026-09-29）。
const scopeCountsMemory = { uid: null, counts: null };
// pickTwo: 「2 冊を選んで、考えをぶつける」から開いたとき（2026-11-26）。題は「ぶつける 2 冊を選ぶ」・はじめは何も選ばない・
//   「すべての本」の行は出さない・2 冊まで・ちょうど 2 冊のときだけ「2 冊でぶつける」。
const PAIR_MAX = 2;
function ScopeSheet({ books = [], userId, initial = [], onClose, onApply, pickTwo = false }) {
  const [mode, setMode] = useState(pickTwo || initial.length ? 'pick' : 'all');
  const [picked, setPicked] = useState(new Set(initial));
  const [counts, setCounts] = useState(() => (scopeCountsMemory.uid === userId ? scopeCountsMemory.counts : null)); // Map<bookId, メモ件数>

  // 本ごとのメモ件数（メモの無い本は根拠が無いので選べない）。
  useEffect(() => {
    if (!userId || !isSupabaseConfigured) return undefined;
    let alive = true;
    (async () => {
      // 1000 件を超えても本ごとの件数が狂わないよう、ページを分けて全部数える。
      let data = null;
      try {
        ({ data } = await fetchAllRows(() => supabase.from('book_memos').select('id, book_id').eq('user_id', userId).order('id', { ascending: true })));
      } catch { /* 数えられなければ件数なし（本の状態で並べる） */ }
      if (!alive) return;
      const m = new Map();
      (data || []).forEach((r) => { if (r.book_id) m.set(r.book_id, (m.get(r.book_id) || 0) + 1); });
      if (data) { scopeCountsMemory.uid = userId; scopeCountsMemory.counts = m; }
      setCounts(m);
    })();
    return () => { alive = false; };
  }, [userId]);

  const countsLoading = counts == null && !!userId && isSupabaseConfigured;
  const hasKnowledge = (b) => (counts?.get(b.id) || 0) > 0 || !!(b.leverageMemo || '').trim() || !!(b.aiSummary || '').trim();
  const canPick = (b) => counts == null || hasKnowledge(b);
  const list = [...books]
    .filter((b) => b.status === 'reading' || b.status === 'done' || (counts?.get(b.id) || 0) > 0)
    .sort((a, b) => (counts?.get(b.id) || 0) - (counts?.get(a.id) || 0));
  // 選べる本（メモ・まとめのある本）を上に、メモがまだない本はその下にまとめる（「メモがまだありません」を行ごとに繰り返さない）。
  const pickable = list.filter(canPick);
  const notPickable = list.filter((b) => !canPick(b));
  const noneToPick = !countsLoading && pickable.length === 0;

  const toggle = (id) => {
    setMode('pick');
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (pickTwo && next.size >= PAIR_MAX) return prev; // 2 冊まで（外してから選び直す）
      else next.add(id);
      return next;
    });
  };
  const pairFull = pickTwo && picked.size >= PAIR_MAX;
  const canApply = pickTwo ? picked.size === PAIR_MAX : (mode === 'all' || picked.size > 0);
  const apply = () => onApply(mode === 'all' ? [] : [...picked]);

  // iOS の一覧の形: 選んだ行は右端のチェックだけで示す（丸いラジオ風の印や色の面は使わない）。
  const rowStyle = {
    width: '100%', display: 'flex', alignItems: 'center', gap: 'var(--space-3)', padding: 'var(--space-3) var(--space-4)', minHeight: 56,
    borderRadius: 'var(--radius)', cursor: 'pointer', fontFamily: 'inherit', textAlign: 'left',
    border: '1px solid var(--separator)', background: 'var(--surface)',
  };
  const mark = (on) => (
    <span aria-hidden="true" style={{ width: 24, height: 24, flexShrink: 0, color: 'var(--accent)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      {on && <Check size={22} strokeWidth={2} />}
    </span>
  );

  return (
    <BottomSheet
      title={pickTwo ? 'ぶつける 2 冊を選ぶ' : '誰に相談しますか？'}
      onClose={onClose}
      dismissLabel="キャンセル"
      footer={(
        <button type="button" onClick={apply} disabled={!canApply} style={canApply ? uiBtnPrimary : uiBtnPrimaryOff}>
          {pickTwo ? '2 冊でぶつける' : mode === 'all' ? 'すべての本に相談する' : picked.size === 1 ? 'この本に相談する' : `${picked.size} 冊に相談する`}
        </button>
      )}
    >
      {!pickTwo && (
        <button type="button" onClick={() => { setMode('all'); setPicked(new Set()); }} aria-pressed={mode === 'all'} style={{ ...rowStyle, marginBottom: 'var(--space-6)' }}>
          <span style={{ flex: 1, minWidth: 0, fontSize: 'var(--text-body)', fontWeight: 600, color: 'var(--text)' }}>すべての本（おすすめ）</span>
          {mark(mode === 'all')}
        </button>
      )}
      <p style={{ ...groupTitle, marginBottom: 'var(--space-2)' }}>{pickTwo ? `本を選ぶ（${picked.size} / ${PAIR_MAX} 冊）` : (countsLoading || pickable.length > 1) ? '本に絞る' : '本に絞る'}</p>
      {/* 件数を数え終わるまでは行の形だけ（あとで並び替わって跳ねないように）。行の数は、読書中・読了の本の数
          （＝出てくる行のおよその数・最大 6）にして、シートの高さが数え終わってから伸びないようにする（2026-09-29）。
          形の高さは本の行と同じ 72（表紙・書名・メモの件数の 2 行・2026-09-30）。 */}
      {countsLoading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {Array.from({ length: Math.min(6, Math.max(3, list.length)) }, (_, i) => <SkeletonBlock key={i} height={72} radius="var(--radius)" />)}
        </div>
      )}
      {/* 選べる本が 1 冊も無い: 行を並べず 1 行だけ（選べない行を並べても押せないので）。 */}
      {noneToPick && (
        <p style={{ margin: 0, fontSize: 'var(--text-sub)', color: 'var(--text-2)', lineHeight: 1.5 }}>メモのある本はまだありません</p>
      )}
      {!noneToPick && !countsLoading && (
        <>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
            {pickable.map((b) => {
              const on = mode === 'pick' && picked.has(b.id);
              const n = counts?.get(b.id) || 0;
              // 2 冊を選び終えたら、ほかの行は押せない形（文字色を落とす・薄くはしない）。
              const locked = pairFull && !on;
              return (
                <button key={b.id} type="button" onClick={() => toggle(b.id)} aria-pressed={on} aria-disabled={locked || undefined} style={locked ? { ...rowStyle, cursor: 'default' } : rowStyle}>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 'var(--text-body)', fontWeight: 600, color: locked ? 'var(--text-3)' : 'var(--text)', lineHeight: 1.3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.title}</span>
                    {counts != null && (
                      <span style={{ display: 'block', marginTop: 'var(--space-1)', fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5 }}>{n > 0 ? `メモ ${n} 件` : 'この本のまとめあり'}</span>
                    )}
                  </span>
                  {mark(on)}
                </button>
              );
            })}
          </div>
          {/* メモがまだない本は、見出し 1 つの下にまとめて（押せない・文字色を落とす。薄くはしない）。 */}
          {notPickable.length > 0 && (
            <>
              <p style={{ ...groupTitle, margin: 'var(--space-6) 0 var(--space-2)' }}>メモがまだない本</p>
              {/* 押せる行（枠つきのカード）と見分けがつくよう、枠のない 1 行の一覧にする。 */}
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {notPickable.map((b, i) => (
                  <li key={b.id} style={{ display: 'flex', alignItems: 'center', minHeight: 44, borderTop: i > 0 ? '1px solid var(--separator)' : 'none', fontSize: 'var(--text-sub)', color: 'var(--text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{b.title}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </BottomSheet>
  );
}
