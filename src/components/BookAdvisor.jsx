// 🔍 AI 選書アドバイザー（「相談して選ぶ」）。課題ヒアリング（ウィザード）→
// Claude による推薦 → セットアップシート引き継ぎ + 会話履歴。App.jsx から
// 切り出した自己完結コンポーネント。props: onAddBook / sessionApi / books。

import { ADVISOR_EXAMPLES, ADVISOR_EXAMPLES_NEW_READER, advisorExamplesFor } from '../lib/advisorExamples';
import { useChatImmersive } from '../hooks/useChatImmersive';
import { useKeepScrollAnchored } from '../hooks/useKeepScrollAnchored';
import { Fragment, useState, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import TokenUsageSheet from './TokenUsageSheet';
import {
  ArrowUp as IcSend,
  Check as IcCheck,
  ChevronLeft as IcBack,
  History as IcHistory,
  MessageSquarePlus as IcNewChat,
  Plus as IcPlus,
  RotateCw as IcRetry,
} from 'lucide-react';
import { callClaude, sanitizeForPrompt, gatherAdvisorContext, prewarmAdvisorContext, isAiNoticeString, loadPrompts } from '../lib/ai';
import { streamClaude } from '../lib/streamClaude';
import { ensureAiConsent } from '../lib/aiConsent';
import { MODEL_FAST, MODEL_ADVISOR } from '../lib/models';
import { LIMITS, clamp } from '../lib/limits';
import { toMessage } from '../lib/errors';
import { track } from '../lib/analytics';
import RoadmapReflectSheet from './RoadmapReflectSheet';
import { useGoals } from '../hooks/useGoals';
import { roadmapHorizons } from '../lib/goalRoadmap';
import { isStrictMatch, isExactMatch } from '../lib/bookMatch';
import { verifyBookExists, checkImageExists } from '../lib/bookCover';
import { normalizeAdvisorRecs, resolveMixedRec, focusText, emptyReasonOf } from '../lib/advisorRecs';
import { gatherCandidates, candidatesBlock, matchCandidate, applyCandidate, cleanKeywords } from '../lib/advisorCandidates';
import { readerLevel, levelBlock, levelNote, loadLevelPref, saveLevelPref, LEVEL_PREFS, LEVEL_PREF_LABELS } from '../lib/readerLevel';
import { appNow } from '../lib/appNow';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { TASTE_PREFS, TASTE_LABELS, tasteNote, tasteResultLine, rankByTaste, tasteBlock } from '../lib/bookTaste';
import { searchBooksFlat as searchBooksAPIFlat } from '../lib/bookSearch';
import { STORE_DISCLOSURE_TEXT } from '../lib/rakutenLink';
import AdvisorStoreLinks from './AdvisorStoreLinks';
import { nextResetLabelJa, requestPaywall, isFreePoolOut, FREE_POOL_EVENT } from '../lib/freeTrial';
import { monthDayLabelJa } from '../lib/tokens';
import { showFreeTokenCount, remainingAdvisorLabel, canStartAdvisor, advisorConsultImpact } from '../lib/tokenAmounts';
import { isLowTokens } from '../lib/tokenUsage';
import { fmtTokens } from '../lib/consultHelpers';
import { trialCancelShortLine } from '../lib/trialNudge';
import TokensOutCard from './TokensOutCard';
import PoolOutCard from './PoolOutCard';
import { groupTitle, btnPrimary as uiBtnPrimary, btnGhost as uiBtnGhost, btnGhostOff as uiBtnGhostOff, btnLink as uiBtnLink, btnLinkQuiet as uiBtnLinkQuiet, backChevronPull, card as uiCard, segTrack, segOption } from '../styles/ui';
import { useAuth } from '../hooks/useAuth';
import { useHaptic } from '../hooks/useHaptic';
import { useToast } from './Toast';
import { useConfirm } from './ConfirmDialog';
import MarkdownSections from './MarkdownSections';
import Spinner from './Spinner';
import { TabPanelSkeleton } from './lazyParts';
// 過去の AI 選書の上の行（押し込まれた画面の形）と日付の書き方。行はスクロールの箱の外に置く（2026-10-04）。
import { AdvisorNavBar, AdvisorHistoryList, AdvisorSessionDetail, formatDate as advisorSessionDate } from './AdvisorHistory';
import ErrorMessage from './ErrorMessage';
import { SkeletonBlock } from './Skeleton';
import TightBubble, { withPhraseBreaks, withBulletLines, longestPhraseLength } from './TightBubble';
import MiniCover from './MiniCover';
import CareNote from './CareNote';
import { displayUserText, concernOf, interviewPairsOf, confirmedOf, advisorSetupPayload, spaceDurationUnits } from '../lib/advisorText';
import { MAX_INTERVIEW_QUESTIONS, OPT_UNSURE, OFF_PLACEHOLDER, parseInterviewStep, interviewChips, starterOf, toggleChoice, choiceSelected, buildPriorQA, buildRecoMessage, spokenAnswers, needsCareLine } from '../lib/advisorInterview';
import { usePaywall } from '../state/PaywallContext';
import { findDuplicateBook } from '../lib/checkDuplicate';
import { filterProseTitles, proseTitleLists } from '../lib/advisorProse';
import { dropSummarySection, introTextOf } from '../lib/advisorSummary';
import { useEdgeSwipeBack } from '../hooks/useEdgeSwipeBack';
import { useComposerHeight } from '../hooks/useComposerHeight';
import { scrollBehavior } from '../lib/motion';

const AdvisorAddConfirmModal = lazy(() => import('./AdvisorAddConfirmModal'));

// ── AI 選書の部品（DESIGN.md のトークンのみ。見た目は 相談＝MyBookBrain に揃える） ──
// カード: --surface ＋ 枠 --separator ＋ 角丸 12 ＋ 内側 16。影なし。
const cardStyle = { background: 'var(--surface)', border: '1px solid var(--separator)', borderRadius: 'var(--radius)', padding: 'var(--space-4)' };
const advisorWizardCard = { ...cardStyle, animation: 'fadeIn .25s' };
const headingStyle = { fontSize: 'var(--text-heading)', fontWeight: 600, color: 'var(--text)', margin: 0, lineHeight: 1.3 };
// 相談（MyBookBrain）の上の行と同じ寸法（高さ 52・左 16）。右端のアイコンは押せる範囲 44 のまま
// 右の余白を 4 にして、見た目の右端を相談と同じ位置（16）にそろえる（DESIGN §5「画面上部の 1 行」）。
const topRow = { flexShrink: 0, display: 'flex', alignItems: 'center', gap: 'var(--space-1)', minHeight: 52, padding: '0 var(--space-1) 0 var(--space-4)' };
const iconBtn = { width: 44, height: 44, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'none', border: 'none', borderRadius: 999, color: 'var(--text-2)', cursor: 'pointer', padding: 0, fontFamily: 'inherit', flexShrink: 0 };
// 読む文章（AI の答え・推薦理由）＝明朝 18・行間 1.6。
const readText = { fontFamily: 'var(--font-read)', fontSize: 'var(--text-read)', lineHeight: 1.6, color: 'var(--text)' };
// カード内の小見出しラベル（DESIGN §5 groupTitle: 12/600/--text-2）と本文。
const fieldLabel = { ...groupTitle, margin: 0 };
const fieldText = { fontSize: 'var(--text-sub)', color: 'var(--text)', lineHeight: 1.6, margin: 'var(--space-1) 0 0' };
// 推薦カードの頭（表紙の横に書名・文字が大きい設定は表紙の下に書名）
const recHeadStyle = (large) => (large
  ? { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 'var(--space-3)' }
  : { display: 'flex', alignItems: 'flex-start', gap: 'var(--space-3)' });
// 骨組みの字（本物と同じ組みで字だけ透明にして、行の高さを本物とそろえる）
const ghostText = { color: 'transparent', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' };

// 推薦カードの表紙（52×74）。表紙が無い・読めないときは書名入りの色面に替える（消して書名が左へ動かない・2026-12-02 ui-critic）。
function RecCover({ title, cover }) {
  const [failed, setFailed] = useState(false);
  if (cover && !failed) {
    return (
      <img src={cover} alt="" width="52" loading="lazy" decoding="async" onError={() => setFailed(true)}
        style={{ width: 52, height: 74, objectFit: 'cover', borderRadius: 'var(--radius-cover)', flexShrink: 0, background: 'var(--fill)' }} />
    );
  }
  return <MiniCover title={title} width={52} height={74} small />;
}
// 答えの書き出し＝入力欄の下の控えめなチップ（塗らず枠 --border・文字 --text-2・15・高さ 44。
//   押すと入力欄に入るだけ＝答えを決めない・2026-10-08 ui-critic「自分の言葉がまだ主役に見えない」）。
//   選択中（「どれも少し違う」）は --accent-soft ＋ --accent 600。
const answerChip = {
  minHeight: 44,
  maxWidth: '100%',
  padding: 'var(--space-2) var(--space-3)',
  textAlign: 'left',
  background: 'transparent',
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius)',
  color: 'var(--text-2)',
  fontSize: 'var(--text-sub)',
  fontFamily: 'inherit',
  lineHeight: 1.5,
  cursor: 'pointer',
  touchAction: 'manipulation',
  wordBreak: 'keep-all',
  overflowWrap: 'anywhere',
};
// 問いのカードの脇役の文字ボタン（前の問いに戻る・このくらいで探して）。栗色にしない＝控えめな文字ボタン（DESIGN §5）。
// 文字の大きさの設定が大きいとき（ルートの文字 22px 以上）。入力欄の例を短くする（右の送るボタンの横で 1 行に収める）。
const isLargeText = () => { try { return parseFloat(getComputedStyle(document.documentElement).fontSize) >= 22; } catch { return false; } };
const quietLink = uiBtnLinkQuiet;
// 答えた問い（会話の流れとして残す・いまの問いより控えめ＝15/--text-2）。
const askedText = { fontSize: 'var(--text-sub)', color: 'var(--text-2)', lineHeight: 1.6, margin: 0, wordBreak: 'keep-all', overflowWrap: 'anywhere', textWrap: 'pretty' };
// いまの問い（17/600・文節で折り返す）。
// AI の問いは文節で止めずに流す（DESIGN §2・右が大きく空いていた・2026-11-18 ui-critic）。終わりの「？」だけ前の 2 字とつなぐ。
const questionText = { fontSize: 'var(--text-body)', fontWeight: 600, color: 'var(--text)', lineHeight: 1.5, margin: 0, wordBreak: 'normal', lineBreak: 'strict', textWrap: 'pretty', overflowWrap: 'anywhere' };
// 「読みたいに追加」後の表示（押せない状態はボタンではなく文字で示す。相談の「行動に追加しました」と同じ）。
// ユーザーの相談＝右寄せの --fill 吹き出し（相談と同じ）。
// 相談の吹き出しと同じ: 文字に沿って縮む（TightBubble・最大 85%）・文節の切れ目でだけ折り返す（BudouX の <wbr>＋keep-all・2026-09-29）。
const userBubble = { maxWidth: '85%', padding: 'var(--space-3) var(--space-4)', borderRadius: 'var(--radius)', background: 'var(--fill)', color: 'var(--text)', fontSize: 'var(--text-body)', lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'keep-all', overflowWrap: 'anywhere', textWrap: 'pretty' };
const answerChipSelected = { background: 'var(--accent-soft)', border: '1px solid var(--accent-soft)', color: 'var(--accent)', fontWeight: 600 };
// 推薦カードの購入リンク（Amazon・楽天ブックス）は AdvisorStoreLinks.jsx（過去の AI 選書と共通・2026-10-04）。

// 推薦の前置きを 1 段落の文にするのは lib/advisorSummary.js の introTextOf（過去の AI 選書と共通・2026-10-04）。
// 前置き＝本のカードより控えめな 1 段落（15/--text-2）。
const introText = { fontSize: 'var(--text-sub)', color: 'var(--text-2)', lineHeight: 1.6, margin: 0 };

// 問いの終わりの「？」「。」を前の 2 文字とつなぐ（行頭に「？」だけを残さない・2026-10-09 ui-critic）。
//   文字を大きくして最後の文節が 1 行に入らないとき、ブラウザは記号の前でも割るので、末尾は折り返さない塊にする。
function flowGluedEnd(text) {
  const t = String(text || '');
  const m = t.match(/^([\s\S]*?)([^\s]{2}[？?。！!]+)$/u);
  if (!m) return t;
  return <>{m[1]}<span style={{ whiteSpace: 'nowrap' }}>{m[2]}</span></>;
}

// 案内文の「10月1日」を途中で改行させない（サーバーの文に結合文字が無い場合の保険）。
function keepDateTogether(text) {
  const re = /(\d{1,2}\u2060?月\u2060?\d{1,2}\u2060?日)/;
  // 日付の外は文節の切れ目でだけ折り返す（「無料期／間」「トーク／ン」と語の途中で切らない・使う側で keep-all・2026-10-04）。
  return String(text || '').split(re).map((p, i) => (i % 2 === 1 ? <span key={i} style={{ whiteSpace: 'nowrap' }}>{p}</span> : <Fragment key={i}>{withPhraseBreaks(p)}</Fragment>));
}

export { ADVISOR_EXAMPLES_NEW_READER, advisorExamplesFor };
// 空の画面の見出しと説明・入力欄の案内（相談の「困っていることを、相談してください」と書く場所を迷わせない）。
export const ADVISOR_START_TITLE = '次に読む本を探す';
export const ADVISOR_PLACEHOLDER = '悩みを書くと、本を探します';
// 文字が大きいときは 1 行に収まる短い例（2026-10-11 リリース前の採点）。
export const ADVISOR_PLACEHOLDER_SHORT = '悩みを書く';

// 文字の大きさの設定が大きいとき（ルートの文字 22px 以上・ShareSheet と同じ目安）。欄の中の例を 1 行に収まる短い文にする。
const rootTextLarge = () => {
  try { return parseFloat(getComputedStyle(document.documentElement).fontSize) >= 22; } catch { return false; }
};

// 目安の数と助数詞の間の空きは lib/advisorText.js の spaceDurationUnits（過去の AI 選書と共通・2026-11-28）。
export { spaceDurationUnits };

// 受け取った悩み（確かめる一歩のカード）。文節の切れ目で折り返す（「でしょ／うか」と割れていた・2026-11-23 点検）。
//   文字が大きいとき（rootTextLarge）は 4 行で切り、「全文を見る」で開く（長いまとめが「合っている／少し違う（直す）」を
//   最初の画面の外へ押し出していた）。4 行に収まるときはボタンを出さない（目標の画面の「全文を見る」と同じ形）。
const summaryClamp = { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 4, overflow: 'hidden' };
// 2 行で切る 1 段落。切れているときだけ押せて、押すと全文（もう一度押すと閉じる）。
function ClampedLine({ text }) {
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || open) return undefined;
    const measure = () => { if (el.clientHeight > 0) setCut(el.scrollHeight - el.clientHeight > 1); };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, text]);
  // AI の文なので文節で止めずに流す（DESIGN §2・SummaryText と同じ）。
  const style = { fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.6, margin: 'var(--space-1) 0 0', wordBreak: 'normal', lineBreak: 'strict', textWrap: 'pretty', overflowWrap: 'anywhere', ...(open ? null : { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }) };
  return (
    <>
      <p ref={ref} style={style}>{text}</p>
      {(cut || open) && (
        // 「全文を見る ⌄」は SummaryText と同じ形（AI 選書の中で 1 つの形・2026-11-26 ui-critic）
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} style={{ ...uiBtnLinkQuiet, marginLeft: 'calc(-1 * var(--space-1))', marginBottom: 'calc(-1 * var(--space-2))', gap: 'var(--space-1)' }}>
          {open ? '閉じる' : '全文を見る'}<ChevronDown size="1em" aria-hidden="true" style={open ? { transform: 'rotate(180deg)' } : undefined} />
        </button>
      )}
    </>
  );
}

function SummaryText({ text }) {
  const ref = useRef(null);
  const [large] = useState(rootTextLarge);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  // 行頭の開き括弧は字の幅を半分に（本のカードの書名の『 と同じ halt・相談の答えとも同じ・2026-11-23）。
  const lead = /^[「『（]/.test(String(text || '')) ? String(text)[0] : '';
  useEffect(() => {
    const el = ref.current;
    if (!large || open || !el) return undefined;
    const measure = () => { if (el.clientHeight > 0) setCut(el.scrollHeight - el.clientHeight > 1); };
    measure();
    if (typeof ResizeObserver !== 'function') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [large, open, text]);
  return (
    <>
      {/* AI が書いた文なので、文節で止めずに流す（相談の答えと同じ＝word-break: normal・line-break: strict・
          keep-all だと「いまいちばん気に／なっているのでしょうか」のように右が大きく空いていた・2026-11-26 点検）。 */}
      <p ref={ref} style={{ ...questionText, fontWeight: 400, margin: 'var(--space-2) 0 0', ...(large && !open ? summaryClamp : null) }}>{lead && <span style={{ fontFeatureSettings: '"halt"' }}>{lead}</span>}{String(text || '').slice(lead.length)}</p>
      {large && (cut || open) && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          style={{ ...uiBtnLinkQuiet, marginLeft: 'calc(-1 * var(--space-1))', marginBottom: 'calc(-1 * var(--space-2))', gap: 'var(--space-1)' }}
        >
          {open ? '閉じる' : '全文を見る'}<ChevronDown size="1em" aria-hidden="true" style={open ? { transform: 'rotate(180deg)' } : undefined} />
        </button>
      )}
    </>
  );
}

// 4 つの切り替え（難しさ・本の選び方）を 2 つずつ 2 段にする目安（ルートの文字 20px 以上・
//   21px で「おまかせ」「いま話題」が面の端に触れた・2026-11-19 ui-critic）
const segTwoRows = () => {
  try { return parseFloat(getComputedStyle(document.documentElement).fontSize) >= 20; } catch { return false; }
};

// 聞き取りの問いの上限は lib/advisorInterview.js の MAX_INTERVIEW_QUESTIONS（芯が見えたら AI が先に止める）。

// 🧭 画面を離れても、おすすめ・会話を覚えておく（アプリの起動中だけ・ログイン中の人ごと）。
//   追加した本の詳細を開いて「‹ AI 選書」で戻ったとき、さっきのおすすめのまま戻れるように
//   （相談の `session` と同じ考え方・2026-09-29）。読み込み中の状態は覚えない。
const advisorMemory = { uid: null, state: null };
// AI に聞いている途中（ヒアリングの質問づくり・本を選ぶ推薦）の控え。画面を離れても止めずに最後まで作り、
// 結果は advisorMemory に書く（原価はもう払っているので捨てない・相談の backgroundAsk と同じ考え・2026-10-04）。
// { kind: 'interview' | 'reco', uid, done, promise }。戻ってきた画面は、終わるまで同じ待ちの形を出し、終わったら結果を出す。
let advisorPendingJob = null;
// 🗺 ほかの画面から「最初の悩み」に言葉を入れて開いたとき（記録の「分野」の「この分野の本を探す」・{ text, nonce }）。
// 同じ nonce は 1 回だけ入れる（タブを行き来しても、消した言葉が戻らないように）。送らない。
let appliedAdvisorDraft = null;


// barSlot: App のサブタブ（相談｜AI 選書）の行の右端の要素。履歴・新規のアイコンはそこへ出す（🕒 だけの行を作らない・2026-10-01 ui-critic）。
// onPushedViewChange(level): 過去の AI 選書（1）・その中身（2）を開いている間は、親が全体の見出しとサブタブを隠す
//   （押し込まれた画面は「‹ 戻り先」の行 1 本だけ＝相談の過去の相談と同じ・2026-10-04）。0 で戻す。
export default function BookAdvisor({ onAddBook, sessionApi, books, onSearchBook, onManualBook, onOpenBook, barSlot = null, onPushedViewChange = null, draftPreset = null, onOpenGoals = null, onConsult = null }) {
  // 🎁 AI 選書は 2026-11-25 から無料プランも使える（相談と同じ無料のトークンから・オーナー方針「最初の 1 年は会員数」
  //    「何を読めばよいか分からない人にも」）。使い切ったら、相談と同じく有料プランの画面が 1 回だけ重なる（streamClaude）。
  const { canBuyTokens, openTokenSheet, plan, tokensRemaining, purchasedTokens, trialEndsAt, tokenAllowance, freeMode } = usePaywall();
  // 🪙📊 トークンの使い方（使い切ったときの案内カードから開く・2026-10-11）。
  const [usageOpen, setUsageOpen] = useState(false);
  // 送るボタンのそばに残り（相談の上の行と同じ言い方「AI の答えは今月あと約 N 回 ›」・無料プランはプランの機能なので出さない・2026-09-29）。
  //   2026-11-23 ui-critic: 前は「1 回 約 25 トークン・今月の残り 800 トークン」で、相談のタブと量の言い方が違っていた。
  //   トークンの数は残りが少ないとき（showFreeTokenCount）と、押して開く「トークンの使い方」のシートで。
  const tokenTotal = tokensRemaining != null && Number.isFinite(Number(tokensRemaining)) ? Number(tokensRemaining) + (purchasedTokens || 0) : null;
  const showCostLine = tokenTotal != null && tokenTotal > 0;
  const tokensLow = isLowTokens(tokensRemaining, tokenAllowance, purchasedTokens);
  const advisorImpact = advisorConsultImpact(tokenTotal);
  // 生成中にアンマウントされたら進行中のストリームを中断する（コスト・二重セッション対策）。
  const activeControllerRef = useRef(null);
  const unmountedRef = useRef(false);
  // 実在検証の世代トークン（再生成で旧検証の結果適用を無効化する）。
  const verifyGenRef = useRef(0);
  // 直前の推薦の依頼（{ userMsg, sourceQuery }）。エラーの「もう一度試す」用。
  const lastRecoArgsRef = useRef(null);
  // 📚 本の候補（2026-11-17・lib/advisorCandidates.js）: 聞き取りの AI が出したいちばん新しい検索の言葉と、
  //   その言葉で集めている候補（{ key: 言葉をつないだ文字, promise }）。同じ言葉なら集め直さない。
  const keywordsRef = useRef([]);
  const candidatesRef = useRef(null);
  // 📚 読書の慣れ（2026-11-17・lib/readerLevel.js）: おまかせ（本棚の読了の冊数から）か、確かめのカードで本人が選んだ難しさ。
  //   候補を引くときに難しさの離れた本を下げ、推薦の AI にも渡す。選んだ難しさは端末に覚える。
  const [levelPref, setLevelPref] = useState(() => loadLevelPref());
  const levelPrefRef = useRef(levelPref);
  levelPrefRef.current = levelPref;
  const chooseLevel = (v) => { setLevelPref(v); saveLevelPref(v); };
  const currentLevel = () => readerLevel(books || [], levelPrefRef.current);
  // 📚 本の選び方（2026-11-19・lib/bookTaste.js）: おまかせ／名著／新しい本／いま話題。その回だけ（端末に覚えない＝次の相談はおまかせから）。
  //   候補の並びをこの選び方に合う本が先になるように並べ替え、推薦の AI にも 1 段で渡す。
  const [tastePref, setTastePref] = useState('auto');
  // おすすめを作ったときの選び方（結果の上に「名著を中心に探しました」を残す）
  const [recoTaste, setRecoTaste] = useState('auto');
  // 畳んだ「本の選び方」を開いているか（開いて選んだら開いたまま・おまかせに戻しても閉じない）
  const [tasteOpen, setTasteOpen] = useState(false);
  const tastePrefRef = useRef(tastePref);
  tastePrefRef.current = tastePref;
  const nowYear = () => appNow().getFullYear();
  // 本の選び方の畳んだ 1 行（確かめのカードの主ボタンの前と、直している間の欄の下の 2 か所から呼ぶ・1 か所で直せるように）。
  //   ふだんは畳む（多くの回はおまかせのまま押す＝主ボタンを悩みのまとめから離さない・ui-critic）。開いたら閉じるまで開いたまま。
  const tastePicker = () => (
              <details open={tasteOpen} onToggle={(e) => setTasteOpen(e.currentTarget.open)} style={{ marginTop: 'var(--space-4)' }}>
                <summary style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', minHeight: 'var(--tap-min)', cursor: 'pointer', listStyle: 'none', fontSize: 'var(--text-sub)' }}>
                  <span id="advisor-taste-label" style={{ flex: 1, fontSize: 'var(--text-sub)', fontWeight: 600, color: 'var(--text)' }}>本の選び方</span>
                  <span style={{ fontSize: 'var(--text-sub)', color: 'var(--text-2)', whiteSpace: 'nowrap' }}>{TASTE_LABELS[tastePref]}</span>
                  <ChevronDown className="fold-chevron" size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
                </summary>
                <div role="radiogroup" aria-labelledby="advisor-taste-label" aria-describedby="advisor-taste-note" style={{ ...segTrack, display: 'grid', gridTemplateColumns: segTwoRows() ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', marginTop: 0 }}>
                  {TASTE_PREFS.map((v) => (
                    <button key={v} type="button" role="radio" aria-checked={tastePref === v} onClick={() => setTastePref(v)} style={segOption(tastePref === v)}>
                      {TASTE_LABELS[v]}
                    </button>
                  ))}
                </div>
                <p id="advisor-taste-note" style={{ margin: 'var(--space-2) 0 0', fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                  {withPhraseBreaks(tasteNote(tastePref))}
                </p>
              </details>
  );
  const candidatesFor = (keywords) => {
    const words = cleanKeywords(keywords);
    if (words.length === 0) return Promise.resolve([]);
    const { level } = currentLevel();
    const key = `${words.join('|')}#${level}`;
    if (candidatesRef.current?.key === key) return candidatesRef.current.promise;
    // 並べ替え（本の選び方）は使うときに（先に集め始めたあとで選び方を変えても、集め直さない）
    const promise = gatherCandidates(words, { shelf: books || [], level }).catch(() => []);
    candidatesRef.current = { key, promise };
    return promise;
  };
  useEffect(() => {
    // StrictMode（dev）の疑似 unmount → 再マウントでフラグが立ちっぱなしに
    // ならないよう、マウント時に必ずリセットする。
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      // 本を選んでいる途中（推薦）は止めない＝離れても最後まで作って advisorMemory に残す（2026-10-04）。
      //   以前はここで止めていたため、ほかのタブへ移って戻るとヒアリングの答えも推薦も消え、トークンだけ減っていた。
      if (!(advisorPendingJob && !advisorPendingJob.done)) {
        try { activeControllerRef.current?.abort(); } catch { /* noop */ }
      }
    };
  }, []);

  // 旧: 挨拶 seed メッセージで例を箇条書き → サブタブ画面では冗長
  // (タップ不可で文字を読まされるだけ)。例はチップ UI に分離した。
  // 「📚 読みたいに追加」のタップ受付を触覚で即時 ack するため。
  const { user: advisorUser } = useAuth();
  // ⚡ 読書傾向コンテキストをタブ表示時に先読み — 推薦開始時にはキャッシュ済みで、
  // 「選んでいます…」までの初動が速くなる（ai.js 側で TTL キャッシュ）。
  useEffect(() => { prewarmAdvisorContext(advisorUser?.id); }, [advisorUser?.id]);
  const advisorHaptic = useHaptic();
  const advisorToast = useToast();
  const advisorConfirm = useConfirm();
  // 前回この画面を離れたときの状態（同じ人のときだけ）。
  const memo0 = useRef(advisorMemory.uid && advisorMemory.uid === (advisorUser?.id || null) ? advisorMemory.state : null).current || {};
  const [messages, setMessages] = useState(() => memo0.messages || []);
  const [input, setInput] = useState(() => memo0.input || "");
  const [recommendations, setRecommendations] = useState(() => memo0.recommendations || null);
  const [chatHistory, setChatHistory] = useState(() => memo0.chatHistory || []);
  // 直近の「ユーザーの課題」入力 — 本棚に追加した時に source_query として
  // 持ち回り、読書計画シートの投資目的にプレフィルする。
  const [lastUserQuery, setLastUserQuery] = useState(() => memo0.lastUserQuery || '');
  // 「📚 読みたいに追加」を押した本のタイトル set。
  // 連打防止 + UI 即時反映 (ボタンを「✅ 追加済み」表示に切替) の両方を担う。
  // 旧実装は addingTitle を「処理中の本」のロックに使い、AI 要約と DB
  // insert を await してから state を戻していたため、ボタンの反応に
  // 5〜15 秒かかっていた。新実装はクリック時 UI を即更新、すべての I/O は
  // .then() で fire-and-forget。失敗時のみ rollback。
  const [addedTitles, setAddedTitles] = useState(() => new Set(memo0.addedTitles || []));
  // 追加した本の id（書名 → id）。知らせの「元に戻す」などで本棚から消えたら「追加済み」を外す（2026-11-23 点検）。
  //   書名 → id の控えも、画面を離れて戻ったときに引き継ぐ（追加済みの印だけが戻り、元に戻したあとも「✓ 追加済み」のまま
  //   残っていた・2026-11-26）。同じ Map・Set を advisorMemory に持たせる（保存が離れたあとに終わっても、ここへ書かれる）。
  const addedIdsRef = useRef(memo0.addedIds instanceof Map ? memo0.addedIds : new Map());
  const addedSeenRef = useRef(memo0.addedSeen instanceof Set ? memo0.addedSeen : new Set());
  useEffect(() => {
    const ids = addedIdsRef.current;
    if (!ids.size || !Array.isArray(books)) return;
    // 一度本棚に見えた本だけを見張る（保存の直後で一覧にまだ載っていない間に外さない）。
    const seen = addedSeenRef.current;
    for (const [t, id] of ids) if (books.some((b) => b?.id === id)) seen.add(t);
    const gone = [...ids.entries()].filter(([t, id]) => seen.has(t) && !books.some((b) => b?.id === id)).map(([t]) => t);
    if (!gone.length) return;
    gone.forEach((t) => { ids.delete(t); seen.delete(t); });
    setAddedTitles((prev) => {
      const next = new Set(prev);
      gone.forEach((t) => next.delete(t));
      return next;
    });
  }, [books]);
  // 「読みたいに追加」を押して、同じ本かを確かめている間の本（まだ追加していない＝「追加済み」にしない）。
  const [checkingTitles, setCheckingTitles] = useState(() => new Set());
  // 「読みたいに追加」押下後に search の strict match 結果を確認させる
  // モーダル。{ rec, candidates } | null。確認後に proceedAdd(verifiedRec)
  // を呼んで実際の DB insert に進む。
  const [confirmAdd, setConfirmAdd] = useState(null);
  // 履歴サブビュー: 'chat' | 'history' | 'detail'
  const [view, setView] = useState('chat');
  const [selectedSession, setSelectedSession] = useState(null);
  // 履歴・履歴の中身では、左端から右へ払うと 1 段戻る（左上の ‹ と同じ・2026-09-29）。
  const stepBack = () => {
    if (view === 'detail') { setSelectedSession(null); setView('history'); }
    else setView('chat');
  };
  useEdgeSwipeBack({
    enabled: view === 'history' || view === 'detail',
    onBack: stepBack,
  });
  // 押し込まれた画面の深さを親へ（全体の見出し・サブタブを隠す／ブラウザの「戻る」を 1 段ずつ）。離れるときは 0 に戻す。
  const pushedLevel = view === 'detail' && selectedSession ? 2 : view === 'history' ? 1 : 0;
  const pushedCbRef = useRef(onPushedViewChange);
  useEffect(() => { pushedCbRef.current = onPushedViewChange; });
  useEffect(() => { pushedCbRef.current?.(pushedLevel); }, [pushedLevel]);
  useEffect(() => () => { pushedCbRef.current?.(0); }, []);
  // ブラウザ / Android の「戻る」（App の useHistoryBack が知らせる）は「‹」と同じく 1 段戻る。
  const stepBackRef = useRef(stepBack);
  useEffect(() => { stepBackRef.current = stepBack; });
  useEffect(() => {
    const onBack = () => stepBackRef.current();
    window.addEventListener('orime:advisor-back', onBack);
    return () => window.removeEventListener('orime:advisor-back', onBack);
  }, []);
  // 過去の AI 選書の中身を下へ送ったら、上の行の下に線（相談と同じ）。画面を切り替えたら戻す。
  const [pushedScrolled, setPushedScrolled] = useState(false);
  useEffect(() => { setPushedScrolled(false); }, [view]);
  const onPushedScroll = (e) => {
    const s2 = e.currentTarget.scrollTop > 0;
    if (s2 !== pushedScrolled) setPushedScrolled(s2);
  };
  // 現在進行中のセッション ID。null なら次回送信時に createSession で新規作成。
  const [currentSessionId, setCurrentSessionId] = useState(() => memo0.currentSessionId || null);
  // 検証が終わった時点の会話 ID（非同期の後で読むので ref でも持つ）。
  const sessionIdRef = useRef(currentSessionId);
  useEffect(() => { sessionIdRef.current = currentSessionId; }, [currentSessionId]);
  // ── 聞き取り（2026-10-08 作り直し・lib/advisorInterview.js） ───────────────────
  // 1 回に 1 つの開いた問い → 自分の言葉で答える（書き出しのチップは入力欄に入るだけ）→
  // 悩みの芯が見えたら「あなたの悩みを、こう受け取りました」を確かめる → 本を探す。
  const [concern, setConcern] = useState(() => memo0.concern || '');            // 初回の相談（課題）
  // いまの問い { question, options, summary } | null（以前の形＝問いの配列は読まない）
  const [interview, setInterview] = useState(() => (memo0.interview && !Array.isArray(memo0.interview) ? memo0.interview : null));
  // 答えた問い（interviewAnswers と同じ並び・「前の問いに戻る」で 1 つずつ戻す）
  const [interviewTrail, setInterviewTrail] = useState(() => (Array.isArray(memo0.interviewTrail) ? memo0.interviewTrail : []));
  const [interviewAnswers, setInterviewAnswers] = useState(() => memo0.interviewAnswers || []); // [{ q, a, off?, unsure? }]
  const [interviewLoading, setInterviewLoading] = useState(false); // 問いを考えている途中
  const [answerText, setAnswerText] = useState(() => memo0.answerText || ''); // 「自分の言葉で答える」の入力
  const [answerOff, setAnswerOff] = useState(() => !!memo0.answerOff);       // 「どれも少し違う」を押した
  // 確かめる一歩 { summary, from }（from＝「このくらいで探して」を押した問い・戻る先）| null
  const [summaryStep, setSummaryStep] = useState(() => memo0.summaryStep || null);
  const [correcting, setCorrecting] = useState(() => !!memo0.correcting);    // 「少し違う（直す）」で書いている
  const [correctionText, setCorrectionText] = useState(() => memo0.correctionText || '');
  // 推薦のもとにした悩み { summary, correction } | null（おすすめの上の 1 行・読書準備の課題）
  const [confirmed, setConfirmed] = useState(() => memo0.confirmed || null);
  // 送信の二重押しを止める同期の印（state は次の描画まで変わらないため）。
  const askingRef = useRef(false);
  // 問いを用意できなかった（{ answers, round }＝頼み直す材料）| null。黙って推薦へ進まない（2026-10-08 ui-critic）。
  const [interviewError, setInterviewError] = useState(() => memo0.interviewError || null);
  // いまの問い（「まだ言葉にできない」のあと、新しい問いへ読み上げの位置を移す）。
  const questionRef = useRef(null);
  const [recoLoading, setRecoLoading] = useState(false); // 推薦生成中
  // ⏹ 待っている間の「やめる」（2026-11-23 ui-critic: 問いを考えている間・本を選んでいる間は止められなかった）。
  //   interviewCtlRef＝いま聞いている問いの止め具（推薦は activeControllerRef）。waitBackRef＝やめたときに戻す画面
  //   （送る前の状態の控え）。止め具と戻す画面は advisorPendingJob にも持たせ、離れて戻ってきた画面でも「やめる」を出す
  //   （2026-11-26・前は止め具が前の画面にあり、戻ると止められなかった）。
  const interviewCtlRef = useRef(null);
  const waitBackRef = useRef(null);
  const userStoppedRef = useRef(null);
  // 8 秒たっても何も来ないとき「時間がかかっています。もう少しお待ちください。」（相談と同じ・形の下に足す）。
  const [slowWait, setSlowWait] = useState(false);
  const [recoStream, setRecoStream] = useState(''); // 推薦生成中のライブ前置き文（体感速度）
  const [recoError, setRecoError] = useState(() => memo0.recoError || null);
  // 🧯 無料の AI の全体の予算が今月は尽きた（サーバーの 402 free_pool を覚えた印・lib/freeTrial.js）。案内のカードはこの印で決める
  //   （エラー文の言い回しに頼らない・2026-11-26 ui-critic）。
  const [poolOut, setPoolOut] = useState(() => isFreePoolOut());
  useEffect(() => {
    const on = () => setPoolOut(isFreePoolOut());
    window.addEventListener(FREE_POOL_EVENT, on);
    return () => window.removeEventListener(FREE_POOL_EVENT, on);
  }, []);
  // 月の上限・プラン案内は「失敗」ではないので、再試行ボタンのない案内として出す（相談と同じ）。
  const [recoNotice, setRecoNotice] = useState(() => !!memo0.recoNotice);
  // 画面を離れても戻れるように、いまの状態を覚えておく（上の advisorMemory）。
  useEffect(() => {
    advisorMemory.uid = advisorUser?.id || null;
    advisorMemory.state = {
      messages, input, recommendations, chatHistory, lastUserQuery, addedTitles: [...addedTitles],
      addedIds: addedIdsRef.current, addedSeen: addedSeenRef.current,
      currentSessionId, concern, interview, interviewTrail, interviewAnswers,
      answerText, answerOff, summaryStep, correcting, correctionText, confirmed, interviewError, recoError, recoNotice,
    };
  }, [advisorUser?.id, messages, input, recommendations, chatHistory, lastUserQuery, addedTitles, currentSessionId, concern, interview, interviewTrail, interviewAnswers, answerText, answerOff, summaryStep, correcting, correctionText, confirmed, interviewError, recoError, recoNotice]);
  // Strict auto-scroll: only when a real append happens. Initial seed
  // message + any case where we would scroll from a zero baseline are
  // explicitly excluded so re-mounting the component (sub-tab switch)
  // can't pull the viewport down.
  const messagesEndRef = useRef(null);
  // 自動で送る先は 1 回に 1 つ（2026-11-21）。答えを送ると「いちばん下へ」「次の問いの先頭へ」「推薦の先頭へ」が
  //   続けて走り、画面が下へ行ってから上へ戻っていた。同じ瞬間に重なったら、優先の高いほう（推薦 3 ＞ 問い 2 ＞ 下 1）だけ。
  const scrollPlanRef = useRef({ t: null, prio: 0 });
  const planScroll = useCallback((prio, fn, delay = 60) => {
    const plan = scrollPlanRef.current;
    if (plan.t && plan.prio > prio) return;
    clearTimeout(plan.t);
    plan.prio = prio;
    plan.t = setTimeout(() => { plan.t = null; plan.prio = 0; try { fn(); } catch { /* ignore */ } }, delay);
  }, []);
  useEffect(() => () => clearTimeout(scrollPlanRef.current.t), []);
  const prevMsgCountRef = useRef(0);
  const seedHydratedRef = useRef(false);
  useEffect(() => {
    if (!seedHydratedRef.current) {
      seedHydratedRef.current = true;
      prevMsgCountRef.current = messages.length;
      return;
    }
    const prev = prevMsgCountRef.current;
    prevMsgCountRef.current = messages.length;
    if (prev <= 0) return;
    if (messages.length <= prev) return;
    planScroll(1, () => {
      const box = chatScrollRef.current;
      if (box) box.scrollTo({ top: box.scrollHeight, behavior: scrollBehavior() });
      else messagesEndRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'end' });
    });
  }, [messages]); // eslint-disable-line react-hooks/exhaustive-deps
  // 入力欄は書いた量に合わせて伸びる（空は 1 行 44・5 行を超えたら中を送る＝上限は CSS の max-height・相談と同じ）。
  const inputRef = useRef(null);
  // 文字の大きさが変わったときも測り直す（hooks/useComposerHeight.js・2026-10-08 ui-critic）。
  useComposerHeight(inputRef, input, !interview && !interviewLoading && !recoLoading && !recommendations);
  // 答え・直しの入力欄（問いのカード・確かめるカードの中）も同じ測り方（空は 1 行・5 行を超えたら中を送る）。
  const answerRef = useRef(null);
  useComposerHeight(answerRef, `${answerText}\u0000${correctionText}`, !!interview || correcting);

  // Parse the new richer response: leading prose + JSON recs + trailing prose.
  // 表示用: RECOMMENDATIONS ブロック（マーカー + JSON）を本文から取り除く。
  // END マーカー欠落（max_tokens 打ち切り等）でも途中までの JSON を残さない。
  // ※ chatHistory / advisor_sessions への永続化は生テキストのまま（AI 文脈維持）。
  const stripRecoBlock = (text) =>
    (typeof text === 'string' ? text : '')
      .replace(/RECOMMENDATIONS_START[\s\S]*?(?:RECOMMENDATIONS_END|$)/g, '')
      // 推薦ブロックを剥がした結果「## 📚 おすすめの本」が中身ゼロで残る
      // （直後が次の見出し or 末尾）場合は、その空見出しごと除去する
      // （カードが出せなかった回に空の見出しだけが浮く表示崩れを防ぐ）。
      .replace(/\n*#{1,4}\s*📚?\s*おすすめの本[^\n]*\s*(?=#{1,4}\s|$)/gu, '\n')
      .trim();

  // 本文（prose）から、モデルが「下書き→最終版」と推敲したときに残る
  //   ①RECOMMENDATIONS マーカー・ブロック
  //   ②マーカー無しで裸に出てくる推薦候補の生 JSON（{ "title": ... } の羅列）
  //   ③「最終版」「再提示」「差し替え」等の推敲メタ・見出し
  // を除去して、ユーザーに見せられる説明文だけを残す。カードは別途 recs で描く。
  const cleanProse = (text) => {
    let s = stripRecoBlock(text);
    // 生 JSON の残骸を行単位で除去（括弧/カンマだけの行・"key": ... の行・マーカー行）。
    s = s
      .split('\n')
      .filter((line) => {
        const t = line.trim();
        if (t === '') return true;
        if (/^[[\]{},]+$/.test(t)) return false;          // [ ] { } , だけの行
        if (/^"[^"]+"\s*:/.test(t)) return false;          // "title": "..." の行
        if (/^RECOMMENDATIONS_(START|END)\b/.test(t)) return false;
        return true;
      })
      .join('\n');
    // 推敲・訂正・謝罪のメタ発言と「おすすめの本（最終版）」等の見出しを行ごと除去。
    s = s
      .replace(/^.*(最終版|再提示|差し替え|文脈に合わないため|確証が持てなかった|確度の高い書籍で).*$/gm, '')
      .replace(/^#{1,4}\s*📚?\s*おすすめの本[^\n]*$/gmu, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return s;
  };

  // 推薦 JSON を寛容にパースする。LLM は例の「// 3〜5 冊」コメントを真似たり、
  // 末尾カンマを付けたり、前後にノイズを混ぜたりして strict JSON.parse を落とす。
  // ①素の parse → ②行コメント/末尾カンマ除去 → ③最初の[〜最後の]抽出、の順で試す。
  const tolerantRecArray = (raw) => {
    if (typeof raw !== 'string') return null;
    const clean = (s) => s
      .replace(/^\s*\/\/[^\n]*$/gm, '')   // 行頭コメント（例の "// 3〜5 冊" 等）
      .replace(/,(\s*[\]}])/g, '$1');     // 末尾カンマ
    const tries = [raw, clean(raw)];
    const s = raw.indexOf('[');
    const e = raw.lastIndexOf(']');
    if (s >= 0 && e > s) tries.push(clean(raw.slice(s, e + 1)));
    for (const t of tries) {
      try {
        const arr = JSON.parse(t);
        if (Array.isArray(arr)) return arr;
      } catch { /* 次の候補へ */ }
    }
    // 最終フォールバック: 配列としては壊れていても（max_tokens 打ち切りで閉じ ']'
    // が無い等）、完成している先頭のオブジェクト群だけを波括弧バランスで救い出す。
    // 5 冊中 4 冊まで生成済みなのに全滅する事故を防ぐ。
    const out = [];
    let depth = 0; let start = -1; let inStr = false; let esc = false;
    for (let i = 0; i < raw.length; i += 1) {
      const ch = raw[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') { inStr = true; continue; }
      if (ch === '{') { if (depth === 0) start = i; depth += 1; }
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0 && start >= 0) {
          try {
            const o = JSON.parse(clean(raw.slice(start, i + 1)));
            if (o && typeof o === 'object') out.push(o);
          } catch { /* この 1 冊は諦めて次へ */ }
          start = -1;
        }
      }
    }
    return out.length ? out : null;
  };

  const parseAdvisorResponse = (text) => {
    if (typeof text !== 'string') return { recs: null, prose: '' };
    const START = 'RECOMMENDATIONS_START';
    const END = 'RECOMMENDATIONS_END';
    if (text.indexOf(START) < 0) return { recs: null, prose: cleanProse(text) };

    // モデルは「下書き → やっぱり最終版」と RECOMMENDATIONS ブロックを複数回
    // 吐くことがある（本来は 1 回・プロンプトで禁止済みだが保険）。全ブロックを
    // 走査し、valid な非空配列が取れた「最後の」ブロックを最終版として採用する。
    let recs = null;
    let firstStart = -1;
    let lastEnd = -1;
    let from = 0;
    // 無限ループ保険（最大 8 ブロックまで）。
    for (let guard = 0; guard < 8; guard += 1) {
      const s = text.indexOf(START, from);
      if (s < 0) break;
      if (firstStart < 0) firstStart = s;
      const afterStart = text.slice(s + START.length);
      const endRel = afterStart.indexOf(END);
      let jsonRaw;
      let blockEndAbs;
      if (endRel >= 0) {
        jsonRaw = afterStart.slice(0, endRel);
        blockEndAbs = s + START.length + endRel + END.length;
      } else {
        // END 欠落（max_tokens 打ち切り 等）→ 次のブロック開始 or 次の見出しまでを
        // JSON 候補にする（どちらも無ければ以降すべて）。
        const nextStartRel = afterStart.indexOf(START);
        const nextHeadingRel = afterStart.search(/\n#{1,4}\s/);
        const cuts = [nextStartRel, nextHeadingRel].filter((x) => x >= 0);
        const cut = cuts.length ? Math.min(...cuts) : -1;
        jsonRaw = cut >= 0 ? afterStart.slice(0, cut) : afterStart;
        blockEndAbs = cut >= 0 ? s + START.length + cut : text.length;
      }
      const arr = tolerantRecArray(jsonRaw);
      // 書名の欄に 2 冊を混ぜたカードには _alts を付け、AI が付けた表紙・ISBN は捨てる（lib/advisorRecs.js・2026-10-04）
      const parsed = Array.isArray(arr) ? normalizeAdvisorRecs(arr) : null;
      if (parsed && parsed.length > 0) recs = parsed; // 最後の valid を保持
      lastEnd = blockEndAbs;
      from = blockEndAbs > s ? blockEndAbs : s + START.length; // 必ず前進
    }

    // どのブロックも valid でなければ、マーカー・生 JSON・推敲メタを消して本文だけ返す。
    if (!recs) return { recs: null, prose: cleanProse(text) };
    // prose は「最初のブロックより前」＋「最後のブロックより後」を、それぞれ
    // cleanProse で洗って結合（間の下書き群はまるごと捨てる）。
    const before = cleanProse(text.slice(0, firstStart));
    const after = cleanProse(text.slice(lastEnd));
    return { recs, prose: { before, after } };
  };

  // 問いを 1 つ AI に考えてもらう（これまでの答えを渡して、前の言葉を引いて深める・2026-10-08）。
  //   返り値: { done, question, options, summary }（lib/advisorInterview.js の parseInterviewStep）/
  //   { stop }（トークンの上限・プランの案内）/ null（生成・解釈の失敗 → 呼び出し側で推薦へ）。
  //   round＝次の問いの番号。上限（MAX_INTERVIEW_QUESTIONS）を超えたら AI は必ず done とまとめだけを返す。
  const runInterviewRound = async (c, priorAnswers, round, signal = null) => {
    // c / x.a は呼び出し元で既に sanitizeForPrompt+clamp 済みだが、AI に渡す直前でも二重にかける
    // （呼び出し元の前提が将来崩れても壊れない防御的境界）。問いは AI の文だが、同じく通す。
    const safeConcern = clamp(sanitizeForPrompt(c || ''), LIMITS.aiQuestion);
    const priorQA = buildPriorQA((priorAnswers || []).map((x) => ({
      ...x,
      q: sanitizeForPrompt(String(x?.q || '')),
      a: sanitizeForPrompt(String(x?.a || '')),
    })));
    let text = '';
    try {
      const PROMPTS = await loadPrompts();
      text = await callClaude(
        PROMPTS.advisorInterview.system,
        PROMPTS.advisorInterview.user({ concern: safeConcern, priorQA, round, maxRounds: MAX_INTERVIEW_QUESTIONS }),
        // 問い 1 つ＋選択肢＋まとめの短い JSON。事実想起や横断推論を伴わないので安いモデルで足りる。
        // ※ 最終的な「本の推薦」は捏造リスク＆横断推論があるため別関数で SMART 維持。
        // purpose: サーバーが用途ごとに安いモデルへ送る（docs/ai-routing.md・失敗したら Claude）。
        { max_tokens: 700, cacheSystem: true, model: MODEL_FAST, purpose: 'advisor_interview', signal },
      );
    } catch {
      return signal?.aborted ? { aborted: true } : null;
    }
    // 「やめる」を押した（答えが届いていても使わない＝画面はもう送る前に戻っている）。
    if (signal?.aborted) return { aborted: true };
    // トークンの上限・プランの案内なら、推薦にも進まず案内だけ出す（もう一度 AI を呼んでも同じ結果なので呼ばない）。
    if (isAiNoticeString(text)) return { stop: text };
    const step = parseInterviewStep(text);
    // 検索の言葉が出たら覚え、悩みを確かめる一歩（done）なら候補を先に集め始める（本を選ぶときの待ちを減らす）。
    if (step?.keywords?.length) {
      keywordsRef.current = step.keywords;
      if (step.done) candidatesFor(step.keywords);
    }
    return step;
  };

  // トークンの上限・プランの案内: 失敗ではないので、再試行ボタンのない案内として出す（相談と同じ）。
  const showLimitNotice = (message) => {
    setRecoNotice(true);
    setRecoError(message);
  };

  // AI の問いを画面に置く。止める（done）ときは「受け取ったまとめ」を確かめる一歩へ。
  //   返り値: 'question' | 'summary' | 'reco'（まとめが無く確かめられない＝そのまま推薦へ）。
  const landStep = (step, remember) => {
    if (step.done) {
      if (!step.summary) return 'reco';
      const ss = { summary: step.summary, from: null };
      setSummaryStep(ss);
      setInterview(null);
      remember({ summaryStep: ss, interview: null });
      return 'summary';
    }
    setInterview(step);
    remember({ interview: step });
    return 'question';
  };

  // 集めた答え（と確かめた悩み）を束ねて推薦生成へ。conf＝{ summary, correction } | null。
  const proceedToRecommend = (answers, conf = null) => {
    const msg = buildRecoMessage({ concern, answers, summary: conf?.summary || '', correction: conf?.correction || '' });
    // 「やめる」で戻る画面（問い・確かめのカード・問いを用意できなかったカード）を控える。
    waitBackRef.current = { kind: 'reco', interview, summaryStep, interviewError, correcting, correctionText, confirmed };
    setConfirmed(conf);
    setRecoTaste(tastePrefRef.current);
    setInterview(null);
    setSummaryStep(null);
    setCorrecting(false);
    setCorrectionText('');
    generateRecommendations(msg, concern);
  };

  // 🔎 推薦の実在検証＋表紙先読み（並列・非ブロッキング）。
  //   - 目的1（ハルシネーション対策）: 楽天総合検索/NDL/Google で書名（と著者）が
  //     はっきり一致する本が見つかったかを 1 冊ずつ確かめ、_verify に残す:
  //       'ok'      実在を確かめた（exists===true）
  //       'unknown' 確かめられなかった（exists===null＝通信失敗・時間切れ・検索元が使えない）
  //       'suspect' 実在しない疑い（exists===false＝検索元は答えたが一致する本が無い）
  //     出すのは 'ok' の本だけ（2026-11-17・確かめられない本も出さない）。予備（6〜7冊目）で埋める。
  //     本の候補（lib/advisorCandidates.js）から選んだ本は、はじめから 'ok'（ここではもう一度確かめない）。
  //   - 本文（前置き・読む順番・補足）の書名は、ここで 'ok' になったカードの本と本棚の本だけを
  //     許可する（lib/advisorProse.js の filterProseTitles・描画のときに毎回かける・2026-09-30）。
  //     検証が終わるまで（checked=false）は読む順番を出さない（架空の書名を一瞬でも見せない）。
  //   - 目的2（体感速度＝質）: 実在本の表紙をここで先読みしてカードに載せる。
  //     追加時に別途解決していた表紙が、カード表示中に埋まる。
  //   実装ノート（レビューボード監査で是正済みの2点）:
  //   - 世代ガード: 検証中に「別の条件で探す」→再生成されると、古い検証結果が
  //     後から resolve して新しい推薦カードを上書きするレースがあった。呼び出し時の
  //     世代トークンを持ち、apply 時に最新世代でなければ静かに破棄する。
  //   - 逐次実行: 旧実装は Promise.all で最大7並列 → /api/cover 経由で楽天
  //     （約1req/秒制限）へ同時多発し大半が 429、検証品質がむしろ落ちていた。
  //     1冊ずつ逐次＋250ms スタガに変更（非ブロッキングなので体感への影響なし。
  //     coverAutoRetry の 1req/秒ペーシングと同じ流儀）。
  //   返り値: 表示に使うカード（_verify つき）。古い世代・離脱済みなら null。
  const verifyAndEnrich = async (pool, gen) => {
    if (!Array.isArray(pool) || pool.length === 0) return null;
    const stale = () => unmountedRef.current || verifyGenRef.current !== gen;
    const results = [];
    // 2 冊を混ぜて 1 冊にできなかったカードの確かめた結果（false＝どの書名も無い・null＝確かめられなかった）
    const droppedMixed = [];
    const verifyOne = ({ title, author }) => Promise.race([
      verifyBookExists({ title, author }),
      new Promise((res) => { setTimeout(() => res({ exists: null }), 6000); }),
    ]);
    // 古い会話のカードも同じ形に（書名の欄の 2 冊・AI が付けた表紙と ISBN・lib/advisorRecs.js）
    const norm = normalizeAdvisorRecs(pool);
    // 確かめた本ができるたびにカードを出す（全部を待たない・2026-11-17）。一度出したカードの順は変えず、
    //   あとから確かめた本は下（骨組みの場所）に足す＝読んでいるカードが押し下がらない（ui-critic）。
    //   はじめから 'ok' の本（候補から選んだ本）は最初から並べる＝カードが一度減って見えない。
    const shownOrder = norm.filter((r) => !r._alts && r._verify === 'ok').slice(0, 5);
    const sameRec = (a, b) => a === b || (a && b && a.title === b.title && (a.author || '') === (b.author || ''));
    const publish = () => {
      for (const r of results) {
        if (r && !r._alts && r._verify === 'ok' && shownOrder.length < 5 && !shownOrder.some((x) => sameRec(x, r))) shownOrder.push(r);
      }
      // 確かめた結果（表紙・ISBN つき）があればそれに差し替える（順はそのまま）
      const shown = shownOrder.map((x) => results.find((r) => r && sameRec(r, x)) || x);
      setRecommendations((prev) => (prev && prev.checked === false ? { ...prev, items: shown } : prev));
    };
    for (const raw of norm) {
      if (stale()) return null; // 再生成/離脱済み — 外部APIをこれ以上叩かない
      // 本の候補（書店の書誌）から選んだ本・前に確かめた本は、もう一度確かめない（表紙と ISBN もそのまま・2026-11-17）。
      if (raw._verify === 'ok' && !raw._alts) {
        results.push(raw);
        publish();
        continue;
      }
      let rec = raw;
      let v = { exists: null };
      if (rec._alts) {
        // 書名の欄に 2 冊が入っていた（「A または B」など）→ 1 冊ずつ確かめて、見つかった 1 冊のカードにする。
        // 見つからない・確かめられないときは、どの組にも入れない（2 冊を 1 枚のカードで見せない・2026-10-04）。
        // eslint-disable-next-line no-await-in-loop
        const r = await resolveMixedRec(rec, verifyOne, { pause: 250 });
        if (r.rec._mixed) { droppedMixed.push(r.v.exists); results.push(null); continue; }
        rec = r.rec;
        v = r.v;
      } else {
        try {
          // eslint-disable-next-line no-await-in-loop
          v = await verifyOne({ title: rec.title, author: rec.author });
        } catch { v = { exists: null }; }
        // 確かめられなかった（検索元が混んでいた・通信の途切れ）ときは、少し待って 1 回だけ確かめ直す（2026-11-15）。
        if (v.exists == null && !stale()) {
          // eslint-disable-next-line no-await-in-loop
          await new Promise((r) => { setTimeout(r, 1500); });
          try {
            // eslint-disable-next-line no-await-in-loop
            v = await verifyOne({ title: rec.title, author: rec.author });
          } catch { v = { exists: null }; }
        }
      }
      // 表紙: rec.cover → サーバー cover → candidates を <img> 実在検証で採用。
      let cover = (rec.cover || '').trim();
      // eslint-disable-next-line no-await-in-loop
      if (cover && !(await checkImageExists(cover))) cover = '';
      // eslint-disable-next-line no-await-in-loop
      if (!cover && v.cover && await checkImageExists(v.cover)) cover = v.cover;
      if (!cover && Array.isArray(v.candidates)) {
        for (const u of v.candidates) {
          // eslint-disable-next-line no-await-in-loop
          if (await checkImageExists(u)) { cover = u; break; }
        }
      }
      const verify = v.exists === true ? 'ok' : v.exists === false ? 'suspect' : 'unknown';
      // 古い保存形式の _suspect は持ち越さない（_verify だけを見る）。
      const { _suspect: _oldSuspect, ...base } = rec;
      results.push({ ...base, cover, isbn: v.isbn || rec.isbn || '', _verify: verify });
      if (verify === 'ok') publish();
      // eslint-disable-next-line no-await-in-loop
      await new Promise((r) => { setTimeout(r, 250); });
    }
    if (stale()) return null;
    // 出すのは実在を確かめた本だけ（AI の順のまま）。書誌で見つからなかった本（2026-11-15）も、確かめられなかった本
    //   （2026-11-17 オーナー「また世の中にない本が出てきた」＝前は「確認できませんでした」をつけて出していた）も出さない。
    // 並びは、確かめている間に出した順のまま（そのあとに残りの確かめた本）。
    publish();
    const items = [...shownOrder.map((x) => results.find((r) => r && sameRec(r, x)) || x), ...results.filter((r) => r && r._verify === 'ok' && !shownOrder.some((x) => sameRec(x, r)))].slice(0, 5);
    // カードが 0 枚のときの言い方: どの書名も「無い」と分かった（'none'）か、確かめられなかった（'unknown'）か
    const dropped = [
      ...droppedMixed,
      ...results.filter((r) => r && r._verify !== 'ok').map((r) => (r._verify === 'suspect' ? false : null)),
    ];
    const emptyReason = emptyReasonOf(items, dropped);
    setRecommendations((prev) => (prev ? { ...prev, items, checked: true, emptyReason } : prev));
    return items;
  };

  // 検証が終わったカード（_verify つき）を、この会話の履歴にも残す（履歴の中身・再開でも本文の書名を絞れるように）。
  const persistVerified = (sessionId, items) => {
    if (!items || !sessionId || !sessionApi?.available) return;
    Promise.resolve(sessionApi.updateSession(sessionId, { recommended_books: items })).catch(() => { /* 永続化失敗は UX を壊さない */ });
  };

  // 検証を（やり直して）走らせ、終わったら履歴にも残す。画面に戻ったとき・会話の再開で使う。
  const startVerify = (pool, sessionId) => {
    verifyGenRef.current += 1;
    verifyAndEnrich(pool, verifyGenRef.current).then((items) => persistVerified(sessionId, items)).catch(() => {});
  };
  // 検証の途中で画面を離れて戻ってきたら、検証をやり直す（離れると検証は止まるので、読む順番が出ないままにしない）。
  useEffect(() => {
    const r = recommendations;
    if (r && r.checked === false && Array.isArray(r.pool) && r.pool.length > 0) startVerify(r.pool, sessionIdRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // AI に聞いている途中で離れて戻ってきた（2026-10-04）: 終わるまで同じ待ちの形（質問を考えています…／
  //   本を選んでいます…）を出し、終わったら覚えている状態（離れていた間に書かれた結果）をそのまま出す。
  //   ヒアリングから推薦へ続いたときは、続けて推薦を待つ。
  useEffect(() => {
    const waitJob = () => {
      const p = advisorPendingJob;
      if (!p || p.done || p.uid !== (advisorUser?.id || null)) return;
      // 止め具と戻す画面を引き継ぐ（「やめる」を出す・相談の backgroundAsk の controller と同じ・2026-11-26）。
      if (p.waitBack) waitBackRef.current = p.waitBack;
      if (p.controller) {
        if (p.kind === 'reco') activeControllerRef.current = p.controller;
        else interviewCtlRef.current = p.controller;
      }
      if (p.kind === 'reco') setRecoLoading(true);
      else setInterviewLoading(true);
      p.promise.then(() => {
        if (unmountedRef.current) return;
        if (p.waitBack && waitBackRef.current === p.waitBack) waitBackRef.current = null;
        const st = advisorMemory.uid === p.uid ? (advisorMemory.state || {}) : {};
        if (st.interview !== undefined) setInterview(st.interview && !Array.isArray(st.interview) ? st.interview : null);
        if (Array.isArray(st.interviewTrail)) setInterviewTrail(st.interviewTrail);
        if (st.interviewAnswers) setInterviewAnswers(st.interviewAnswers);
        if (st.summaryStep !== undefined) setSummaryStep(st.summaryStep);
        if (st.confirmed !== undefined) setConfirmed(st.confirmed);
        if (st.interviewError !== undefined) setInterviewError(st.interviewError);
        if (st.recommendations !== undefined) setRecommendations(st.recommendations);
        if (st.chatHistory) setChatHistory(st.chatHistory);
        if (st.lastUserQuery !== undefined) setLastUserQuery(st.lastUserQuery);
        if (st.messages) setMessages(st.messages);
        setRecoError(st.recoError || null);
        setRecoNotice(!!st.recoNotice);
        if (st.currentSessionId) setCurrentSessionId(st.currentSessionId);
        setInterviewLoading(false);
        setRecoLoading(false);
        const r = st.recommendations;
        if (p.kind === 'reco' && r && r.checked === false && Array.isArray(r.pool) && r.pool.length > 0) startVerify(r.pool, st.currentSessionId || sessionIdRef.current);
        waitJob(); // ヒアリングのあと推薦へ続いていれば、それも待つ
      });
    };
    waitJob();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // AI に聞く処理（ヒアリング・推薦）の始まりに呼ぶ。画面を離れたあとに終わった結果は remember で覚えている状態へ書き、
  // settle で戻ってきた画面へ知らせる（上の advisorPendingJob・2026-10-04）。
  const beginJob = (kind) => {
    let finish = () => {};
    // controller / waitBack: 離れて戻った画面の「やめる」用（呼び出し元が入れる）。userStopped: 戻った画面で「やめる」を押した。
    const job = { kind, uid: advisorUser?.id || null, done: false, controller: null, waitBack: null, userStopped: false, promise: new Promise((r) => { finish = r; }) };
    advisorPendingJob = job;
    const remember = (patch) => {
      if (!unmountedRef.current || advisorMemory.uid !== job.uid) return;
      advisorMemory.state = { ...(advisorMemory.state || {}), ...patch };
    };
    const settle = () => {
      job.done = true;
      if (advisorPendingJob === job) advisorPendingJob = null;
      finish();
    };
    return { remember, settle, job };
  };

  // 推薦生成 — ヒアリング完了後（または fallback の直接相談）に bookAdvisor を
  // 1 回ストリーム。userMsg は AI へ渡す本文、sourceQuery は本棚追加時の
  // source_query（投資目的プレフィル）に使う「ユーザーの元の課題」。
  const generateRecommendations = async (userMsg, sourceQuery) => {
    if (!userMsg || recoLoading) return;
    // 失敗したときの「もう一度試す」で同じ条件をそのまま送り直せるように控える。
    lastRecoArgsRef.current = { userMsg, sourceQuery };
    const historyBefore = chatHistory;
    // 離れても止めない（上の advisorPendingJob）。最初の await より前に控える（ヒアリングから続けて呼ばれたとき、
    // 戻ってきた画面が「ヒアリングが終わった」だけを見て待つのをやめないように）。
    const { remember, settle: settlePending, job: recoJob } = beginJob('reco');
    setRecoError(null);
    setRecoStream('');
    setRecoLoading(true);
    // 止め具は最初に作る（読書傾向・本の候補を待っている間も「やめる」で止められるように）。
    const controller = new AbortController();
    activeControllerRef.current = controller;
    // 送る前の画面の控え（聞き取りから続いたとき以外＝最初の相談だけで探したときは、最初の入力に戻す）。
    if (!waitBackRef.current || waitBackRef.current.kind !== 'reco') waitBackRef.current = { kind: 'reco', toConcern: true };
    recoJob.controller = controller;
    recoJob.waitBack = waitBackRef.current;
    // 戻ってきた画面で「やめる」を押したときは、その画面の印ではなく控え（recoJob.userStopped）で分かる。
    const stoppedByUser = () => userStoppedRef.current === controller || recoJob.userStopped;
    // 「やめる」のあと: 画面は stopWaiting がもう戻している。答えの無い相談を履歴に残さず、控えの待ちを終えるだけ。
    const endStopped = () => {
      // やめたあとに次の相談を始めていたら、その会話の記録には触らない。
      if (activeControllerRef.current === controller) setChatHistory(historyBefore);
      remember({ chatHistory: historyBefore });
      settlePending();
    };
    // userMsg は複数の呼び出し元（proceedToRecommend /
    // startInterview の fallback）から来るテンプレート済み文字列。個々の
    // ユーザー入力片は呼び出し元で既に sanitize 済みだが、AI に渡す直前の
    // 単一の境界としてもう一段 sanitize+clamp する（改行は保持されるので
    // テンプレートの見出し構造は壊れない）。
    const safeMsg = clamp(sanitizeForPrompt(userMsg), LIMITS.memoText);
    const newHistory = [...chatHistory, { role: 'user', content: safeMsg }];
    setChatHistory(newHistory);

    // 🔑 差別化: ユーザーの既読/高評価本と高評価メモの要点を推薦の足場にする
    //   （既読の重複推薦を避け、「あなたが○○を高評価したので」とパーソナル化し、
    //    実在の既読本を土台にして捏造を減らす）。best-effort — 失敗しても推薦は続行。
    // gatherAdvisorContext は ai.js 側で TTL キャッシュ済み。ヒアリング開始時の
    // prewarmAdvisorContext で先読みされていれば、ここは即座に解決する（往復ゼロ）。
    // 📚 本の候補（2026-11-17）: 聞き取りの AI が出した検索の言葉で書店の検索を引き、実在する本を集めておく
    //   （確かめた悩みの画面で先に集め始めている＝ここでは待つだけのことが多い）。間に合わない・失敗しても推薦は続ける。
    const candsPromise = candidatesFor(keywordsRef.current);
    let readerContext = '';
    try { readerContext = await gatherAdvisorContext(advisorUser?.id); } catch { /* graceful */ }
    let cands = [];
    // 待つのは 6 秒まで（先に集め始めていれば、ほとんど待たない・間に合わなければ候補なしで選ぶ）。
    try { cands = await Promise.race([candsPromise, new Promise((r) => { setTimeout(() => r([]), 6000); })]); } catch { cands = []; }
    if (stoppedByUser()) { endStopped(); return; }
    cands = rankByTaste(cands, tastePrefRef.current, nowYear());
    const candText = candidatesBlock(cands);
    const lvText = levelBlock(currentLevel());
    const tasteText = tasteBlock(tastePrefRef.current, nowYear());

    // 🕐 無通信ウォッチドッグ: SSE がストール（モバイル回線切替等）しても
    // 「選んでいます…」で無期限に固まらないよう、チャンク間 45 秒無通信で中断する。
    // streamClaude は abort 時に部分テキストで正常 resolve するため、途中まで
    // 生成済みの推薦は下の salvage パースで拾える（「やめる」で止めたときは拾わない）。
    let watchdog = null;
    const armWatchdog = () => {
      if (watchdog) clearTimeout(watchdog);
      watchdog = setTimeout(() => { try { controller.abort(); } catch { /* noop */ } }, 45000);
    };

    let finalText = '';
    try {
      armWatchdog();
      // readerContext（ユーザーの読書傾向）を system に焼き込むと、ユーザーごとに
      // system が変わりプロンプトキャッシュが一切効かない。そこで readerContext は
      // 「先頭の（永続化しない）参考ターン」として messages に注入し、system は完全に
      // 静的（bookAdvisor.system）に保つ。これで大きな選書 system が常時キャッシュされ、
      // 入力コスト（−70〜90%）と TTFT が大きく下がる。読書傾向データの扱い方（既読の
      // 非再推薦・高評価を足場にしたパーソナル化）は system 側に恒常ルールとして内包済み。
      // 永続化するのは newHistory のみ（readerContext は毎回その場で注入し直す）。
      // 💴 読書傾向の塊に 5 分の印（2026-10-22）: 「追加」「もう一度」の続きの回で 0.1 倍で読む（Sonnet の最小 1,024 は指示文で超える）。
      // 本の候補は、この回の相談のすぐ後ろに足す（会話の記録には残さない＝次の回は、その回の候補を集め直す）。
      // 読書の慣れ（1 行）も、この回の相談のすぐ後ろに（会話の記録には残さない）。
      const extra = [lvText, tasteText, candText].filter(Boolean).join('\n\n');
      const lastTurn = extra ? [...newHistory.slice(0, -1), { role: 'user', content: `${safeMsg}\n\n${extra}` }] : newHistory;
      const sendMessages = readerContext
        ? [{ role: 'user', content: [{ type: 'text', text: readerContext, cache_control: { type: 'ephemeral' } }] }, ...lastTurn]
        : lastTurn;
      const PROMPTS = await loadPrompts();
      finalText = await streamClaude({
        system: PROMPTS.bookAdvisor.system,
        cacheSystem: true,
        messages: sendMessages,
        // 前置き + 3〜4 冊の JSON + 読む順番 + まとめ（ふだん 1,500 トークン前後）。JSON が途中で
        // 切れて推薦カードが全滅しないよう余裕は残しつつ、原価の予約（最大の出力で見積もる）を
        // 小さくするため 4096 → 3000（2026-09-27）。
        max_tokens: 3000,
        // 推薦は実在の本を挙げるので Sonnet 5 に残す（models.js の MODEL_ADVISOR・2026-09-27）
        model: MODEL_ADVISOR,
        // 推薦は Claude だけ（サーバーの api/_aiRouting.js が Claude Sonnet 5.5 へ・ほかの会社には送らない）
        purpose: 'book_advisor',
        signal: controller.signal,
        // チャンク受信のたびに (1) 無通信ウォッチドッグを再武装し、(2) 生成中の
        // 前置き文（「👋 はじめに」の共感コメント）をライブ表示する。死んだスケルトン
        // ではなく動く文字を見せて体感速度を上げる。RECOMMENDATIONS ブロック以降は
        // 生 JSON なので表示しない。見出し行（## …）はプレビューでは落とす。
        onChunk: (full) => {
          armWatchdog();
          const head = String(full)
            .split('RECOMMENDATIONS_START')[0]
            .replace(/^#{1,6}\s.*$/gm, '')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
          if (head) setRecoStream(head);
        },
      });
    } catch (e) {
      if (stoppedByUser()) { endStopped(); return; }
      const expected = !!(e?.monthlyLimit || e?.paywall || e?.consentDeclined);
      const errText = expected ? e.message : toMessage(e, '本を探せませんでした。つながりを確かめて、もう一度お試しください。');
      setRecoNotice(expected);
      setRecoError(errText);
      setChatHistory(historyBefore); // 答えの無い相談を履歴に残さない（送り直しで二重にならないように）
      setRecoStream('');
      setRecoLoading(false);
      remember({ recoNotice: expected, recoError: errText, chatHistory: historyBefore });
      settlePending();
      return;
    } finally {
      if (watchdog) clearTimeout(watchdog);
    }

    if (stoppedByUser()) { endStopped(); return; }
    if (controller.signal.aborted && !finalText.trim()) {
      // ストール中断かつ 1 文字も生成されていない → エラーとして再試行を促す。
      setRecoNotice(false);
      setRecoError('通信が途切れました。つながりを確かめて、もう一度お試しください。');
      setChatHistory(historyBefore);
      setRecoLoading(false);
      remember({ recoNotice: false, recoError: '通信が途切れました。つながりを確かめて、もう一度お試しください。', chatHistory: historyBefore });
      settlePending();
      return;
    }

    waitBackRef.current = null;
    // 計測は「応答を最後まで受け取れた」時のみ（ストール中断の部分応答は除外し、
    // 運営ダッシュボードの AI 利用集計を歪めない）。
    if (!controller.signal.aborted) track('ai_used', { feature: 'advisor' });

    const { recs, prose } = parseAdvisorResponse(finalText);
    let nextRecs = null;
    let verifyDone = null;
    if (recs) {
      // 提案された本は「全部」表示する。以前は findIsbnCandidates で実在確認できた
      // 本だけに絞っていたが、Google Books 429 / NDL 照合の厳格さで「実在する本でも
      // 確認できない」ことが多く、5 冊提案でも 1 冊しか出ない事故になっていた。
      // 「実在しない本を出さない」担保は bookAdvisor プロンプト側の厳格ルールに任せ、
      // ISBN は本棚追加時に解決する（Amazon リンクは title+author 検索で十分機能する）。
      // AI は最大 7 冊まで挙げてよい（実在検証で絞る余地＝予備を作るため）。
      // まず上位 5 冊を楽観的に即表示し（体感速度を落とさない）、裏で全 7 冊の
      // 実在検証＋表紙先読みを回す。ゴースト（実在しない本）は検証後に予備と
      // 差し替えられる。
      // 本の候補（書店の書誌）から選んだ本は、書誌の書名・著者・ISBN・表紙にして、確かめた本にする（2026-11-17）。
      const verifyPool = normalizeAdvisorRecs(recs.slice(0, 7)).map((r) => (r._alts ? r : applyCandidate(r, matchCandidate(r, cands))));
      // 出すのは確かめた本だけ（候補から選んだ本はすぐ・ほかは確かめたものから順に。書名の欄に 2 冊を混ぜたカードも確かめて 1 冊にしてから）。
      const finalList = verifyPool.filter((r) => !r._alts && r._verify === 'ok').slice(0, 5);
      const nextReco = {
        items: finalList,
        before: prose?.before || '',
        after: prose?.after || '',
        // 検証に使う候補（予備を含む）と、検証が終わったか（終わるまで読む順番を出さない）。
        pool: verifyPool,
        checked: false,
      };
      setRecommendations(nextReco);
      setLastUserQuery(concernOf(sourceQuery || safeMsg));
      remember({ recommendations: nextReco, lastUserQuery: concernOf(sourceQuery || safeMsg) });
      nextRecs = finalList;
      // 🔎 実在検証＋表紙先読み（並列・非ブロッキング）。表示は上で済ませているので
      //    体感は落ちない。検証結果で「実在しない本」を除外/警告し、実在本には
      //    表紙を後追いで載せる（カードの質と信頼が上がる）。
      verifyGenRef.current += 1;
      verifyDone = verifyAndEnrich(verifyPool, verifyGenRef.current);
    } else {
      // 推薦 JSON が取れなかった → 本文（マーカー/壊れた JSON は除去済み）を提示。
      // 空になった（=JSON だけで打ち切られた等）場合は案内文を出し、袋小路を防ぐ。
      const visible = typeof prose === 'string' && prose
        ? prose
        : '本の提案が途中で止まりました。もう一度送ってください。';
      setMessages([{ role: 'assistant', text: visible }]);
      remember({ messages: [{ role: 'assistant', text: visible }] });
    }
    const nextHistory = [...newHistory, { role: 'assistant', content: finalText }];
    setChatHistory(nextHistory);
    remember({ chatHistory: nextHistory, recoError: null, recoNotice: false });
    // 推薦カードは既に確定。セッション永続化（ネットワーク往復）を待たずにローディングを
    // 解除して結果を即表示する（永続化は下でバックグラウンド実行。以前はここで待って
    // いたため「本は選び終わっているのにスケルトンのまま」の無駄待ちが数百 ms あった）。
    setRecoStream('');
    setRecoLoading(false);

    // 画面を離れたあとに終わったときも会話の記録を作り、その id を覚えている状態に書く
    // （戻ってきた画面が同じ記録を使う＝履歴に重複を作らない・2026-10-04）。
    if (sessionApi?.available) {
      let sid = currentSessionId;
      try {
        if (!currentSessionId) {
          const created = await sessionApi.createSession({
            messages: nextHistory,
            recommendedBooks: nextRecs || [],
          });
          if (created?.id) {
            sid = created.id;
            setCurrentSessionId(created.id);
            remember({ currentSessionId: created.id });
          }
        } else {
          const patch = { messages: nextHistory };
          if (nextRecs) patch.recommended_books = nextRecs;
          await sessionApi.updateSession(currentSessionId, patch);
        }
      } catch {
        // 永続化失敗は UX を壊さない
      }
      // 実在の検証が終わったら、確かめた結果つきのカードで履歴を上書きする。
      if (verifyDone) verifyDone.then((items) => persistVerified(sid, items)).catch(() => {});
    }
    // 戻ってきた画面へ結果を渡す（会話の記録の id まで書いてから＝戻った画面が別の記録を作らない）。
    settlePending();
  };

  // ⏹ 「やめる」（問いを考えている間・本を選んでいる間）: 聞いている AI を止め、送る前の画面に戻す（2026-11-23）。
  //   最初の相談を送ったところで止めたら、最初の入力に相談の言葉を戻す。答えを送ったところなら、その問いと書いた答えに戻す。
  //   本を選んでいる途中なら、確かめのカード（か、その前の問い）に戻す。止めた回の答えは使わない。
  const stopWaiting = () => {
    const back = waitBackRef.current;
    if (!back) return;
    waitBackRef.current = null;
    try { advisorHaptic.light(); } catch { /* non-critical */ }
    if (back.kind === 'reco') {
      const ctl = activeControllerRef.current;
      userStoppedRef.current = ctl;
      // 離れて戻った画面から止めたときも、作っている側（前の画面の処理）が「やめた」と分かるように。
      if (advisorPendingJob && ctl && advisorPendingJob.controller === ctl) advisorPendingJob.userStopped = true;
      try { ctl?.abort(); } catch { /* noop */ }
      setRecoLoading(false);
      setRecoStream('');
      if (back.toConcern || !(back.interview || back.summaryStep || back.interviewError)) {
        clearInterview();
        setInput(concern || '');
        return;
      }
      setInterview(back.interview || null);
      setSummaryStep(back.summaryStep || null);
      setInterviewError(back.interviewError || null);
      setCorrecting(!!back.correcting);
      setCorrectionText(back.correctionText || '');
      setConfirmed(back.confirmed || null);
      return;
    }
    try { interviewCtlRef.current?.abort(); } catch { /* noop */ }
    setInterviewLoading(false);
    askingRef.current = false;
    if (back.toConcern) {
      clearInterview();
      setInput(back.concern || concern || '');
      return;
    }
    if (back.interviewError) { setInterviewError(back.interviewError); return; }
    setInterview(back.interview || null);
    setInterviewAnswers(back.interviewAnswers || []);
    setInterviewTrail(back.interviewTrail || []);
    setAnswerText(back.answerText || '');
    setAnswerOff(!!back.answerOff);
  };
  // 待ちの間 8 秒たっても何も来ない（本を選んでいる間は前置きの文が届くまで）とき、ひとこと添える。
  const waitingSilently = interviewLoading || (recoLoading && !recoStream);
  useEffect(() => {
    if (!waitingSilently) { setSlowWait(false); return undefined; }
    const t = setTimeout(() => setSlowWait(true), 8000);
    return () => clearTimeout(t);
  }, [waitingSilently]);

  // 聞き取りの途中の状態をすべて空にする（最初の相談・別の条件で探す・新しい会話）。
  const clearInterview = () => {
    setInterview(null);
    setInterviewTrail([]);
    setInterviewAnswers([]);
    setAnswerText('');
    setAnswerOff(false);
    setSummaryStep(null);
    setCorrecting(false);
    setCorrectionText('');
    setConfirmed(null);
    setInterviewError(null);
    keywordsRef.current = []; // 前の相談の検索の言葉で、次の相談の候補を集めない
    setTastePref('auto'); // 本の選び方はその回だけ（次の相談はおまかせから）
    setRecoTaste('auto');
    setTasteOpen(false);
  };

  // 初回の相談を受けて、最初の問いを 1 つ考えてもらう。
  // 失敗（生成エラー / JSON 解釈不能）時は聞き取りを飛ばして直接推薦へ。
  const startInterview = async (rawConcern) => {
    if (interviewLoading || recoLoading || askingRef.current) return;
    const c = clamp(sanitizeForPrompt(rawConcern || ''), LIMITS.aiQuestion);
    if (!c) return;
    // 残りのトークンが本を探す 1 回に足りないときは、聞き取りを始めない（問いに答えたあとで推薦が止まる、を無くす・2026-11-26 点検）。
    if (!canStartAdvisor(tokenTotal)) {
      const msg = plan === 'trial'
        ? '無料期間のトークンは、本を探すには足りなくなりました。'
        : `今月のトークンは、本を探すには足りなくなりました。${nextResetLabelJa()}に戻ります。`;
      showLimitNotice(msg);
      return;
    }
    askingRef.current = true;
    try {
      // 🤝 はじめて AI に送るときの同意（lib/aiConsent.js）。やめたら送らない（入力は残す）。
      if (!(await ensureAiConsent('advisor_interview'))) return;
      // 聞き取りの開始と同時に読書傾向コンテキストを裏で先読み（推薦時の待ちを隠す）。
      prewarmAdvisorContext(advisorUser?.id);
      setRecoError(null);
      setRecoNotice(false);
      setConcern(c);
      setInput('');
      clearInterview();
      waitBackRef.current = { kind: 'interview', toConcern: true, concern: c };
      const ctl = new AbortController();
      interviewCtlRef.current = ctl;
      setInterviewLoading(true);
      // 離れても止めない（問いも覚えておく・2026-10-04）。
      const { remember, settle, job } = beginJob('interview');
      job.controller = ctl;
      job.waitBack = waitBackRef.current;
      const step = await runInterviewRound(c, [], 1, ctl.signal);
      if (step?.aborted) { settle(); return; } // 「やめる」: 画面は stopWaiting が最初の入力に戻している
      waitBackRef.current = null;
      setInterviewLoading(false);
      if (step?.stop) { showLimitNotice(step.stop); remember({ recoNotice: true, recoError: step.stop }); settle(); return; }
      if (!step) {
        // 問いを用意できなかった → 黙って推薦へ進まず、もう一度／このくらいで探して を選んでもらう（2026-10-08 ui-critic）
        const err = { answers: [], round: 1 };
        setInterviewError(err);
        remember({ interviewError: err });
      } else if (landStep(step, remember) === 'reco') {
        // まとめ無しで止めた → 相談内容だけで直接推薦（graceful）
        // 注: concern state はまだ反映前なので c を直接渡す。
        generateRecommendations(buildRecoMessage({ concern: c, answers: [] }), c); // 推薦の控えを先に作ってから、聞き取りの控えを終える
      }
      settle();
    } finally {
      askingRef.current = false;
    }
  };

  // 答える（自分の言葉／書き出しを入れて送る／「まだ言葉にできない」）。
  //   unsure: 「まだ言葉にできない」＝ AI が角度を変えた答えやすい問いにする。
  //   finish: 「このくらいで探して」を押したときに書きかけの答えがあった＝それも入れてまとめだけを返してもらう。
  const answerQuestion = (raw, { unsure = false, finish = false } = {}) => {
    if (!interview || interviewLoading || askingRef.current) return;
    const a = unsure ? '' : clamp(sanitizeForPrompt(String(raw || '')), LIMITS.advisorAnswer).trim();
    if (!unsure && !a) return;
    askingRef.current = true;
    try { advisorHaptic.light(); } catch { /* non-critical */ }
    const entry = unsure
      ? { q: interview.question, a: '', unsure: true }
      : (() => {
        // 書き出しのチップから始まった答えには、その書き出しを覚える（AI が引くのは本人が書き足した部分・2026-10-08 ui-critic）。
        const starter = starterOf(a, interview.options || []);
        return { q: interview.question, a, ...(starter ? { starter } : null), ...(answerOff ? { off: true } : null) };
      })();
    const nextAnswers = [...interviewAnswers, entry];
    const nextTrail = [...interviewTrail, interview];
    setInterviewAnswers(nextAnswers);
    setInterviewTrail(nextTrail);
    setInterview(null);
    setAnswerText('');
    setAnswerOff(false);
    // 「やめる」で戻る画面＝この問いと、書いた答え（送る前）。
    waitBackRef.current = { kind: 'interview', interview, interviewAnswers, interviewTrail, answerText: unsure ? '' : a, answerOff: !!entry.off };
    const ctl = new AbortController();
    interviewCtlRef.current = ctl;
    setInterviewLoading(true);
    // 離れても止めない（次の問いも覚えておく・2026-10-04）。
    const { remember, settle, job } = beginJob('interview');
    job.controller = ctl;
    job.waitBack = waitBackRef.current;
    (async () => {
      try {
        const round = finish ? MAX_INTERVIEW_QUESTIONS + 1 : nextTrail.length + 1;
        const step = await runInterviewRound(concern, nextAnswers, round, ctl.signal);
        if (step?.aborted) { settle(); return; }
        waitBackRef.current = null;
        setInterviewLoading(false);
        if (step?.stop) {
          // トークンの上限などで止まった: 問いと書いた答えを入力欄に戻す（書いた言葉を失わない・2026-10-10）。
          setInterview(interview);
          setInterviewAnswers(interviewAnswers);
          setInterviewTrail(interviewTrail);
          if (!unsure) { setAnswerText(a); setAnswerOff(!!entry.off); }
          showLimitNotice(step.stop);
          remember({ recoNotice: true, recoError: step.stop });
          settle();
          return;
        }
        if (!step) {
          // 問いを用意できなかった → 黙って推薦へ進まない（2026-10-08 ui-critic）。答えは残したまま、もう一度頼み直せる。
          const err = { answers: nextAnswers, round };
          setInterviewError(err);
          remember({ interviewError: err });
        } else if (landStep(step, remember) === 'reco') {
          // まとめの無い done → 集めた答えで推薦へ（推薦の控えを先に作ってから、聞き取りの控えを終える）
          proceedToRecommend(nextAnswers, null);
        } else if (unsure) {
          // 「まだ言葉にできない」のあとは、新しい問いへ読み上げの位置を移す
          setTimeout(() => { try { questionRef.current?.focus({ preventScroll: true }); } catch { /* noop */ } }, 80);
        }
        settle();
      } finally {
        askingRef.current = false;
      }
    })();
  };

  // 問いを用意できなかったときの「もう一度」（同じ答えのまま、同じ番号の問いを頼み直す）。
  const retryInterview = () => {
    const err = interviewError;
    if (!err || interviewLoading || askingRef.current) return;
    askingRef.current = true;
    setInterviewError(null);
    waitBackRef.current = { kind: 'interview', interviewError: err };
    const ctl = new AbortController();
    interviewCtlRef.current = ctl;
    setInterviewLoading(true);
    const { remember, settle, job } = beginJob('interview');
    job.controller = ctl;
    job.waitBack = waitBackRef.current;
    (async () => {
      try {
        const step = await runInterviewRound(concern, err.answers, err.round, ctl.signal);
        if (step?.aborted) { settle(); return; }
        waitBackRef.current = null;
        setInterviewLoading(false);
        if (step?.stop) {
          // トークンの上限などで止まった: 問いと書いた答えを入力欄に戻す（書いた言葉を失わない・2026-10-10）。
          setInterview(interview);
          setInterviewAnswers(interviewAnswers);
          setInterviewTrail(interviewTrail);
          // 頼み直した答え（いちばん後ろ）を入力欄に戻す（2026-11-15: 前は定義の無い名前を参照して止まっていた）。
          const lastAns = Array.isArray(err.answers) ? err.answers[err.answers.length - 1] : null;
          if (lastAns && !lastAns.unsure) { setAnswerText(String(lastAns.a || '')); setAnswerOff(!!lastAns.off); }
          showLimitNotice(step.stop);
          remember({ recoNotice: true, recoError: step.stop });
          settle();
          return;
        }
        if (!step) { setInterviewError(err); remember({ interviewError: err }); }
        else if (landStep(step, remember) === 'reco') proceedToRecommend(err.answers, null);
        settle();
      } finally {
        askingRef.current = false;
      }
    })();
  };
  // 問いを用意できなかったときの「このくらいで探して」: ここまでの言葉（相談＋答え）で探す
  //   （まとめは最後の答えを含まないので、確かめる一歩は飛ばす）。
  const searchAfterError = () => {
    const err = interviewError;
    if (!err || interviewLoading) return;
    setInterviewError(null);
    proceedToRecommend(err.answers, null);
  };

  // 答えの候補のチップ: 押すと入力欄に入る（そのまま送っても、直しても、書き足してもよい・2026-10-09）。
  //   「どれも少し違う」は「どこが違いますか？」と入力欄を開く。「まだ言葉にできない」は角度を変えた問いへ。
  //   iOS は押した操作の中で focus しないとキーボードが開かないので、先にその場で focus し、
  //   入れた文の末尾へのカーソル移動だけを後で行う（2026-10-09 オーナー「押しても動かない」）。
  const focusAnswer = () => {
    try { answerRef.current?.focus(); } catch { /* noop */ }
    setTimeout(() => {
      const el = answerRef.current;
      if (!el) return;
      try { el.focus(); const n = el.value.length; el.setSelectionRange(n, n); } catch { /* noop */ }
    }, 30);
  };
  const onAnswerChip = (chip, labels) => {
    try { advisorHaptic.light(); } catch { /* non-critical */ }
    if (chip.kind === 'unsure') { answerQuestion('', { unsure: true }); return; }
    if (chip.kind === 'off') {
      setAnswerOff((v) => !v);
      // 書き出しのチップの言葉だけが入っていたら空にする（違うと言ったので）。本人が書いた文は残す。
      setAnswerText((t) => (labels.includes(t.trim()) ? '' : t));
      focusAnswer();
      return;
    }
    // 複数選べる（押すと足す・もう一度押すと外す・2026-11-15）
    setAnswerText((t) => toggleChoice(t, chip.label, labels));
    focusAnswer();
  };

  // 「このくらいで探して」: いつでも次へ（悩みのまとめを確かめてから探す）。
  //   書きかけの答えがあれば、それも入れてまとめてもらう（1 回だけ AI に聞く）。
  const searchNow = () => {
    if (!interview || interviewLoading || askingRef.current) return;
    if (answerText.trim()) { answerQuestion(answerText, { finish: true }); return; }
    if (interview.summary) {
      candidatesFor(keywordsRef.current); // 確かめている間に本の候補を集め始める
      setSummaryStep({ summary: interview.summary, from: interview });
      setInterview(null);
      setAnswerOff(false);
      return;
    }
    proceedToRecommend(interviewAnswers, null);
  };

  // 受け取ったまとめが「合っている」→ そのまま探す。「少し違う（直す）」→ 下の欄に直しを書いて探す（直しを最優先）。
  const confirmSummary = () => {
    if (!summaryStep || recoLoading) return;
    proceedToRecommend(interviewAnswers, { summary: summaryStep.summary, correction: '' });
  };
  const startCorrect = () => {
    setCorrecting(true);
    setTimeout(() => { try { answerRef.current?.focus(); } catch { /* noop */ } }, 30);
  };
  const submitCorrection = () => {
    if (!summaryStep || recoLoading) return;
    const fix = clamp(sanitizeForPrompt(correctionText), LIMITS.advisorAnswer).trim();
    if (!fix) return;
    try { advisorHaptic.light(); } catch { /* non-critical */ }
    proceedToRecommend(interviewAnswers, { summary: summaryStep.summary, correction: fix });
  };

  // ひとつ前の問いへ戻る（最初の問いで戻ると相談入力に戻る）。答えた言葉は入力欄に戻す（書き直せる）。
  const goBackQuestion = async () => {
    if (interviewLoading || askingRef.current) return;
    // 書きかけの答え（直しの文も）があるときは、消す前に確かめる（黙って消さない・2026-11-28 点検）。
    const draft = summaryStep && correcting ? correctionText : (summaryStep ? '' : answerText);
    if (String(draft || '').trim()) {
      const ok = await advisorConfirm({
        title: '書いた答えを消して戻りますか？',
        message: 'いま書いている答えは残りません。',
        confirmLabel: '消して戻る',
        cancelLabel: '書き続ける',
      });
      if (!ok) return;
    }
    setAnswerOff(false);
    setCorrecting(false);
    setCorrectionText('');
    // 「このくらいで探して」で開いたまとめ → その問いへ
    if (summaryStep?.from) {
      setInterview(summaryStep.from);
      setSummaryStep(null);
      return;
    }
    setSummaryStep(null);
    if (interviewTrail.length === 0) {
      // 最初の問いで戻る → 相談入力に戻す
      clearInterview();
      setInput(concern);
      return;
    }
    const prev = interviewTrail[interviewTrail.length - 1];
    const last = interviewAnswers[interviewAnswers.length - 1];
    setInterview(prev);
    setInterviewTrail(interviewTrail.slice(0, -1));
    setInterviewAnswers(interviewAnswers.slice(0, -1));
    setAnswerText(last && !last.unsure ? last.a : '');
    setAnswerOff(!!last?.off);
  };

  // すべてリセットして最初の相談入力に戻す（「別の条件で探す」用）。
  const resetToConcern = () => {
    // 走行中の実在検証（最長 ~45 秒の外部 API 連打）を stale 化して止める。
    verifyGenRef.current += 1;
    setMessages([]);
    setRecommendations(null);
    setRecoError(null);
    setRecoStream('');
    clearInterview();
    // 最初の相談の言葉は入力欄に残す（条件を少し変えて探し直せる・書き直しにしない・2026-09-30）。
    setInput(concern || lastUserQuery || '');
  };

  // 新規セッション開始: 既存会話は DB に残し、フロント state だけクリア。
  const startNewSession = () => {
    setMessages([]);
    setChatHistory([]);
    setRecommendations(null);
    setLastUserQuery('');
    setCurrentSessionId(null);
    setSelectedSession(null);
    // 聞き取りの途中状態もすべてクリア
    setConcern('');
    clearInterview();
    setInterviewLoading(false);
    setRecoError(null);
    setView('chat');
  };

  // 🗺 記録の「分野」から開いたとき: 新しい会話の最初の悩みに言葉を入れるだけ（送らない）。前の会話は過去の AI 選書に残っている。
  //   質問・おすすめを作っている途中なら上書きしない（作り終えたものを消さない）。
  useEffect(() => {
    if (!draftPreset?.nonce || draftPreset.nonce === appliedAdvisorDraft) return;
    appliedAdvisorDraft = draftPreset.nonce;
    if (interviewLoading || recoLoading || (advisorPendingJob && !advisorPendingJob.done)) {
      // 作っている途中は消さない。入れなかったことは知らせる（黙って言葉が消えたように見せない）。
      advisorToast.info('いまの AI 選書がまだ終わっていません。終わってから、もう一度押してください。');
      return;
    }
    if (messages.length || recommendations || interview || recoError) startNewSession();
    setView('chat');
    // 書く状態（入力欄にカーソル）にはしない（2026-10-09）: カーソルを置くと相談｜AI 選書の行と下のタブが隠れて、
    //   どこに来たのか分からなくなっていた。下書きを入れるだけ＝送るか直すかは入力欄を押してから。
    setInput(String(draftPreset.text || ''));
  }, [draftPreset?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  // 履歴詳細から「💬 この会話を続ける」が押されたら、その session の状態を
  // フロントに復元し、以降のメッセージはその session に紐付く。
  const resumeSession = (s) => {
    if (!s) return;
    const histMessages = Array.isArray(s.messages) ? s.messages : [];
    setChatHistory(histMessages); // AI 文脈は生テキストのまま保持
    setMessages(
      histMessages
        .map((m) => ({
          role: m.role,
          // 表示は RECOMMENDATIONS ブロック（マーカー + 生 JSON）を剥がす。
          text: m.role === 'assistant'
            ? stripRecoBlock((m.content ?? m.text ?? '').toString())
            : displayUserText((m.content ?? m.text ?? '').toString()),
        }))
        .filter((m) => m.text), // 剥がして空になった吹き出しは出さない
    );
    // 書名の欄に 2 冊を混ぜたカード・AI が付けた表紙と ISBN は、保存済みの会話でも整える（lib/advisorRecs.js・2026-10-04）
    keywordsRef.current = []; // 開いた会話には検索の言葉が無い（前の相談の候補を使わない）
    const recsList = normalizeAdvisorRecs(Array.isArray(s.recommended_books) ? s.recommended_books : []);
    // 実在の検証の結果（_verify）を持たない古い会話は、開いたときに確かめ直す（本文の書名もそれで絞る）。
    //   確かめられなかった本（'unknown'）も確かめ直す。出すのは確かめた本だけ（2026-11-17）。
    const needsCheck = recsList.length > 0 && recsList.some((r) => !r?._verify || r._verify === 'unknown' || r._alts);
    const okList = recsList.filter((r) => !r._alts && r._verify === 'ok').slice(0, 5);
    setRecommendations(recsList.length > 0 ? { items: okList, before: '', after: '', pool: recsList, checked: !needsCheck, emptyReason: !needsCheck && okList.length === 0 ? 'none' : null } : null);
    if (needsCheck) startVerify(recsList, s.id);
    else verifyGenRef.current += 1; // 前の会話の検証が後から結果を上書きしないように
    // 直近の user 発話を lastUserQuery として復元 → 「読みたいに追加」時の課題（と得たいことの分け方）に使う
    //   （保存は AI 向けのテンプレートなので、本人の相談だけを取り出す。ヒアリングの答えも
    //    この会話のものに入れ替える＝前の会話の答えが「現在の課題」に混ざらないように）
    const lastUser = [...histMessages].reverse().find((m) => m.role === 'user');
    const lastRaw = (lastUser?.content || lastUser?.text || '').toString();
    setLastUserQuery(concernOf(lastRaw));
    clearInterview();
    setInterviewAnswers(interviewPairsOf(lastRaw));
    // 確かめた悩み（受け取ったまとめ・本人の直し）があれば、おすすめの上の 1 行と読書準備の課題に使う（2026-10-08）。
    const conf = confirmedOf(lastRaw);
    setConfirmed(conf.summary || conf.correction ? conf : null);
    setCurrentSessionId(s.id);
    setSelectedSession(null);
    // 表示用: 直前の会話の相談（concern）の吹き出しを、再開した会話に持ち越さない。
    setConcern('');
    setView('chat');
  };

  // 本文の書名の許可リスト（実在を確かめたカードの本＋本棚の本だけ・lib/advisorProse.js・2026-09-30）。
  //   前置き・読む順番・補足・会話の再開で出す AI の文・生成中のライブの前置きのすべてにかける。
  const proseLists = proseTitleLists(recommendations?.items, books);
  // カードに出すのは、実在を確かめた本だけ（2026-11-17）。
  const recoItems = Array.isArray(recommendations?.items) ? recommendations.items : [];
  // 🔁 この AI 選書からロードマップを見直す（2026-11-15 オーナー「AI 選書で自分が認識していない課題を新たに見つけたら、
  //   読書計画カレンダーも更新されていく感じ」）。ロードマップのある目標があるときだけ・推薦が出たあと。
  //   送るのは 最初の悩み・聞き取りの答え・受け取った悩み・すすめた本と本棚に入れた本の書名。
  const { goals: myGoals, roadmaps: myRoadmaps } = useGoals();
  const canReflect = !!onOpenGoals && roadmapHorizons(myGoals, myRoadmaps).length > 0;
  const [reflectSource, setReflectSource] = useState(null);
  const openReflect = () => {
    const lines = [];
    if (concern) lines.push(`最初の悩み: ${String(concern).slice(0, 300)}`);
    (interviewAnswers || []).slice(0, 4).forEach((x) => { if (x?.q) lines.push(`問い: ${String(x.q).slice(0, 120)} → 答え: ${String(x.a || '').slice(0, 200)}`); });
    const summary = confirmed?.summary || summaryStep?.summary || '';
    if (summary) lines.push(`受け取った悩み: ${String(summary).slice(0, 300)}`);
    const titles = recoItems.map((r) => r?.title).filter(Boolean).slice(0, 5);
    if (titles.length) lines.push(`すすめた本: ${titles.map((t) => `『${t}』`).join('・')}`);
    const added = [...addedTitles].slice(0, 5);
    if (added.length) lines.push(`本棚に入れた本: ${added.map((t) => `『${t}』`).join('・')}`);
    track('roadmap_reflect_open', { from: 'advisor' });
    setReflectSource({ kind: 'advisor', text: lines.join('\n') });
  };
  // まだ確かめている本がある（カード 1 枚ぶんの骨組みを出す・確かめた本から順にカードになる・2026-11-17）
  const mixedPending = recommendations?.checked === false && recoItems.length < 5
    && Array.isArray(recommendations?.pool) && recommendations.pool.some((r) => r && r._verify !== 'ok');
  // 確かめ終わって、出せるカードが 0 枚（ErrorMessage に替える）
  const recoEmpty = !!recommendations && recommendations.checked !== false && recoItems.length === 0;
  const cleanProseTitles = (text) => filterProseTitles(text, proseLists);

  const isEmpty = messages.length === 0 && !recommendations;
  // ガイド付きヒアリングのいずれかが動いている = 相談入力フェーズではない。
  const inInterview = !!interview || !!summaryStep || !!interviewError || interviewLoading || recoLoading;
  // 相談入力（textarea + 例チップ）は「推薦カードが出ていない間」は常に出す。
  // 旧条件（isEmpty のみ）だと、推薦 JSON が取れなかった回や履歴再開
  // （recommended_books 空）で messages だけがあると、入力欄も再スタート
  // 導線も無い袋小路になっていた。
  const showConcernInput = !inInterview && !recommendations;
  // 失敗・月の上限の案内が出ている間は、送った相談を残し、はじめの見出しと例は出さない
  // （何を送って失敗したのかが見えなくなるため）。入力欄は出したまま＝別の相談も送れる。
  const showErrorState = !!recoError && !recoLoading;
  // 聞き取りの流れ（答えた問い・確かめた悩み）を出すのは、おすすめが出るまで（出たら上の 1 行にまとめる）。
  const showThread = !recommendations;
  // 命に関わる言葉が本人の文にあれば、相談窓口を静かに示す（lib/advisorInterview.js の needsCareLine）。
  const showCare = needsCareLine([concern, ...interviewAnswers.map((x) => x?.a), confirmed?.correction, correcting ? correctionText : '']);
  // 相談窓口の案内（15/--text の 1 文＋高さ 44 の外部リンク・2026-10-08 ui-critic）。
  const careNote = <CareNote />;
  // はじめの画面（まだ何も話していない）だけ見出しを出す。
  const showStartHeading = showConcernInput && messages.length === 0 && !showErrorState;
  const chatScrollRef = useRef(null);
  // 中身を下へ送ったら、上の行の下に線を出す（相談と同じ・iOS のナビゲーションバーと同じ）。
  const [scrolled, setScrolled] = useState(false);
  // 会話が始まったら画面を広く使う（上の行を畳み、読み進めている間は下のタブも隠す・2026-11-15）。
  const onImmersiveScroll = useChatImmersive(messages.length > 0 || !!interview || interviewLoading || interviewAnswers.length > 0);
  // 📌 キーボードを閉じて上の行が戻っても、読んでいる文を動かさない（相談と同じ・hooks/useKeepScrollAnchored.js・2026-11-27）。
  useKeepScrollAnchored(chatScrollRef, view !== 'history' && !(view === 'detail' && selectedSession), [view, !!selectedSession]);
  const onChatScroll = (e) => {
    onImmersiveScroll(e.currentTarget);
    const s = e.currentTarget.scrollTop > 0;
    if (s !== scrolled) setScrolled(s);
  };

  // ---------------------------------------------------------------------------
  // 「📚 読みたいに追加」フロー
  //
  //   1. handleClickAdd(rec): ボタンを即「確認中…」に切替 (< 5ms)、裏で
  //      searchBooksAPIFlat を走らせる（「追加済み」は実際に追加へ進んだときだけ・2026-09-29）
  //   2. strict match で絞り込んだ candidates が 1 件だけで書名・著者が完全に同じなら確認なしで追加。
  //      それ以外で 1 件以上あれば確認モーダルへ
  //      → AdvisorAddConfirmModal で視覚確認 → 選んだ candidate の isbn /
  //      cover を rec に焼き込んで proceedAdd を呼ぶ
  //   3. candidates が 0 件なら確認モーダル skip → そのまま proceedAdd (rec
  //      は title/author だけ。addFromAdvisor 側の bg resolver に解決を任せる)
  // ---------------------------------------------------------------------------
  // 本のカードの「読みたいに追加」の行（タイトル → 要素）。追加の完了トーストが画面の下に出るので、
  // 「追加済み」がトーストに隠れないよう、行が画面の下のほうにあるときは中央まで送る。
  const addRowRefs = useRef({});
  const revealAddedRow = (title) => {
    const el = addRowRefs.current[title];
    if (!el || typeof window === 'undefined') return;
    const r = el.getBoundingClientRect();
    if (r.bottom <= window.innerHeight * 0.6) return;
    let reduce = false;
    try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { /* noop */ }
    el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  };
  const clearChecking = (title) => setCheckingTitles((prev) => {
    if (!prev.has(title)) return prev;
    const next = new Set(prev);
    next.delete(title);
    return next;
  });
  // 読書準備の 4 項目は、AI を呼ばずに手元の材料から埋める（2026-09-27・原価の節約）。
  //   以前は追加のたびに会話を AI で要約していた（本人は AI を頼んでいない＝見えない原価）。
  //   課題＝最初の相談＋ヒアリングの 1 問目 / 得たいこと＝理想の状態の答え（2026-09-29・lib/advisorText.js）/
  //   理由＝推薦の「なぜ」＋「この本の核心: …」。どれも本人がその場で見た言葉なので、ずれない。
  //   仮説は空のまま（推薦の核心は AI の言葉で、本人の仮説ではない＝読む前に自分で書く欄・2026-09-30）。
  //   確認の「書名で探す」「手動で入力する」から追加するときも同じ中身を渡す（2026-10-04・以前はそちらの道だと空のままだった）。
  //   中身は lib/advisorText.js の advisorSetupPayload（過去の AI 選書の中身から追加するときも同じ・2026-10-04）。
  //   確かめた悩み（受け取ったまとめ・本人の直し）があれば、課題はそれを優先（2026-10-08）。
  const setupPayloadFor = (rec) => advisorSetupPayload(
    lastUserQuery,
    spokenAnswers(interviewAnswers).map((x) => ({ q: x?.q, a: clamp(sanitizeForPrompt(String(x?.a || '')), 400) })),
    rec,
    confirmed,
  );
  const proceedAdd = (verifiedRec) => {
    // ここで初めて「追加済み」にする（確認でキャンセルした本は、押す前の見た目のまま）。
    clearChecking(verifiedRec.title);
    setAddedTitles((prev) => {
      const next = new Set(prev);
      next.add(verifiedRec.title);
      return next;
    });
    revealAddedRow(verifiedRec.title);
    // すべての I/O を Promise.resolve().then で次の tick へ。handler 同期維持。
    Promise.resolve().then(async () => {
      try {
        const saved = await onAddBook(verifiedRec, setupPayloadFor(verifiedRec));
        // onAddBook (addFromAdvisor) は失敗を内部 catch で握りつぶし null を
        // 返す（throw しない）。falsy を失敗として扱わないと rollback が
        // 一度も発火せず、追加されていないのに「✅ 追加済み」で固まる。
        if (!saved) {
          setAddedTitles((prev) => {
            const next = new Set(prev);
            next.delete(verifiedRec.title);
            return next;
          });
          return; // トーストは addFromAdvisor 側が出している（二重表示しない）
        }
        // 保存できた＝本棚に入った。以後、一覧から消えたら（元に戻す・削除）「追加済み」を外す。
        if (saved?.id) { addedIdsRef.current.set(verifiedRec.title, saved.id); addedSeenRef.current.add(verifiedRec.title); }
        if (saved?.id && currentSessionId && sessionApi?.available) {
          try { await sessionApi.addBookToSession(currentSessionId, saved.id); } catch { /* non-critical */ }
        }
      } catch (error) {
        // 失敗時は「追加済み」表示を rollback。これまではトーストを出さず
        // 「押しても何も起きない」状態だったので、必ず原因を可視化する。
        setAddedTitles((prev) => {
          const next = new Set(prev);
          next.delete(verifiedRec.title);
          return next;
        });
        advisorToast.error(toMessage(error, '本を追加できませんでした。'));
      }
    });
  };

  const handleClickAdd = (rec) => {
    if (addedTitles.has(rec.title) || checkingTitles.has(rec.title)) return;
    // 触覚で即時 ack (画面の見た目とは別経路で「タップ受付」を確実に伝える)。
    try { advisorHaptic.light(); } catch { /* non-critical */ }
    // UI を即「確認中…」に切替 (連打防止 + 視覚 ack)。「追加済み」は proceedAdd で。
    setCheckingTitles((prev) => {
      const next = new Set(prev);
      next.add(rec.title);
      return next;
    });
    verifyThenAdd(rec, { proceed: proceedAdd, cancel: () => clearChecking(rec.title), setup: setupPayloadFor(rec) });
  };

  // 同じ本かを確かめてから追加へ進む（会話中のカードと過去の AI 選書の中身で共通・2026-10-04）。
  //   proceed(verifiedRec)＝追加へ進む / cancel()＝押す前の「読みたいに追加」に戻す /
  //   setup＝確認の「書名で探す」「手動で入力する」へ渡す読書準備。
  //   裏で search → strict match で確認モーダルへ。失敗時はそのまま proceed。
  const verifyThenAdd = (rec, { proceed, cancel, setup }) => {
    Promise.resolve().then(async () => {
      try {
        const results = await searchBooksAPIFlat(`${rec.title} ${rec.author || ''}`);
        const matched = (results || [])
          .filter((r) => isStrictMatch(r, { title: rec.title, author: rec.author }))
          .slice(0, 4);
        if (matched.length === 0) {
          // 該当なし → 旧フローに任せる (addFromAdvisor 内で再 search +
          // bg resolver が title/author から ISBN を探す)
          proceed(rec);
          return;
        }
        // 候補が 1 冊だけで、書名も著者も完全に同じ → 確かめるまでもないので、そのまま追加する（2026-09-29）。
        if (matched.length === 1 && isExactMatch(matched[0], rec)) {
          proceed({ ...rec, isbn: matched[0].isbn || rec.isbn || '', cover: matched[0].cover || '' });
          return;
        }
        // それ以外 → 視覚確認モーダルへ。「追加済み」は確認して追加したときだけ（キャンセルなら元のまま）。
        setConfirmAdd({ rec, candidates: matched, proceed, cancel, setup });
      } catch {
        // search 失敗時は直接追加へフォールバック
        proceed(rec);
      }
    });
  };

  const handleConfirmCandidate = (candidate) => {
    if (!confirmAdd) return;
    const { rec, proceed } = confirmAdd;
    setConfirmAdd(null);
    // candidate の isbn / cover を rec に焼き込んで「視覚的に確認済み」と
    // して proceed へ。addFromAdvisor 側はこれを信頼してそのまま保存
    // する (再 search なし)。
    proceed({
      ...rec,
      isbn: candidate.isbn || rec.isbn || '',
      cover: candidate.cover || '',
    });
  };

  const handleConfirmCancel = () => {
    if (!confirmAdd) return;
    const { cancel } = confirmAdd;
    setConfirmAdd(null);
    // まだ追加していないので、ボタンを押す前の「読みたいに追加」に戻すだけ。
    cancel?.();
  };
  // 候補に目当ての本が無いとき: 書名で探し直す／手動で入力する（App の本の追加へ渡す）。
  const handleConfirmSearch = () => {
    if (!confirmAdd) return;
    const { rec, cancel, setup } = confirmAdd;
    setConfirmAdd(null);
    cancel?.();
    onSearchBook?.(rec.title || '', setup);
  };
  const handleConfirmManual = () => {
    if (!confirmAdd) return;
    const { rec, cancel, setup } = confirmAdd;
    setConfirmAdd(null);
    cancel?.();
    onManualBook?.({ title: rec.title || '', author: rec.author || '', setup });
  };
  // 確認のシート（会話の画面と過去の AI 選書の中身の両方に置く）。
  const confirmAddModal = confirmAdd ? (
    <Suspense fallback={<Spinner />}>
      <AdvisorAddConfirmModal
        original={confirmAdd.rec}
        candidates={confirmAdd.candidates}
        onConfirm={handleConfirmCandidate}
        onCancel={handleConfirmCancel}
        onSearchByTitle={onSearchBook ? handleConfirmSearch : undefined}
        onManual={onManualBook ? handleConfirmManual : undefined}
      />
    </Suspense>
  ) : null;

  // 新メッセージ追加時に最下部へ送るのは、上の messages の効果（planScroll の 1）だけ（戻ってきたときは動かさない）。
  // 新しい問い・受け取ったまとめが出たら、そのカードの先頭まで送る（2026-10-08）。いちばん下へ送ると、
  //   文字を大きくしたときに問いの文が上へ流れて見えなくなった（ui-critic 第 3 回）。
  const stepCardRef = useRef(null);
  const stepKey = interview ? `q:${interviewTrail.length}:${interview.question}` : summaryStep ? 's' : '';
  useEffect(() => {
    if (!stepKey) return;
    planScroll(2, () => scrollInsideChat(stepCardRef.current));
  }, [stepKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // 推薦が出たときは、最下部ではなく推薦の先頭（前置き → 1 冊目のカードと「読みたいに追加」）へ。
  // 表紙の後追い（verifyAndEnrich）で items が差し替わっても、もう一度は動かさない（出た瞬間だけ）。
  const recoBlockRef = useRef(null);
  const hadRecoRef = useRef(!!memo0.recommendations); // 戻ってきたときは位置を動かさない
  useEffect(() => {
    const has = !!recommendations;
    const appeared = has && !hadRecoRef.current;
    hadRecoRef.current = has;
    if (!appeared) return;
    planScroll(3, () => scrollInsideChat(recoBlockRef.current));
  }, [recommendations]); // eslint-disable-line react-hooks/exhaustive-deps
  // 会話の欄の中だけを送る（scrollIntoView はページや外の欄まで動かし、キーボードが出ているとずれた・2026-11-21）。
  function scrollInsideChat(el) {
    const box = chatScrollRef.current;
    if (!el) return;
    if (!box || !box.contains(el)) { el.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }); return; }
    const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 8;
    box.scrollTo({ top: Math.max(0, top), behavior: scrollBehavior() });
  }

  // 履歴サブビューでは入力欄を出さず、専用 UI に切り替える。
  if (view === 'history') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
        <AdvisorNavBar backLabel="AI 選書" title="過去の AI 選書" onBack={stepBack} pushed={!!onPushedViewChange} scrolled={pushedScrolled} />
        {/* 余白は履歴側が持つ（左右 16 を二重にしない）。 */}
        <div className="chat-scroll" style={{ padding: 0 }} onScroll={onPushedScroll}>
          <Suspense fallback={<TabPanelSkeleton />}>
            <AdvisorHistoryList
              sessions={sessionApi?.sessions || []}
              loaded={!!sessionApi?.loaded}
              onLoad={() => { if (sessionApi && !sessionApi.loaded) sessionApi.listSessions?.(); }}
              onSelect={(s) => { setSelectedSession(s); setView('detail'); }}
              onClose={() => setView('chat')}
              onDelete={async (sid) => {
                const ok = await advisorConfirm({
                  title: 'この履歴を削除しますか？',
                  message: 'この会話を削除します。元に戻せません。',
                  confirmLabel: '削除する',
                  cancelLabel: 'キャンセル',
                  danger: true,
                });
                if (!ok) return;
                try {
                  await sessionApi?.deleteSession?.(sid);
                  advisorHaptic.medium();
                  advisorToast.success('履歴を削除しました。');
                } catch (e) {
                  advisorToast.error(toMessage(e, '履歴を削除できませんでした。'));
                }
              }}
            />
          </Suspense>
        </div>
      </div>
    );
  }
  if (view === 'detail' && selectedSession) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0 }}>
        <AdvisorNavBar backLabel="過去の AI 選書" title={advisorSessionDate(selectedSession?.created_at)} onBack={stepBack} pushed={!!onPushedViewChange} scrolled={pushedScrolled} />
        <div className="chat-scroll" style={{ padding: 0 }} onScroll={onPushedScroll}>
          <Suspense fallback={<TabPanelSkeleton />}>
            <AdvisorSessionDetail
              session={selectedSession}
              books={books}
              onAddBook={onAddBook}
              // 追加の前に同じ本かを確かめる（会話中のカードと同じ「確認中…」→ 確認のシート・2026-10-04）。
              verifyBeforeAdd={verifyThenAdd}
              onBookAdded={(bookId) => {
                // 履歴詳細からの追加もセッションに記録（一覧の「N 冊追加」を正しく）。
                if (bookId && sessionApi?.available && selectedSession?.id) {
                  sessionApi.addBookToSession(selectedSession.id, bookId).catch(() => {});
                }
              }}
              onResume={resumeSession}
              onNewSession={startNewSession}
              onClose={() => { setSelectedSession(null); setView('history'); }}
            />
          </Suspense>
        </div>
        {confirmAddModal}
      </div>
    );
  }

  // 上の操作（新規・履歴）。App のサブタブの行の右端へ出す（barSlot）。
  //   🕒 をいつも右端（余白 16 の線）に置き、新規はその左に出し入れする（2026-11-23 ui-critic: 新規が無い間の見えない 44 の場所が
  //   右上に穴をあけ、🕒 が右の余白の線から 44 ずれていた）。出し入れしても 🕒 は動かない。
  const barButtons = (
    <>
    {/* 推薦が出ている間は、やり直しの入口を下の「別の条件で探す」1 つにする（同じ操作を 2 か所に出さない）。 */}
    {messages.length > 0 && !recommendations && (
      <button
        type="button"
        onClick={startNewSession}
        aria-label="新しい会話を始める"
        title="新規"
        style={iconBtn}
      >
        <IcNewChat size={22} strokeWidth={1.75} aria-hidden="true" />
      </button>
    )}
    {sessionApi?.available && (
      <button
        type="button"
        onClick={() => setView('history')}
        aria-label="過去の AI 選書を見る"
        title="過去の AI 選書"
        style={iconBtn}
      >
        <IcHistory size={22} strokeWidth={1.75} aria-hidden="true" />
      </button>
    )}
    </>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0 }}>
      {/* 履歴・新規のアイコンは App のサブタブ（相談｜AI 選書）の行の右端へ（相談の 🕒・… と同じ場所・2026-10-01 ui-critic）。
          barSlot が無いとき（単体で使うとき）だけ、自前の上の行に出す。 */}
      {barSlot ? createPortal(barButtons, barSlot) : (
        <div style={{ ...topRow, ...(scrolled ? { borderBottom: '1px solid var(--separator)' } : null) }}>
          <div style={{ flex: 1, minWidth: 0 }} />
          {barButtons}
        </div>
      )}
      {/* Scroll 領域: 見出し / 例チップ / メッセージ / 推薦カード をまとめる */}
      {/* 上はサブタブの行の下 12＝相談のタブと同じ（タブを替えても中身の始まりが上下に跳ねない・2026-12-02 ui-critic） */}
      <div ref={chatScrollRef} onScroll={onChatScroll} className="chat-scroll" style={{ padding: `${barSlot ? 'var(--space-3)' : 'var(--space-2)'} var(--space-4) var(--space-4)` }}>
      {/* 見出しは「次に読む本を探す」＋説明 1 行（相談の空の画面と、どちらに書くか迷わせない・2026-10-09。
          旧「いま、どんなことに困っていますか」は相談の「困っていることを、相談してください」と同じ問いに見えた） */}
      {showStartHeading && <>
        <h2 style={headingStyle}>{ADVISOR_START_TITLE}</h2>
      </>}

      {/* Example chips — タップでそのまま送る（相談の相談例と同じ・2026-09-29）。
          無料プランで有料プランの画面が開いたときは、入力欄に残す。 */}
      {/* 無料の AI の全体の予算が尽きている間は出さない（押すと AI を呼ぶので・2026-11-26 点検） */}
      {showConcernInput && !showErrorState && !(freeMode && poolOut) && (
        <div className="example-chips example-chips--stack" style={{ marginTop: showStartHeading ? 'var(--space-6)' : 'var(--space-2)' }}>
          <p className="example-chips-label">たとえば</p>
          {advisorExamplesFor(books).map((ex) => (
            <button
              type="button"
              key={ex}
              className="example-chip"
              onClick={() => { setInput(ex); startInterview(ex); }}
            >
              {withPhraseBreaks(ex)}
            </button>
          ))}
        </div>
      )}

      {/* 会話（相談 → 質問 → 推薦）。chat-scroll が overflow を担うため、ここは縦並びのみ。 */}
      {/* 見出しと例が無い（会話が始まった）ときは上に空けない＝スクロールの箱の上の余白 24 だけ（約 54pt あいていた・2026-11-18 ui-critic）。 */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)', marginTop: showConcernInput && !showErrorState ? 'var(--space-4)' : 0 }}>

      {/* ユーザーの相談（右寄せの --fill 吹き出し。相談と同じ） */}
      {concern && (!showConcernInput || showErrorState) && (
        <div style={{ display: 'flex', justifyContent: 'flex-end' }} role="article" aria-label="あなたの相談">
          <TightBubble text={concern} className="text-pretty" style={userBubble}>{withBulletLines(concern)}</TightBubble>
        </div>
      )}

      {/* 聞き取りの流れ（答えた問いと自分の言葉）。おすすめが出たら畳む（上の 1 行「受け取った悩み」にまとめる）。 */}
      {showThread && interviewTrail.map((st, i) => {
        const ans = interviewAnswers[i];
        if (!st || !ans) return null;
        const said = ans.unsure ? OPT_UNSURE : ans.a;
        return (
          <Fragment key={`t${i}`}>
            <p style={askedText}>{withPhraseBreaks(st.question)}</p>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }} role="article" aria-label="あなたの答え">
              <TightBubble text={said} className="text-pretty" style={{ ...userBubble, ...(ans.unsure ? { color: 'var(--text-2)' } : null) }}>{withBulletLines(said)}</TightBubble>
            </div>
          </Fragment>
        );
      })}

      {/* 問いを考えている途中（最初・次・「まだ言葉にできない」のあと）。読み上げにも知らせる。 */}
      {interviewLoading && (
        <div style={advisorWizardCard} aria-live="polite">
          {/* 考えている一言は問いの 1 行目の場所に（問いが出る場所を取る・2026-12-01 ui-critic） */}
          {/* 1 行目は問いの行の高さ（17×1.5）を最小に・文字が大きく 2 行になっても伸びる（点は CSS のまま 1 行目の高さ・2026-12-01 ui-critic） */}
          <div className="ai-thinking" style={{ display: 'flex', padding: 'calc((var(--text-body) - var(--text-sub)) * 0.75) 0 0', minHeight: 'calc(var(--text-body) * 1.5)', boxSizing: 'border-box' }}>
            <span className="ai-thinking-dot" aria-hidden="true" />
            <span>
              {/* 待っている間の文は、いま何をしているかを 1 つだけ言う（2026-09-29・2026-10-08）。 */}
              {withPhraseBreaks(interviewAnswers.length === 0 ? 'あなたに聞くことを考えています…'
                : interviewAnswers[interviewAnswers.length - 1]?.unsure ? '答えやすい聞き方を考えています…'
                  : '次に聞くことを考えています…')}
            </span>
          </div>
          {/* 問いの 2 行目と、いつも出る部品（自分の言葉の欄・答えの候補・決まった 2 つ）の形（読み終えて伸びない・2026-12-01 ui-critic） */}
          <div aria-label="問いを準備中">
            <div style={{ height: 'calc(var(--text-body) * 1.5)', display: 'flex', alignItems: 'center' }}>
              <div className="ai-skeleton-line" style={{ width: '64%', height: 'var(--text-body)' }} />
            </div>
            {/* 欄は本物の textarea の最小の高さ・候補は文字に比例（文字を大きくしても本物と同じ） */}
            <div aria-hidden="true" style={{ display: 'flex', gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
              <SkeletonBlock height="max(var(--tap-min), calc(var(--text-body) * 1.5 + var(--space-2) * 2 + 2px))" radius="var(--radius)" style={{ flex: 1 }} />
              <SkeletonBlock width="var(--tap-min)" height="var(--tap-min)" radius="50%" style={{ flexShrink: 0, alignSelf: 'flex-end' }} />
            </div>
            <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
              {['60%', '60%', '50%'].map((w, k) => <SkeletonBlock key={k} width={w} height="max(var(--tap-min), calc(var(--text-sub) * 1.5 + var(--space-4)))" radius="var(--radius)" />)}
              <div style={{ display: 'flex', gap: 'var(--space-2)', marginTop: 'var(--space-1)' }}>
                <SkeletonBlock width="35%" height="max(var(--tap-min), calc(var(--text-sub) * 1.5 + var(--space-4)))" radius="var(--radius)" />
                <SkeletonBlock width="40%" height="max(var(--tap-min), calc(var(--text-sub) * 1.5 + var(--space-4)))" radius="var(--radius)" />
              </div>
            </div>
            {/* 脇役の行（「このくらいで探して」など）の場所 */}
            <div aria-hidden="true" style={{ marginTop: 'var(--space-4)', minHeight: 'var(--tap-min)', marginBottom: 'calc(-1 * var(--space-3))', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <SkeletonBlock width="40%" height="var(--text-sub)" />
              <SkeletonBlock width="32%" height="var(--text-sub)" />
            </div>
          </div>
          {slowWait && (
            // 形の下に足す（骨組みは動かさない）。文ごとのまとまりで折り返す（相談と同じ）。
            <p style={{ margin: 'var(--space-2) 0 0', fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
              <span style={{ display: 'inline-block' }}>時間がかかっています。</span><span style={{ display: 'inline-block' }}>もう少しお待ちください。</span>
            </p>
          )}
        </div>
      )}
      {/* ⏹ やめる（カードの下の控えめな文字ボタン・送る前の画面に戻す）。離れて戻ってきた待ちにも出す（止め具は advisorPendingJob から・2026-11-26）。 */}
      {interviewLoading && waitBackRef.current?.kind === 'interview' && (
        <button type="button" onClick={stopWaiting} style={{ ...uiBtnLinkQuiet, alignSelf: 'flex-start', marginTop: 'calc(-1 * var(--space-2))', marginLeft: 'calc(-1 * var(--space-1))' }}>やめる</button>
      )}

      {/* 問いを用意できなかった（以前は黙って推薦へ進んでいた・2026-10-08 ui-critic）。
          「もう一度」で同じ問いを頼み直す／「このくらいで探して」でここまでの言葉で探す。 */}
      {interviewError && !interviewLoading && !recoLoading && (
        <ErrorMessage
          icon={null}
          title="問いを用意できませんでした"
          description="AI からの返事が届きませんでした。つながりを確かめて「もう一度」を押してください。"
          actions={[
            { label: 'もう一度', onClick: retryInterview, variant: 'secondary' },
            // 答えがまだ無い（最初の問いで失敗）ときは、最初の言葉だけで探す・最初の入力に戻る も選べる
            { label: (interviewError.answers || []).length === 0 ? '最初の言葉だけで探す' : 'このくらいで探して', onClick: searchAfterError, variant: 'ghost' },
          ]}
        />
      )}
      {/* 3 つめの道（最初の入力に戻る）はカードの外の控えめな文字ボタンに（カードの中の操作は 2 つまで・2026-10-16 第 5 回） */}
      {interviewError && !interviewLoading && !recoLoading && (interviewError.answers || []).length === 0 && (
        <button type="button" onClick={() => { clearInterview(); setInput(concern); }} style={{ ...uiBtnLinkQuiet, display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', alignSelf: 'flex-start', marginTop: 'calc(-1 * var(--space-2))', paddingLeft: 0, marginLeft: backChevronPull }}>
          <IcBack size="1em" aria-hidden="true" style={{ flexShrink: 0 }} />
          最初の入力に戻る
        </button>
      )}

      {/* いまの問い（1 つだけ・2026-10-08）。自分の言葉が主役: 問いのすぐ下に「自分の言葉で答える」。
          答えの候補のチップはその下に枠だけで控えめに（押すと入力欄に入る・そのまま送っても直してもよい＝2026-10-09）。
          逃げ道の「どれも少し違う」「まだ言葉にできない」は別の行（間 12）。脇役の文字ボタンはさらに下（間 16）。 */}
      {interview && !recoLoading && (() => {
        const chips = interviewChips(interview);
        const labels = chips.filter((c) => c.kind === 'start').map((c) => c.label);
        const starts = chips.filter((c) => c.kind === 'start');
        const escapes = chips.filter((c) => c.kind !== 'start');
        const chipBtn = (c) => {
          // 入力欄に入っている書き出しのチップも選んだ形に（同じ言葉が 2 つ並んで見えないように・2026-10-09）
          const on = (c.kind === 'off' && answerOff) || (c.kind === 'start' && choiceSelected(answerText, c.label));
          return (
            <button
              type="button"
              key={`${c.kind}-${c.label}`}
              onClick={() => onAnswerChip(c, labels)}
              aria-pressed={c.kind === 'unsure' ? undefined : on}
              style={{ ...answerChip, ...(on ? answerChipSelected : null) }}
            >
              {withPhraseBreaks(c.label)}
            </button>
          );
        };
        return (
        <div ref={stepCardRef} style={{ ...advisorWizardCard, scrollMarginTop: 'var(--space-4)' }} role="group" aria-label="AI 選書からの問い">
          {/* 読み上げは問いの文だけ（カード全体を読み直さない） */}
          <p ref={questionRef} tabIndex={-1} aria-live="polite" style={{ ...questionText, outline: 'none' }}>{flowGluedEnd(interview.question)}</p>
          <div className="ai-answer-field" style={{ marginTop: 'var(--space-3)' }}>
            <textarea
              ref={answerRef}
              value={answerText}
              onChange={(e) => setAnswerText(e.target.value)}
              placeholder={answerOff ? OFF_PLACEHOLDER : (isLargeText() ? '言葉で答える' : '自分の言葉で答える')}
              rows={1}
              maxLength={LIMITS.advisorAnswer}
              aria-label={answerOff ? OFF_PLACEHOLDER : '自分の言葉で答える'}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter' && (e.shiftKey || e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  answerQuestion(answerText);
                }
              }}
            />
            <button
              type="button"
              className="send-btn"
              onClick={() => answerQuestion(answerText)}
              // 候補をそのまま送ってもよい（2026-10-09）
              disabled={!answerText.trim() || interviewLoading}
              aria-label="答える"
              title="答える"
            >
              <IcSend size={20} strokeWidth={2.25} aria-hidden="true" />
            </button>
          </div>
          {starts.length > 0 && (
            <div role="group" aria-label="答えの候補（いくつでも選べます）" style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
              {starts.map(chipBtn)}
            </div>
          )}
          <div role="group" aria-label="うまく答えられないとき" style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)', marginTop: 'var(--space-3)' }}>
            {escapes.map(chipBtn)}
          </div>
          {/* 脇役の 2 つ（--text-2 の文字ボタン・カードで栗色をいちばん強くしない）: 前の問いに戻る／このくらいで探して。 */}
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 'var(--space-2)', marginTop: 'var(--space-4)', marginLeft: 'calc(-1 * var(--space-1))', marginRight: 'calc(-1 * var(--space-1))', marginBottom: 'calc(-1 * var(--space-3))' }}>
            <button type="button" onClick={goBackQuestion} style={{ ...quietLink, gap: 'var(--space-1)' }}>
              <IcBack size="1em" aria-hidden="true" style={{ flexShrink: 0 }} />
              {interviewTrail.length === 0 ? '最初の入力に戻る' : '前の問いに戻る'}
            </button>
            <button type="button" onClick={searchNow} style={quietLink}>
              このくらいで探して
            </button>
          </div>
        </div>
        );
      })()}

      {/* 確かめる一歩: 「あなたの悩みを、こう受け取りました」→ 合っている／少し違う（直す）。
          直すときは、まとめのすぐ下に「違うところを、自分の言葉で」（カードの中）。 */}
      {(summaryStep || (showThread && confirmed?.summary)) && (() => {
        const text = summaryStep?.summary || confirmed?.summary || '';
        const asking = !!summaryStep && !recoLoading;
        return (
          <div ref={summaryStep ? stepCardRef : undefined} style={{ ...advisorWizardCard, scrollMarginTop: 'var(--space-4)' }} role="group" aria-label="受け取った悩み" aria-live="polite">
            <p style={{ ...fieldLabel, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks('あなたの悩みを、こう受け取りました')}</p>
            {/* 受け取った悩みは、聞き取りの問いと同じ見た目（17/600・2026-10-10 ui-critic「確かめる一歩だけ明朝 18 で大きかった」）。 */}
            {/* 長い文なので太さは 400（全部 600 だと重く読みにくかった・2026-10-10 ui-critic）。 */}
            <SummaryText text={text} />
            {/* 命に関わる言葉があるときは、まとめのすぐ後に相談窓口（15/--text・外部リンク 44）。 */}
            {showCare && careNote}
            {/* 読む本の難しさ（2026-11-17・lib/readerLevel.js）: おまかせ＝読了の冊数から。選んだら端末に覚える。
                見出しは設問の格（15/600・カードの題 12 と分ける）→ 8 → 選ぶためのチップ（Chip size="select"・44）を等分
                （文字が大きいときは 2 つずつ 2 段＝rootTextLarge）→ 8 → 13/--text-2 の案内（チップと同じ言葉）→ 16。 */}
            {asking && !correcting && (
              <div style={{ marginTop: 'var(--space-4)' }}>
                <p id="advisor-level-label" style={{ margin: 0, fontSize: 'var(--text-sub)', fontWeight: 600, color: 'var(--text)' }}>読む本の難しさ</p>
                {/* 1 つを選ぶので、ほかの画面と同じ溝と面（segTrack・2026-11-18 ui-critic「選び方が画面ごとに違う」）。 */}
                <div role="radiogroup" aria-labelledby="advisor-level-label" aria-describedby="advisor-level-note" style={{ ...segTrack, display: 'grid', gridTemplateColumns: segTwoRows() ? 'repeat(2, 1fr)' : 'repeat(4, 1fr)', marginTop: 'var(--space-2)' }}>
                  {LEVEL_PREFS.map((v) => (
                    <button key={v} type="button" role="radio" aria-checked={levelPref === v} onClick={() => chooseLevel(v)} style={segOption(levelPref === v)}>
                      {LEVEL_PREF_LABELS[v]}
                    </button>
                  ))}
                </div>
                <p id="advisor-level-note" style={{ margin: 'var(--space-2) 0 0', fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                  {withPhraseBreaks(levelNote(readerLevel(books || [], levelPref)))}
                </p>
              </div>
            )}

            {/* 本の選び方（2026-11-19・lib/bookTaste.js）: ふだんは畳んだ 1 行（多くの回はおまかせのまま＝主ボタンを悩みのまとめから離さない・ui-critic）。
                開くと難しさと同じ形（溝と面 → 8 → 13/--text-2 の案内）。おまかせ以外を選んだら開いたまま。直している間も選べる。 */}
            {/* 本の選び方（2026-11-19・lib/bookTaste.js）: ふだんは畳んだ 1 行（tastePicker）。直している間は欄の下に出す。 */}
            {asking && !correcting && tastePicker()}
            {asking && !correcting && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', marginTop: 'var(--space-6)' }}>
                {/* 決める段の前は 24（設定の段の中 16 より広く・DESIGN §1） */}
                {/* 危機の言葉があるときは「合っている」を塗りの主ボタンにしない（本を急がせない） */}
                {/* 押すと本を探し始める（トークンを使う）ので、次に起きることも名前に（2026-12-17 オーナー承認・操作テスト
                    「確かめるだけのつもりで押してしまう」）。 */}
                <button type="button" onClick={confirmSummary} style={showCare ? uiBtnGhost : uiBtnPrimary}>合っている・本を探す</button>
                <button type="button" onClick={startCorrect} style={uiBtnGhost}>少し違う（直す）</button>
              </div>
            )}
            {asking && correcting && (
              <div className="ai-answer-field" style={{ marginTop: 'var(--space-4)' }}>
                <textarea
                  ref={answerRef}
                  value={correctionText}
                  onChange={(e) => setCorrectionText(e.target.value)}
                  placeholder="違うところを、自分の言葉で"
                  rows={1}
                  maxLength={LIMITS.advisorAnswer}
                  aria-label="違うところを、自分の言葉で"
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === 'Enter' && (e.shiftKey || e.metaKey || e.ctrlKey)) {
                      e.preventDefault();
                      submitCorrection();
                    }
                  }}
                />
                <button
                  type="button"
                  className="send-btn"
                  onClick={submitCorrection}
                  disabled={!correctionText.trim()}
                  aria-label="直して探す"
                  title="直して探す"
                >
                  <IcSend size={20} strokeWidth={2.25} aria-hidden="true" />
                </button>
              </div>
            )}
            {/* 本の選び方（2026-11-19・lib/bookTaste.js）: ふだんは畳んだ 1 行（多くの回はおまかせのまま＝主ボタンを悩みのまとめから離さない・ui-critic）。
                開くと難しさと同じ形（溝と面 → 8 → 13/--text-2 の案内）。おまかせ以外を選んだら開いたまま。直している間も選べる。 */}
            {asking && correcting && tastePicker()}
            {asking && (
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 'var(--space-2)', marginTop: 'var(--space-4)', marginLeft: 'calc(-1 * var(--space-1))' }}>
                <button type="button" onClick={goBackQuestion} style={{ ...quietLink, gap: 'var(--space-1)' }}>
                  <IcBack size="1em" aria-hidden="true" style={{ flexShrink: 0 }} />
                  {!summaryStep?.from && interviewTrail.length === 0 ? '最初の入力に戻る' : '前の問いに戻る'}
                </button>
                {correcting && (
                  <button type="button" onClick={() => { setCorrecting(false); setCorrectionText(''); }} style={quietLink}>
                    直すのをやめる
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })()}
      {/* 直した言葉（本人の言葉＝右の吹き出し）。本はこちらを優先して選ぶ。 */}
      {showThread && confirmed?.correction && (
        <div style={{ display: 'flex', justifyContent: 'flex-end' }} role="article" aria-label="あなたの直し">
          <TightBubble text={confirmed.correction} className="text-pretty" style={userBubble}>{withBulletLines(confirmed.correction)}</TightBubble>
        </div>
      )}

      {/* 命に関わる言葉が書かれたとき（確かめるカードが無い間・おすすめのあと）も、同じ相談窓口の案内を流れの下に。 */}
      {showCare && !(summaryStep || (showThread && confirmed?.summary)) && careNote}

      {/* 推薦生成中のローディング */}
      {recoLoading && (
        <div style={advisorWizardCard} aria-live="polite">
          <div className="ai-thinking">
            <span className="ai-thinking-dot" aria-hidden="true" />
            <span>あなたに合う本を選んでいます…</span>
          </div>
          {recoStream ? (
            // 生成中の前置き文をライブ表示（動く文字＝進行が見える）。カードは完了時に出る。
            // 完成後の前置きと同じ見た目（15/--text-2）にして、出来上がった瞬間に文字が跳ねないようにする。
            <p style={{ ...introText, margin: 'var(--space-2) 0 0', whiteSpace: 'pre-wrap' }}>
              {cleanProseTitles(recoStream)}
              <span className="streaming-cursor" aria-hidden="true" />
            </p>
          ) : (
            <div className="ai-skeleton" aria-label="本を選んでいます" style={{ marginTop: 'var(--space-2)' }}>
              <div className="ai-skeleton-line" style={{ width: '90%' }} />
              <div className="ai-skeleton-line" style={{ width: '76%' }} />
              <div className="ai-skeleton-line" style={{ width: '58%' }} />
            </div>
          )}
          {slowWait && !recoStream && (
            // 形の下に足す（骨組みは動かさない）。文ごとのまとまりで折り返す（相談と同じ）。
            <p style={{ margin: 'var(--space-2) 0 0', fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
              <span style={{ display: 'inline-block' }}>時間がかかっています。</span><span style={{ display: 'inline-block' }}>もう少しお待ちください。</span>
            </p>
          )}
        </div>
      )}
      {/* ⏹ やめる（カードの下の控えめな文字ボタン・送る前の画面に戻す）。離れて戻ってきた待ちにも出す（止め具は advisorPendingJob から・2026-11-26）。 */}
      {recoLoading && waitBackRef.current?.kind === 'reco' && (
        <button type="button" onClick={stopWaiting} style={{ ...uiBtnLinkQuiet, alignSelf: 'flex-start', marginTop: 'calc(-1 * var(--space-2))', marginLeft: 'calc(-1 * var(--space-1))' }}>やめる</button>
      )}

      {/* 推薦生成エラー（リトライ可能） */}
      {/* 予算切れが分かっている間は、書き始める前から案内を出す（長い悩みを書いてから止めない・2026-11-26 点検）。 */}
      {((recoError && recoNotice) || (freeMode && poolOut)) && !recoLoading && (
        ((freeMode && poolOut) || /^今月の無料の AI/.test(recoError)) ? (
          // 🧯 無料の AI の全体の予算が今月は尽きた（本人のトークンは残っている・2026-11-26 ui-critic）: 理由と戻る日、
          //   そして AI を使わずにできる次の一歩（相談でメモから探す・書名で探して本を足す）。プランはすすめない。
          <PoolOutCard>
            {onConsult && (
              <button type="button" onClick={() => onConsult(concern || lastUserQuery || '')} style={uiBtnLink}>相談で、メモから探す</button>
            )}
            {onSearchBook && (
              <button type="button" onClick={() => onSearchBook('', null)} style={uiBtnLinkQuiet}>書名で探す</button>
            )}
          </PoolOutCard>
        ) : /^(今月のトークン|無料期間のトークン)/.test(recoError) ? (
          // 🪙➕ トークンを使い切った案内は相談と同じカード（題 → 戻る日 → カードの中に「トークンを追加」→ 解約の期限・
          //   components/TokensOutCard.jsx・2026-10-04）。追加できない人（無料プラン等）はボタンを出さない。
          <TokensOutCard
            plan={plan}
            trialEndLabel={plan === 'trial' ? monthDayLabelJa(trialEndsAt) : ''}
            cancelLine={plan === 'trial' ? trialCancelShortLine(trialEndsAt) : ''}
            tokenAllowance={tokenAllowance}
            onAdd={canBuyTokens ? openTokenSheet : null}
            onUsage={() => setUsageOpen(true)}
          />
        ) : (
          <p role="status" style={{ ...uiCard, margin: 0, fontSize: 'var(--text-sub)', lineHeight: 1.6, color: 'var(--text)', whiteSpace: 'pre-wrap', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
            {keepDateTogether(recoError)}
          </p>
        )
      )}
      {recoError && !recoLoading && !recoNotice && (
        // 失敗の文は 1 つの言い方にそろえる（題＋次にすること・内部の文言を見せない・2026-09-29）。
        <ErrorMessage
          icon={null}
          title="本を探せませんでした"
          description="AI からの返事が届きませんでした。つながりを確かめて「もう一度」を押してください。"
          actions={[{
            label: 'もう一度',
            // 同じ相談・同じ答えで送り直す（控えが無いときだけ最初から）。
            onClick: () => {
              const a = lastRecoArgsRef.current;
              if (a) generateRecommendations(a.userMsg, a.sourceQuery);
              else resetToConcern();
            },
            // ほかの画面の「もう一度」（メモの読み込みの失敗など）と同じ副ボタン（2026-09-30）。
            variant: 'secondary',
            // ErrorMessage の「もう一度」はアイコンを付けない（ほかの画面と同じ・DESIGN §5・2026-09-30）。
          }]}
        />
      )}

      {/* Messages — ユーザーは右寄せの --fill 吹き出し、AI は読むカード（相談と同じ）。 */}
      {messages.map((m, i) => {
        const body = m.streaming && !m.text ? (
          // 空の assistant 吹き出し (= 最初の delta 到達前) は skeleton で待ち時間を埋める。
          <div className="ai-skeleton" aria-label="本を選んでいます">
            <div className="ai-skeleton-line" style={{ width: '88%' }} />
            <div className="ai-skeleton-line" style={{ width: '74%' }} />
            <div className="ai-skeleton-line" style={{ width: '62%' }} />
          </div>
        ) : (
          <>
            {m.text}
            {m.streaming && m.text && <span className="streaming-cursor" aria-hidden="true" />}
          </>
        );
        return m.role === 'user' ? (
          <div key={i} style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <TightBubble text={m.text} className="text-pretty" style={userBubble}>{withBulletLines(m.text)}</TightBubble>
          </div>
        ) : m.streaming ? (
          <div key={i} style={{ ...cardStyle, ...readText, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
            {body}
          </div>
        ) : (() => {
          // 完成した AI の文章は Markdown（見出し・箇条書き）として描画（生の ## を出さない）。
          // 書名は確かめた本・本棚の本だけ残す（消して空になったら、もう一度送る案内に替える）。
          const shown = cleanProseTitles(m.text);
          return <MarkdownSections key={i} text={shown || '確認できない本が含まれていたので、表示していません。もう一度送ってください。'} />;
        })();
      })}

      {/* 確かめ終わって、出せるカードが 1 枚も無いとき（どの本も 1 冊と確かめられなかった・2026-10-04 ui-critic）:
          前置き・カード・読む順番の代わりに ErrorMessage だけ（「もう一度」で同じ相談を送り直す）。 */}
      {/* 行き止まりにしない（2026-10-04 ui-critic）: どの書名も実在しないと分かったときは、同じ相談を送り直しても
          同じなので「別の条件で探す」を主に。確かめられなかった（通信など）ときは「もう一度」＋文字の「別の条件で探す」。 */}
      {recoEmpty && !recoLoading && (recommendations.emptyReason === 'none' ? (
        <ErrorMessage
          icon={null}
          title="実在する本が見つかりませんでした"
          description="条件を変えて、もう一度探してください。"
          actions={[{ label: '別の条件で探す', onClick: resetToConcern, variant: 'primary' }]}
        />
      ) : (
        <ErrorMessage
          icon={null}
          title="本を確かめられませんでした"
          description="書店の答えが届きませんでした。"
          actions={[
            {
              label: 'もう一度',
              onClick: () => {
                const a = lastRecoArgsRef.current;
                if (a) generateRecommendations(a.userMsg, a.sourceQuery);
                else resetToConcern();
              },
              variant: 'secondary',
            },
            { label: '別の条件で探す', onClick: resetToConcern, variant: 'ghost' },
          ]}
        />
      ))}

      {/* Recommendations — 1 冊 1 カード（理由つき） */}
      {recommendations && !recoEmpty && (
        // 3 つのまとまり（前置き＋本のカード → 読む順番 → 注記＋やり直し）。中は 12・間は 24（DESIGN §1）。
        <div ref={recoBlockRef} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)', animation: 'fadeIn .3s', scrollMarginTop: 'var(--space-2)' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          {/* 前置き（「## 👋 はじめに」）は、本のカードより控えめな 1 段落（15/--text-2・カードも見出しも付けない）。
              見出し行と、末尾の空見出し「## 📚 おすすめの本」（本のカードと重複）は落とす。 */}
          {/* 何をもとに選ばれたかが見える 1 行（13/--text-2）。確かめた悩みがあれば「受け取った悩み」＋直し（2026-10-08）、
              無ければ答えを「・」でつなぐ（2026-09-29）。 */}
          {confirmed?.summary || confirmed?.correction ? (
            <div>
              <p style={fieldLabel}>{confirmed.correction ? 'あなたの言葉' : '受け取った悩み'}</p>
              {/* 2 行まで（本のカードを上げる）。押すと全文（指の端末では title が出ない・2026-11-26 全体の UX 監査）。
                  直したときは本人の直しだけ（まとめは「少し違う」と言われたので並べない・本人の言葉が主役） */}
              <ClampedLine text={confirmed.correction || confirmed.summary || ''} />
              {/* 本の選び方を選んだ回は、何で選んだかを同じまとまりに 1 行（データの 1 行・13/--text-2・2026-11-19） */}
              {recoTaste !== 'auto' && (
                <p style={{ fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, margin: 'var(--space-1) 0 0' }}>{tasteResultLine(recoTaste)}</p>
              )}
            </div>
          ) : spokenAnswers(interviewAnswers).length > 0 && (
            <p style={{ fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, margin: 0, overflowWrap: 'anywhere' }}>
              {spokenAnswers(interviewAnswers).map((x) => x.a).join('・')}
            </p>
          )}
          {recommendations.before && (() => {
            const intro = introTextOf(cleanProseTitles(recommendations.before));
            return intro ? <p style={{ ...introText, wordBreak: 'normal', lineBreak: 'strict', textWrap: 'pretty', overflowWrap: 'anywhere' }}>{intro}</p> : null; /* AI の文は文節で止めず流す（2026-11-11） */
          })()}
          {recommendations.items.map((rec, i) => {
            const added = addedTitles.has(rec.title);
            return (
              <div key={i} style={{ ...cardStyle, overflow: 'hidden' }}>
                {/* 文字が大きい設定では書名を表紙の下に全幅で（本の詳細の見出しと同じ・「プロフェッショナ／ル」と語の途中で割れていた・2026-12-02 ui-critic） */}
                <div style={recHeadStyle(isLargeText())}>
                  {/* 実在検証で先読みした表紙（あれば）。本の表紙は本の形として角丸 4。 */}
                  {/* 表紙が無い・読めない本も書名入りの色面（SPEC「表紙は書名入りの色面で代用」・頭の形を骨組みとそろえる・2026-12-02 ui-critic） */}
                  <RecCover title={rec.title} cover={rec.cover} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {/* 「1 冊目」は外した（カードの並びは読む順番ではない＝番号は飾りになる・2026-11-18 ui-critic） */}
                    <p style={{ fontSize: 'var(--text-heading)', fontWeight: 600, color: 'var(--text)', lineHeight: 1.3, margin: 0, overflowWrap: 'anywhere', wordBreak: 'keep-all', lineBreak: 'strict' }}>{/* 『 はぶら下げず字の幅を半分に（halt）＝著者の左端とそろう（約 10pt 左に出ていた・2026-11-18 ui-critic） */}<span style={{ fontFeatureSettings: '"halt"' }}>『</span>{/* 閉じかっこは書名の最後の文節と同じ塊に（「…マネジャー／』」と 』 だけ行の頭に出ていた・2026-12-02 ui-critic） */}{(longestPhraseLength(rec.title, { scriptBreaks: true }) >= 11 ? <span style={{ wordBreak: 'normal', lineBreak: 'strict' }}>{`${rec.title}』`}</span> : withPhraseBreaks(`${rec.title}\u2060』`, { scriptBreaks: true }))}</p>
                    {rec.author && (
                      <p style={{ fontSize: 'var(--text-meta)', color: 'var(--text-2)', margin: 'var(--space-1) 0 0' }}>{rec.author}</p>
                    )}
                  </div>
                </div>
                {rec.why && (
                  <div style={{ marginTop: 'var(--space-3)' }}>
                    <p style={fieldLabel}>なぜあなたに</p>
                    {/* 短い段落なので文節で折り返す（「とあ／りました」と語の途中で割れていた・2026-11-25 点検） */}
                    <p style={{ ...readText, margin: 'var(--space-1) 0 0', wordBreak: 'keep-all', lineBreak: 'strict', textWrap: 'pretty', overflowWrap: 'anywhere' }}>{withPhraseBreaks(rec.why)}</p>
                  </div>
                )}
                {rec.core && (
                  <div style={{ marginTop: 'var(--space-3)' }}>
                    <p style={fieldLabel}>この本の核心</p>
                    <p style={{ ...fieldText, wordBreak: 'keep-all', lineBreak: 'strict', textWrap: 'pretty', overflowWrap: 'anywhere' }}>{withPhraseBreaks(rec.core)}</p>
                  </div>
                )}
                {/* 章番号・ページを書いた注目ポイントは出さない（AI は目次を持っていない＝推測・lib/advisorRecs.js の focusText） */}
                {focusText(rec.focus) && (
                  <div style={{ marginTop: 'var(--space-3)' }}>
                    <p style={fieldLabel}>注目ポイント</p>
                    <p style={{ ...fieldText, wordBreak: 'keep-all', lineBreak: 'strict', textWrap: 'pretty', overflowWrap: 'anywhere' }}>{withPhraseBreaks(focusText(rec.focus))}</p>
                  </div>
                )}
                {rec.duration && (
                  <div style={{ marginTop: 'var(--space-3)' }}>
                    <p style={fieldLabel}>目安</p>
                    <p style={{ ...fieldText, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks(spaceDurationUnits(rec.duration))}</p>
                  </div>
                )}
                <div ref={(el) => { if (el) addRowRefs.current[rec.title] = el; else delete addRowRefs.current[rec.title]; }} style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 'var(--space-2)', marginTop: 'var(--space-4)' }}>
                  {(added || findDuplicateBook(books || [], rec)) ? ((() => {
                    // 追加した本・もう本棚にある本は、押す前の「読みたいに追加」と同じ箱（高さ 48・全幅）のまま
                    // 「✓ 追加済み・開く」に替える（行の高さが変わらない・トーストを見逃してもここから本の詳細へ）。
                    const shelfBook = onOpenBook ? findDuplicateBook(books || [], rec) : null;
                    const label = added ? '追加済み' : '本棚にあります';
                    const check = <IcCheck size="1.2em" aria-hidden="true" style={{ color: 'var(--success)', flexShrink: 0 }} />;
                    return shelfBook ? (
                      <button type="button" onClick={(e) => { e.stopPropagation(); onOpenBook(shelfBook); }}
                        aria-label={`『${rec.title}』は${label === '追加済み' ? '追加済みです' : '本棚にあります'}。開く`}
                        style={{ ...uiBtnGhost, touchAction: 'manipulation' }}>
                        {check}{label}・開く
                      </button>
                    ) : (
                      <p role="status" style={{ ...uiBtnGhostOff, margin: 0, cursor: 'default', color: 'var(--text-2)' }}>
                        {check}{label}
                      </p>
                    );
                  })()
                  ) : checkingTitles.has(rec.title) ? (
                    // 同じ本かを確かめている間（確認で追加するまでは「追加済み」にしない）。薄くせず文言で示す。
                    <button type="button" disabled aria-busy="true" style={{ ...uiBtnGhostOff, touchAction: 'manipulation' }}>
                      確認中…
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleClickAdd(rec);
                      }}
                      // カードの主役の操作なので全幅の副ボタン（48・17/600）。下の「別の条件で探す」より強く見せる。
                      style={{ ...uiBtnGhost, touchAction: 'manipulation' }}
                    >
                      <IcPlus size="1.2em" aria-hidden="true" />読みたいに追加
                    </button>
                  )}
                  {/* Amazon + 楽天 の両方（統一）は控えめな文字リンク。開示は推薦の最後にまとめて 1 回 */}
                  <AdvisorStoreLinks book={rec} share />
                </div>
              </div>
            );
          })}
          {/* 2 冊を混ぜたカードを確かめている間は、カード 1 枚ぶんの骨組みで場所を取っておく
              （確かめ終わって 1 冊のカードが後から入っても、下の文が押し下がらない・2026-10-04 ui-critic）。 */}
          <p role="status" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', margin: 0 }}>{mixedPending ? '本が実在するか確かめています' : ''}</p>
          {mixedPending && (
            <div aria-hidden="true" style={cardStyle}>
              {/* 本物のカードと同じ組み（頭・なぜあなたに 2 行・核心 2 行・目安・追加・店のリンク）に字を透明にして骨組みの地を敷く
                  ＝文字を大きくしても本物と同じ高さ（2026-12-02 ui-critic） */}
              <div style={recHeadStyle(isLargeText())}>
                <SkeletonBlock width={52} height={74} radius="var(--radius-cover)" style={{ flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: 'var(--text-heading)', fontWeight: 600, lineHeight: 1.3, margin: 0 }}><span className="skeleton" style={ghostText}>『書名を確かめています』</span></p>
                  <p style={{ fontSize: 'var(--text-meta)', margin: 'var(--space-1) 0 0' }}><span className="skeleton" style={ghostText}>著者の名前</span></p>
                </div>
              </div>
              <div style={{ marginTop: 'var(--space-3)' }}>
                <p style={fieldLabel}><span className="skeleton" style={ghostText}>なぜあなたに</span></p>
                <p style={{ ...readText, margin: 'var(--space-1) 0 0' }}>{['あなたの悩みに合う考え方が、', '次の一歩の手がかりになります。'].map((t) => <span key={t} style={{ display: 'block' }}><span className="skeleton" style={ghostText}>{t}</span></span>)}</p>
              </div>
              <div style={{ marginTop: 'var(--space-3)' }}>
                <p style={fieldLabel}><span className="skeleton" style={ghostText}>この本の核心</span></p>
                <p style={fieldText}>{['この本がいちばん伝えたいことを', '短くまとめます。'].map((t) => <span key={t} style={{ display: 'block' }}><span className="skeleton" style={ghostText}>{t}</span></span>)}</p>
              </div>
              <div style={{ marginTop: 'var(--space-3)' }}>
                <p style={fieldLabel}><span className="skeleton" style={ghostText}>目安</span></p>
                <p style={fieldText}><span className="skeleton" style={ghostText}>2 週間で読了</span></p>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', marginTop: 'var(--space-4)' }}>
                <SkeletonBlock width="100%" height="var(--btn-h)" radius="var(--radius)" />
                <div style={{ minHeight: 'var(--tap-min)', display: 'flex', alignItems: 'center', marginBottom: 'calc(-1 * var(--space-3))' }}><SkeletonBlock width="40%" height="var(--text-sub)" /></div>
              </div>
            </div>
          )}
        </div>
          {/* 「## 📋 読む順番」等は Markdown（表・見出し・箇条書き）として描画。励ましだけの「まとめ」は出さない。 */}
          {/* 書名は実在を確かめたカードの本・本棚の本だけ（検証が終わるまでは出さない＝架空の書名を一瞬でも見せない）。 */}
          {recommendations.checked !== false && (() => {
            const after = cleanProseTitles(dropSummarySection(recommendations.after));
            return after ? <MarkdownSections text={after} /> : null;
          })()}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <p style={{ fontSize: 'var(--text-meta)', fontWeight: 400, color: 'var(--text-3)', lineHeight: 1.5, margin: 0, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
            {withPhraseBreaks(STORE_DISCLOSURE_TEXT)}
          </p>
          {/* やり直しは脇役＝文字ボタン（本のカードの「読みたいに追加」より弱く）。文字の左端を注記にそろえる。 */}
          <button type="button" onClick={resetToConcern} style={{ ...uiBtnLink, gap: 'var(--space-1)', alignSelf: 'flex-start', marginLeft: 'calc(-1 * var(--space-1))' }}>
            <IcRetry size="1.1em" aria-hidden="true" />
            別の条件で探す
          </button>
          {canReflect && (
            <button type="button" onClick={openReflect} style={{ ...uiBtnLinkQuiet, alignSelf: 'flex-start', marginLeft: 'calc(-1 * var(--space-1))', marginTop: 'calc(-1 * var(--space-3))' }}>
              この AI 選書からロードマップを見直す
            </button>
          )}
        </div>
        </div>
      )}

      {reflectSource && (
        <RoadmapReflectSheet source={reflectSource} books={books} onClose={() => setReflectSource(null)} onOpenRoadmap={(h) => onOpenGoals?.({ view: 'roadmap', horizon: h })} />
      )}
      <div ref={messagesEndRef} />
      </div>
      </div>{/* /chat-scroll */}

      {/* Input — flex column の末尾に置かれ、親 (.ai-page) の 100dvh 構造で
          自動的にキーボード直上 / BottomNav 直上に張り付く (LINE 風)。 */}
      {showConcernInput && (() => {
        // トークンを使い切った間は、送っても同じ案内に戻るだけなので送れない形にする（相談と同じ）。
        // 「今月の無料の AI は…」＝無料の AI の全体の予算が尽きた（来月 1 日に戻る）も同じく入力を閉じる（2026-11-26 点検）。
        const poolBlocked = freeMode && poolOut;
        const tokensOut = poolBlocked || !!(recoError && recoNotice && /^(今月のトークン|無料期間のトークン|今月の無料の AI)/.test(recoError));
        const monthOut = poolBlocked || (tokensOut && /^今月の(トークン|無料の AI)/.test(recoError));
        return (
        // 1 回の目安と残りは、入力欄と送るボタンの上の行に（折り返して全幅・相談と同じ位置）。
        // 無料プランは、書く前に「プランの機能」だと分かるように 1 行（書いて送ってから断らない・2026-09-30）。
        //   7 日間無料はここではすすめない（押したときの有料プランの画面で案内する＝GLOSSARY）。
        <div className="ai-input-area" style={showCostLine && !tokensOut ? { flexWrap: 'wrap' } : undefined}>
          {/* 残りの行は入力欄の上（相談のチップの上の 1 行と同じ位置・13・2026-10-09 ui-critic）。
              言い方は相談の上の行と同じ（2026-11-23）。押すと「トークンの使い方」（残りが枠の 20% 以下は --warning）。 */}
          {showCostLine && !tokensOut && (
            <button
              type="button"
              onClick={() => setUsageOpen(true)}
              aria-label={`トークンの使い方を開く（${plan === 'trial' ? '無料期間' : '今月'}の残り ${fmtTokens(tokensRemaining)} トークン）`}
              style={{
                flexBasis: '100%', display: 'block', textAlign: 'left',
                background: 'transparent', border: 'none', fontFamily: 'inherit', cursor: 'pointer',
                padding: 'var(--space-2) var(--space-2) var(--space-2) 0', margin: 'calc(-1 * var(--space-2)) 0',
                minHeight: 'var(--tap-min)', fontSize: 'var(--text-meta)', lineHeight: 1.5, fontVariantNumeric: 'tabular-nums',
                color: tokensLow ? 'var(--warning)' : 'var(--text-2)',
              }}
            >
              {showFreeTokenCount(tokenTotal) && (
                <span style={{ display: 'block', whiteSpace: 'nowrap' }}>{plan === 'trial' ? '無料期間' : '今月'}の残り {fmtTokens(tokensRemaining)}{purchasedTokens > 0 ? <> ＋追加 {fmtTokens(purchasedTokens)}</> : null} トークン</span>
              )}
              <span style={{ display: 'block' }}>
                {/* 選書は 1 回 約 20 トークン（相談の答えの約 7 倍）なので、相談の「AI の答え」ではなく選書の回数で言う（2026-11-25 ui-critic）。 */}
                <span style={{ whiteSpace: 'nowrap' }}>{`本を探すのは${plan !== 'trial' && !showFreeTokenCount(tokenTotal) ? '今月' : ''}`}</span><wbr />
                <span style={{ whiteSpace: 'nowrap' }}>{`あと${remainingAdvisorLabel(tokenTotal)}`}<ChevronRight size="1.2em" aria-hidden="true" style={{ verticalAlign: '-0.25em', marginLeft: '0.15em' }} /></span>
              </span>
              {/* 無料プランは相談と同じトークン: 探す前に、相談の答えがどれだけ減るかを 1 行（2026-11-26 オーナー判断・模擬の利用者の声
                  「1 回探すと、その月の相談がほぼ無くなるのを後で知った」）。 */}
              {freeMode && advisorImpact && (
                <span style={{ display: 'block' }}>
                  <span style={{ whiteSpace: 'nowrap' }}>探すと、相談の答えは</span><wbr />
                  <span style={{ whiteSpace: 'nowrap' }}>{`${advisorImpact.before} → ${advisorImpact.after}`}</span>
                </span>
              )}
            </button>
          )}
          <textarea
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            // 7 日間無料で使い切ったときも、いつからまた探せるかを日付で（相談の「◯月◯日から相談できます」と同じ・2026-10-04）。
            placeholder={tokensOut ? (monthOut ? `${nextResetLabelJa()}から探せます` : (monthDayLabelJa(trialEndsAt) ? `${monthDayLabelJa(trialEndsAt)}から探せます` : 'トークンを使い切りました')) : (rootTextLarge() ? ADVISOR_PLACEHOLDER_SHORT : ADVISOR_PLACEHOLDER)}
            rows={1}
            disabled={interviewLoading || tokensOut}
            data-stopped={tokensOut ? '' : undefined}
            maxLength={LIMITS.aiQuestion}
            aria-label="AI 選書への相談内容"
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter" && (e.shiftKey || e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                startInterview(input);
              }
            }}
          />
          <button
            type="button"
            className="send-btn"
            onClick={() => startInterview(input)}
            disabled={!input.trim() || interviewLoading || tokensOut}
            aria-label={interviewLoading ? '準備中' : '本を探す'}
            title={interviewLoading ? '準備中…' : '本を探す'}
          >
            {interviewLoading ? (
              <span aria-hidden="true">…</span>
            ) : (
              <IcSend size={20} strokeWidth={2.25} aria-hidden="true" />
            )}
          </button>
        </div>
        );
      })()}
      {confirmAddModal}
      {usageOpen && (
        <TokenUsageSheet
          from="advisor"
          onClose={() => setUsageOpen(false)}
          onAdd={() => { setUsageOpen(false); openTokenSheet(); }}
          onPlans={(reason) => { setUsageOpen(false); requestPaywall(reason); }}
        />
      )}
    </div>
  );
}
