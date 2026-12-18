// 🛡️ AccountSettings — Modal opened from the header settings menu.
//
// Two destructive / sensitive operations:
//   1. データをダウンロード — exports books / memos / tags / actions /
//      chat history (CSV) or memos (Markdown). Photo paths only (signed URLs are
//      time-limited and would expire by the time the user opens the export).
//   2. アカウント削除 — wipes all user-owned rows + Storage photos, then
//      writes an account_deletion_requests row that the admin must process to
//      delete the auth.users entry (service_role required for that final step).
//
// 見た目は DESIGN.md のトークンのみ（iOS「設定」風: グループ見出し＋カード＋44 以上の行）。
// 形は下から上がる全画面のシート（2026-09-27〜。以前の中央のモーダルは、枠・カード・本文の余白が
// 三重になり本文の幅が狭かった）。面は「上に重なるものほど明るく」（DESIGN §4）: 明るい画面は
// シート --bg ＋カード --surface、暗い画面はシート --surface ＋カード --fill。
// 塗りの主ボタンは「その状態で一番大事な 1 つ」だけ（未契約時の購入/入手）。
// 削除の塗りボタン（btnDanger）は退会の最終確定だけに使う。

import { clearDeviceData } from '../lib/deviceData';
import { readingSessions } from '../hooks/useReadingSessions';
import { clearLocalProfile } from '../lib/profile';
import { finishAccountDeletion } from '../lib/deleteAccount';
import { TERMS_URL, PRIVACY_URL, SCT_URL, SITE_URL } from '../lib/legalLinks';
import { Fragment, useEffect, useRef, useState } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { supabase, isSupabaseConfigured, isDemo } from '../lib/supabase';
import { SUPPORT_EMAIL } from '../lib/contact';
import { LIMITS } from '../lib/limits';
import { useAuth } from '../hooks/useAuth';
import { useToast } from './Toast';
import { useConfirm } from './ConfirmDialog';
import { toMessage, isSchemaError } from '../lib/errors';
import ErrorMessage from './ErrorMessage';
import FeedbackForm from './FeedbackForm';
import WhatsNewSheet from './WhatsNewSheet';
import TokenUsageSheet from './TokenUsageSheet';
import McpConnectSheet from './McpConnectSheet';
import { AppPurposeEditSheet, PurposeCheckSheet } from './AppPurposeSheets';
import { useAppPurpose } from '../hooks/useAppPurpose';
import { resetProfileCache } from '../hooks/useProfile';
import { markReleaseSeen, releaseHeading, loadReleaseNotes, BUNDLED_RELEASE_ID } from '../lib/whatsNew';
import { exportUserDataAsCSV, exportMemosAsMarkdown } from '../lib/exportData';
import { forceUpdate as forceAppUpdate } from '../lib/swUpdate';
import { useSubscription } from '../hooks/useSubscription';
import { openBillingPortal, PLAN_LABELS } from '../lib/billing';
import { deleteConfirmTarget, deleteConfirmMatches } from '../lib/deleteConfirm';
import { purchasePlan } from '../lib/iap';
import { isNative, openManageSubscriptions, canRedeemOfferCode, presentOfferCodeSheet, invalidateCustomerInfo, waitForCodeSheetClosed } from '../lib/iap';
import { REFERRAL_ON, REFERRAL_CODE, referralMessage, shareReferral, inviteMessage } from '../lib/referral';
import { isAppStoreLive, storeLinkFor, APP_STORE_URL } from '../lib/appStore';
import { readNotifyKinds, writeNotifyKinds, frequencyFor } from '../lib/notifyKinds';
import { isLocalReminderCapable, getLocalReminderPermission, isLocalReminderOn, enableLocalReminder, disableLocalReminder, rescheduleLocalReminders } from '../lib/localReminder';
import { usePaywall } from '../state/PaywallContext';
import { planNameFor, planPeriodOf, trialRenewalLine, trialCancelNote, trialCancelByTime } from '../lib/trialNudge';
import { FREE_TOKENS } from '../lib/tokens';
import { FREE_OCR_PER_MONTH, remainingAnswersLabel } from '../lib/tokenAmounts';
import { nextResetLabelJa } from '../lib/freeTrial';
import { btnPrimary, btnPrimaryOff, btnGhost, btnGhostOff, btnDanger, btnLink, input as uiInput, srOnly } from '../styles/ui';
import { ChevronRight, Download as IcDownload, ExternalLink, RefreshCw as IcRefresh, Share } from 'lucide-react';
import { useNoteLinks } from '../hooks/useNoteLinks';
import { SkeletonBlock } from './Skeleton';
import { withPhraseBreaks } from './TightBubble';
import { track, EVENTS, isAnalyticsOptedOut, setAnalyticsOptOut } from '../lib/analytics';
import { closeDelayMs, scrollBehavior } from '../lib/motion';
import ToggleSwitch from './ToggleSwitch';
import GuestAccountCard from './GuestAccountCard';
import { isGuestUser } from '../lib/guestAuth';
import { readAiConsent, requestAiConsent, isAiConsentCurrent, AI_CONSENT_CHANGED_EVENT } from '../lib/aiConsent';
import {
  isPushSupported,
  isPushConfigured,
  isStandalonePWA,
  isIOS,
  isSubscribed as isPushSubscribed,
  getPermission as getPushPermission,
  subscribeToPush,
  unsubscribeFromPush,
} from '../lib/push';
import {
  isNativePushCapable,
  isNativePushSubscribed,
  getNativePushPermission,
  subscribeNativePush,
  unsubscribeNativePush,
} from '../lib/nativePush';

// トークンの数は 3 桁ごとに区切る（1,000 など・どの画面でも同じ書き方）。
const fmtTokens = (n) => (n != null && Number.isFinite(Number(n)) ? Number(n).toLocaleString() : String(n ?? ''));

// 下から上がる全画面のシート。上端だけステータスバーぶん空けて、後ろの画面が少し見える（iOS のシート）。
const overlayStyle = {
  position: 'fixed',
  inset: 0,
  zIndex: 'var(--z-popover)',
  background: 'var(--backdrop)',
  WebkitBackdropFilter: 'var(--backdrop-blur)',
  backdropFilter: 'var(--backdrop-blur)',
  display: 'flex',
  alignItems: 'flex-end',
  justifyContent: 'center',
  paddingTop: 'calc(env(safe-area-inset-top, 0px) + var(--space-3))',
  fontFamily: 'var(--font-ui)',
  animation: 'leverage-fade-in .15s ease',
};

// シートの面と中のカードの面は、明暗で重ね方が変わるので CSS 変数で切り替える（下の SHEET_CSS）。
const modalStyle = {
  background: 'var(--settings-sheet-bg)',
  borderTopLeftRadius: 'var(--radius)',
  borderTopRightRadius: 'var(--radius)',
  width: 'min(560px, 100%)',
  height: '100%',
  display: 'flex',
  flexDirection: 'column',
  boxShadow: 'var(--shadow-overlay)',
  overflow: 'hidden',
  animation: 'leverage-sheet-up .25s cubic-bezier(0.2,0.9,0.3,1)',
};

const SHEET_CSS = `
.lvg-settings-sheet { --settings-sheet-bg: var(--bg); --settings-card: var(--surface); }
@media (prefers-color-scheme: dark) {
  :root[data-dark-ready] .lvg-settings-sheet { --settings-sheet-bg: var(--surface); --settings-card: var(--fill); }
}`;

const headerStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--space-2)',
  padding: '0 var(--space-4) var(--space-2)',
  borderBottom: '1px solid var(--separator)',
};

// 右上の「完了」（設定はその場で効くので、閉じる＝完了。DESIGN §5 のシート）。
const doneBtnStyle = {
  background: 'none',
  border: 'none',
  color: 'var(--accent)',
  cursor: 'pointer',
  minWidth: 44,
  minHeight: 44,
  flexShrink: 0,
  fontFamily: 'inherit',
  fontSize: 'var(--text-body)',
  fontWeight: 600,
  // 押せる範囲は 44 のまま、文字の右端を画面の右余白 16 にそろえる（左右に 12 の内側・右へ 12 はみ出す）。
  padding: '0 var(--space-3)',
  marginRight: 'calc(-1 * var(--space-3))',
};

const bodyStyle = {
  padding: 'var(--space-4) var(--space-4) calc(var(--space-8) + env(safe-area-inset-bottom, 0px))',
  overflowY: 'auto',
  flex: 1,
  WebkitOverflowScrolling: 'touch',
  overscrollBehavior: 'contain',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-6)', // グループ間は 24（グループ内 8〜12 より必ず広く）
};

// カード＝行を縦に並べる器。左右 16 の内側余白、上下は各行が持つ。
const groupCardStyle = {
  background: 'var(--settings-card)',
  border: '1px solid var(--separator)',
  borderRadius: 'var(--radius)',
  padding: '0 var(--space-4)',
};

// カード内の行と行の区切り線。
const divider = { borderTop: '1px solid var(--separator)' };

// 行のタイトル（17・400）と、その下の説明（13・--text-2）。
const rowTitleStyle = { fontSize: 'var(--text-body)', fontWeight: 400, color: 'var(--text)', margin: 0, lineHeight: 1.5 };
const rowDescStyle = { fontSize: 'var(--text-meta)', color: 'var(--text-2)', margin: 'var(--space-1) 0 0', lineHeight: 1.5 };
// ボタンを出さず案内だけのときの一行（状態の説明）。
const noteStyle = { fontSize: 'var(--text-meta)', color: 'var(--text-2)', margin: 0, lineHeight: 1.5 };

// 行全体が押せるボタン（iOS「設定」の一覧行）。
const rowButtonStyle = {
  fontSize: 'var(--text-body)', // 右の › を文字の大きさに合わせる（文字最大で小さく見えた・2026-11-18）
  width: '100%',
  minHeight: 44,
  lineHeight: 1.5,
  display: 'flex',
  alignItems: 'center',
  gap: 'var(--space-3)',
  padding: 'var(--space-3) 0',
  background: 'none',
  border: 'none',
  cursor: 'pointer',
  fontFamily: 'inherit',
  textAlign: 'left',
  color: 'var(--text)',
};

// 処理中の行（薄くしない・DESIGN §5「押せないボタン」）。文字を --text-3 にして、押せないことを色で示す。
// 全体の button:disabled{opacity:.4} を打ち消すため opacity: 1 を明示する。
const rowButtonBusy = { ...rowButtonStyle, color: 'var(--text-3)', cursor: 'default', opacity: 1 };

// 文章＋ボタンのまとまり（プラン・初期化・退会など）。
const blockStyle = { padding: 'var(--space-3) 0', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' };

// 破壊的操作の副ボタン（枠線＋エラー色の文字）。塗りの btnDanger は最終確定だけ。
const btnDestructiveGhost = { ...btnGhost, color: 'var(--error)' };

// グループ見出し（12・600・--text-2）。直下のカードと結びつけるため下は 8 だけ空ける。
const groupLabelStyle = {
  fontSize: 'var(--text-caption)',
  fontWeight: 600,
  color: 'var(--text-2)',
  margin: '0 0 var(--space-2) var(--space-4)',
  lineHeight: 1.3,
};

function Group({ label, ariaLabel, children }) {
  return (
    <section aria-label={ariaLabel || label}>
      {label && <h3 style={groupLabelStyle}>{label}</h3>}
      <div style={groupCardStyle}>{children}</div>
    </section>
  );
}

// 設定行: 左にタイトル＋説明、右にスイッチ（or 任意のコントロール）。
// iOS「設定」アプリと同じ並びで、トグル系の設定はこれで統一する。
function SettingRow({ title, desc, extra, control, style }) {
  // タイトルとスイッチを 1 行に並べ、説明は下に全幅で置く（iOS「設定」の脚注と同じ）。
  return (
    <div style={{ padding: 'var(--space-3) 0', ...style }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minHeight: 44 }}>
        <p style={{ ...rowTitleStyle, flex: 1, minWidth: 0 }}>{title}</p>
        {control}
      </div>
      {/* 説明は文節の切れ目でだけ折り返す（「期限／の日」「でき／ます」と語の途中で切らない・2026-10-04）。 */}
      {desc && <p style={{ ...rowDescStyle, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{typeof desc === 'string' ? withPhraseBreaks(desc) : desc}</p>}
      {extra && <p style={{ ...rowDescStyle, marginTop: 'var(--space-2)', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{typeof extra === 'string' ? withPhraseBreaks(extra) : extra}</p>}
    </div>
  );
}

// 値を右に出すだけの行（状態・次回更新など）。
// sub: 値の下に小さく 1 行（無料プランの「M月1日に 30 トークンに戻ります」など）。
// onClick: 行全体を押せる（右に ›・トークンの残りの行＝トークンの使い方を開く・2026-10-11）。ariaLabel はそのときの読み上げ。
// 値の文字を、割ってはいけない塊（「2027年」「3月19日」「800 /」「800 トークン」）ごとに 1 つの nowrap にして並べる
//   （文字最大で「800 /／800／トークン」「2027年3月／19日」と割れていた・2026-11-18）。文字列でなければそのまま。
function valueChunks(value) {
  if (typeof value !== 'string') return value;
  const parts = value.split(/(?<=年)|(?<= \/ )/).filter(Boolean);
  return parts.map((p, i) => <Fragment key={i}>{i > 0 && <wbr />}<span style={{ whiteSpace: 'nowrap' }}>{p}</span></Fragment>);
}

function ValueRow({ label, value, sub = null, style, onClick = null, ariaLabel }) {
  const inner = (
    <>
      <span style={{ fontSize: 'var(--text-body)', color: 'var(--text)', flexShrink: 0 }}>{label}</span>
      {/* 値と › は 1 つの塊（文字が大きくて値が名前の下へ回っても、› は値の右に付いたまま・2026-11-18） */}
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', marginLeft: 'auto', minWidth: 0 }}>
      {sub ? (
        <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', minWidth: 0, textAlign: 'right' }}>
          <span style={{ fontSize: 'var(--text-body)', color: 'var(--text-2)' }}>{valueChunks(value)}</span>
          {/* 2 行目は割らない塊（nowrap の span）ごとに折り返す。文まるごと nowrap だと見出しに重なった（2026-10-30 ui-critic） */}
          <span style={{ fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, minWidth: 0, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{sub}</span>
        </span>
      ) : (
        // 入らないときは名前の下の行へ回る（右寄せ・iOS の値つきの行と同じ）。
        <span style={{ fontSize: 'var(--text-body)', color: 'var(--text-2)', textAlign: 'right', minWidth: 0 }}>{valueChunks(value)}</span>
      )}
      {onClick && <ChevronRight size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />}
      </span>
    </>
  );
  if (onClick) {
    return (
      <button type="button" onClick={onClick} aria-label={ariaLabel} style={{ ...rowButtonStyle, justifyContent: 'space-between', flexWrap: 'wrap', rowGap: 'var(--space-1)', ...style }}>
        {inner}
      </button>
    );
  }
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 'var(--space-3)', rowGap: 'var(--space-1)', minHeight: 'var(--tap-min)', padding: 'var(--space-3) 0', lineHeight: 1.5, ...style }}>
      {inner}
    </div>
  );
}

const inputStyle = uiInput;
// 年額プランの行の 2 行目（月あたりの金額は billing.js の表示ラベルから・金額の真実はストア）。
const ANNUAL_UPGRADE_NOTE = (PLAN_LABELS.annual.price.match(/月あたり[^）)]*/) || [''])[0] ? `${(PLAN_LABELS.annual.price.match(/月あたり[^）)]*/) || [''])[0].replace('約¥', '約 ¥')}・1 年ごとの自動更新` : '1 年ごとの自動更新';

// Stripe の status を日本語の短いラベルに。entitlement 判定そのものは
// useSubscription（status==='active'）が真実。ここは表示専用。
function billingStatusLabel(status) {
  switch (status) {
    case 'active': return '利用中';
    case 'trialing': return '7 日間無料';
    case 'past_due': return 'お支払い確認中';
    case 'canceled': return '解約済み';
    case 'unpaid': return 'お支払い未完了';
    case 'incomplete': return '手続き中';
    case 'incomplete_expired': return '手続き期限切れ';
    default: return status || '未契約';
  }
}

// 日付を「10月27日」（今年でなければ「2027年2月25日」）へ（日本時間）。失敗時は null。
// 次回更新・無料期間の終わり・追加分の期限で同じ書き方にそろえる（2026/10/27 と 2月25日を混ぜない）。
function dateLabelJa(time) {
  const t = typeof time === 'number' ? time : Date.parse(time || '');
  if (!Number.isFinite(t)) return null;
  const JST = 9 * 3600 * 1000;
  const d = new Date(t + JST);
  const y = d.getUTCFullYear();
  const thisYear = new Date(Date.now() + JST).getUTCFullYear();
  return `${y !== thisYear ? `${y}年` : ''}${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;
}

// current_period_end（ISO 文字列）を日付の表示へ。失敗時は null。
function formatPeriodEnd(iso) {
  if (!iso) return null;
  return dateLabelJa(iso);
}

// 値が読み込み中の行（ValueRow と同じ高さ）。
function ValueRowSkeleton({ label, style }) {
  return (
    <div role="status" aria-label={`${label}を読み込んでいます`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', minHeight: 44, padding: 'var(--space-3) 0', ...style }}>
      <span style={{ fontSize: 'var(--text-body)', color: 'var(--text)' }}>{label}</span>
      <SkeletonBlock width="30%" height="var(--text-body)" radius="var(--radius)" />
    </div>
  );
}

async function listAllUserPhotos(userId, bucket = 'book-memo-photos') {
  if (!isSupabaseConfigured) return [];
  const all = [];
  // offset ページングで全件列挙する。旧実装は limit:1000 の 1 ページのみで、
  // 1000 件超のユーザーは退会/初期化時に Storage へ消し残りが出ていた
  // （「すべて削除」のプライバシー約束違反）。上限 20 ページは安全弁。
  const PAGE = 1000;
  const listAll = async (path) => {
    const out = [];
    for (let page = 0; page < 20; page += 1) {
      // eslint-disable-next-line no-await-in-loop
      const { data, error } = await supabase.storage
        .from(bucket)
        .list(path, { limit: PAGE, offset: page * PAGE });
      if (error || !data) break;
      out.push(...data);
      if (data.length < PAGE) break;
    }
    return out;
  };
  // Top level: user_id/<book_id>/<file>
  const bookFolders = await listAll(userId);
  for (const entry of bookFolders) {
    if (!entry?.name) continue;
    // Supabase storage の list 規約: フォルダは id=null、ファイルは id を持つ。
    if (entry.id) {
      // user_id 直下のファイル（例: book-covers/<userId>/<file>）。
      all.push(`${userId}/${entry.name}`);
      continue;
    }
    // フォルダ → 配下のファイルを列挙（例: book-memo-photos/<userId>/<bookId>/<file>）。
    // eslint-disable-next-line no-await-in-loop
    const files = await listAll(`${userId}/${entry.name}`);
    files.forEach((f) => {
      if (f?.name) all.push(`${userId}/${entry.name}/${f.name}`);
    });
  }
  return all;
}

// 🧪 お試しモードの通知のオン・オフ（設定を閉じて開き直しても残す・再読み込みで初期化）。
let demoPushOn = false;

export default function AccountSettings({ onClose, onAfterDelete, onOpenImport, onOpenHelp, focusDelete = false, onProfileSaved, onAddWant, hasBook, onOpenProfile = null, onOpenFavAuthors = null, favAuthorsCount = 0 }) {
  const { user, signOut } = useAuth();
  const guest = isGuestUser(user);
  // 有料プランの画面の「アカウントを削除」から開いたときは、削除の欄まで送る。
  const deleteRef = useRef(null);
  useEffect(() => {
    if (!focusDelete) return undefined;
    const t = setTimeout(() => { try { deleteRef.current?.scrollIntoView({ block: 'center' }); } catch { /* ignore */ } }, 150);
    return () => clearTimeout(t);
  }, [focusDelete]);
  const toast = useToast();
  const confirm = useConfirm();
  // 閉じるときも滑り下ろす（入りは下から .25s で上がるのに、出だけ瞬間に消えると所作が非対称・
  // QuickMemoSheet の animateClose と同じ・2026-09-29）。「完了」・外側のタップ・Esc で使う。
  const [closing, setClosing] = useState(false);
  const closeTimerRef = useRef(null);
  useEffect(() => () => clearTimeout(closeTimerRef.current), []);
  const animateClose = () => {
    if (closing) return;
    // 動きを減らす設定では待たずに閉じる（透明の背景が残って下の画面を押せない時間を作らない・2026-09-30）。
    const wait = closeDelayMs(220); // アニメの長さと同じ
    if (!wait) { onClose?.(); return; }
    setClosing(true);
    closeTimerRef.current = setTimeout(() => onClose?.(), wait);
  };
  const [exporting, setExporting] = useState(false);
  const [exportingMd, setExportingMd] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // 削除の失敗は、押したボタンのすぐ下に ErrorMessage で残す（消えるトーストだけだと、取り消せない操作の結果を見逃す・2026-10-04）。
  const [deleteError, setDeleteError] = useState(false);
  // 退会の失敗の知らせが出たら、1 回だけそこまで送る（ボタンの下で画面の外に出ていた・下端に余白を残す・2026-11-18 ui-critic）。
  const deleteErrorRef = useRef(null);
  useEffect(() => {
    if (deleteError) deleteErrorRef.current?.scrollIntoView?.({ block: 'nearest', behavior: scrollBehavior() });
  }, [deleteError]);
  const [deleteOpen, setDeleteOpen] = useState(false);
  // 🎯 orime を入れた理由（2026-10-18）: 設定で見返す・書き直す。解約（プランを管理）と退会の前に一度だけ見せる（止めない）。
  const { purpose: appPurpose } = useAppPurpose();
  const [purposeEditOpen, setPurposeEditOpen] = useState(false);
  const [purposeCheck, setPurposeCheck] = useState(null); // { where, nextText, run }
  // 2026-11-17: 「orime を入れた理由」は 2026-11-16 にやめたので、解約・退会の前にはさまない（審査 5.1.1(v)・すぐ次へ）。
  const withPurposeCheck = (where, nextText, run) => { void where; void nextText; void appPurpose; run(); };
  const [resetting, setResetting] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  // 🆕 新しくなったこと（2026-10-05）: 設定の上に重ねて全部の版を見せる。
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  // 新しくなったことの中身は押したときに読む（最初に読む JS を軽くする・2026-10-11）。
  const [allReleases, setAllReleases] = useState(null);
  const openWhatsNew = () => {
    markReleaseSeen(BUNDLED_RELEASE_ID);
    loadReleaseNotes()
      .then((m) => { setAllReleases(m.RELEASES || []); setWhatsNewOpen(true); })
      .catch(() => toast.error('読み込めませんでした。つながりを確かめて、もう一度お試しください。'));
  };
  // 🪙📊 トークンの使い方（残りの行を押して開く・設定の上に重ねる・2026-10-11）。
  const [usageOpen, setUsageOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false); // 🔌 AI と連携（接続キー・2026-11-07）
  const [updating, setUpdating] = useState(false);
  // 📘 くわしい使い方（note・2026-11-25）。URL が無ければ行ごと出さない。
  const noteHome = useNoteLinks().home;
  // フィードバック（入れ子モーダル）を開いている間は、そちらのトラップに譲るため無効化。
  const trapRef = useFocusTrap(!feedbackOpen);
  // 💳 課金状態。subscriptions 未適用なら subscription=null / isActive=false で
  // 静かに縮退する（useSubscription 側で schema-error を握りつぶす）。
  const { subscription, isActive, loading: subLoading, refresh: refreshSub } = useSubscription();
  // 🪙 プランと残りのトークン（PaywallGate が配る）。契約は「プランを見る」→ 有料プランの画面で
  //    （価格・自動更新の条件・復元・規約を 1 か所で見せる＝審査 3.1.2）。
  const { plan, tokensRemaining, tokenAllowance, freeFirstMonth, tokenNextAllowance, openPaywall, purchasedTokens, canBuyTokens, openTokenSheet, refreshPlan } = usePaywall();
  // 🎟 コードを使う（オファーコード・2026-10-08）: iPhone のアプリだけ（lib/iap.js の canRedeemOfferCode）。
  //   Apple のコード入力の画面を開き、閉じたあとに契約の状態を何度か読み直す（結果は画面から返らないため）。
  //   お試しモードは &native=1 で行を出す（押しても Apple の画面は開かない）。
  // お試しモードの &native=1 は、iPhone のアプリと同じ並び（Web だけの行を出さない）で撮るためのもの。
  const nativePreview = isDemo && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('native') === '1';
  const nativeView = isNative || nativePreview;
  const showCodeRow = canRedeemOfferCode || nativePreview;
  const [codeBusy, setCodeBusy] = useState(false);
  // 反映を待つ間の一言は、知らせではなく行の 2 行目に（下の「プランを管理」の行に知らせが重なっていた・2026-11-28 点検）。
  const [codeWaiting, setCodeWaiting] = useState(false);
  const codeNoteTimerRef = useRef(null);
  useEffect(() => () => clearTimeout(codeNoteTimerRef.current), []);
  const showCodeNote = () => {
    setCodeWaiting(true);
    clearTimeout(codeNoteTimerRef.current);
    codeNoteTimerRef.current = setTimeout(() => setCodeWaiting(false), 30000);
  };
  const codeTimersRef = useRef([]);
  useEffect(() => () => codeTimersRef.current.forEach(clearTimeout), []);
  const handleRedeemCode = async () => {
    if (codeBusy) return;
    track('offer_code', { action: 'open' });
    // お試しモード: Apple の画面は開かず、閉じたあとの知らせだけ見せる。
    if (!canRedeemOfferCode) { showCodeNote(); return; }
    setCodeBusy(true);
    try {
      const opened = await presentOfferCodeSheet(user?.id);
      if (!opened) { toast.error('この端末では、コードの入力画面を開けませんでした。'); return; }
      // Apple の画面を閉じたら 1 回だけ知らせ、少しずつ間をあけて契約の状態を読み直す（使えたかは画面から分からない・
      // 反映は数秒〜数十秒）。閉じたのが分からないまま 3 分たったら、知らせずに読み直しだけ。
      waitForCodeSheetClosed().then((closed) => {
        if (closed) showCodeNote();
        codeTimersRef.current.forEach(clearTimeout);
        codeTimersRef.current = [1500, 5000, 12000, 30000].map((ms) => setTimeout(async () => {
          await invalidateCustomerInfo();
          refreshSub?.();
          refreshPlan?.();
        }, ms));
      });
    } catch (e) {
      toast.error(toMessage(e, 'コードの入力画面を開けませんでした。'));
    } finally {
      setCodeBusy(false);
    }
  };
  const codeRow = showCodeRow ? (
    <button type="button" onClick={handleRedeemCode} disabled={codeBusy} aria-busy={codeBusy || undefined} style={{ ...rowButtonStyle, ...divider }}>
      {/* 2 行: 題と、何のコードか（13/--text-2・GLOSSARY「オファーコード」）。 */}
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ ...rowTitleStyle, display: 'block' }}>コードを使う</span>
        <span role="status" style={{ ...rowDescStyle, display: 'block', margin: 0 }}>{codeWaiting ? 'コードの反映には、数秒〜30 秒ほどかかります。' : 'App Store のオファーコード'}</span>
      </span>
      <ChevronRight size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
    </button>
  ) : null;
  // 🤝 友だちに紹介する（2026-10-22・lib/referral.js）: オファーコード（VITE_REFERRAL_CODE）があるビルドだけ。
  //   端末の共有シートに文を渡す。無ければ文をコピー。お試しモードは &referral=1 で行を出す。
  const referralPreview = isDemo && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('referral') === '1';
  const showReferralRow = REFERRAL_ON || referralPreview;
  const handleReferral = async () => {
    track('referral_share', { action: 'open' });
    const msg = referralMessage(REFERRAL_CODE || 'ORIME', undefined);
    if (await shareReferral(msg)) return;
    try {
      await navigator.clipboard?.writeText(msg);
      toast.success('紹介の文をコピーしました。');
    } catch {
      toast.error('紹介の文を用意できませんでした。');
    }
  };
  const referralRow = showReferralRow ? (
    <button type="button" onClick={handleReferral} style={{ ...rowButtonStyle, ...divider }}>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ ...rowTitleStyle, display: 'block' }}>友だちに紹介する</span>
        <span style={{ ...rowDescStyle, display: 'block', margin: 0 }}>オファーコードつきの紹介文</span>
      </span>
      <ChevronRight size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
    </button>
  ) : null;
  // ⭐ App Store でレビューを書く: iPhone のアプリと iPhone・iPad の Safari だけ（書けない端末には見せない・ui-critic）
  const showReviewRow = isAppStoreLive && (isNative || (typeof navigator !== 'undefined' && /iPhone|iPad/.test(navigator.userAgent || '')));
  // 🌱 orime を友だちに教える（2026-11-26・全員）: コードの無いビルドでも、人にすすめる入口を 1 つ。
  //   App Store の URL（キャンペーン share_invite）か、まだ無ければ紹介のページ。紹介した人への特典は無い。
  const handleInvite = async () => {
    track('invite_share', { action: 'open' });
    const url = isAppStoreLive ? storeLinkFor('share_invite') : `${SITE_URL}/lp`;
    const msg = inviteMessage(url);
    if (await shareReferral(msg)) return;
    try {
      await navigator.clipboard?.writeText(msg);
      toast.success('紹介の文をコピーしました。');
    } catch {
      toast.error('紹介の文を用意できませんでした。');
    }
  };
  // 🪙➕ 追加トークンの行（残りがあるときだけ・期限なし＝2026-10-11 App Store 3.1.1）。
  const lotRow = purchasedTokens > 0 ? (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-3)', minHeight: 44, padding: 'var(--space-3) 0', ...divider }}>
      <span style={{ fontSize: 'var(--text-body)', color: 'var(--text)' }}>追加分</span>
      <span style={{ fontSize: 'var(--text-body)', color: 'var(--text-2)', whiteSpace: 'nowrap' }}>{purchasedTokens.toLocaleString()} トークン</span>
    </div>
  ) : null;
  // 残りのトークンは契約の確認のあとに読み込む。読み込み中（最大 4 秒）は同じ高さの枠を出す（行が後から差し込まれて画面が跳ねないように）。
  const [tokenWaitOver, setTokenWaitOver] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setTokenWaitOver(true), 4000);
    return () => clearTimeout(t);
  }, []);
  const tokensLoading = tokensRemaining == null && tokenAllowance != null && !tokenWaitOver;
  const [billingBusy, setBillingBusy] = useState(false);

  // 🤝 AI へのデータ送信（同意・lib/aiConsent.js）。「10月1日に同意」／「まだ同意していません」。読み込むまでは undefined。
  const [aiConsent, setAiConsent] = useState(undefined);
  useEffect(() => {
    let alive = true;
    const load = () => { readAiConsent().then((r) => { if (alive) setAiConsent(r); }, () => { if (alive) setAiConsent(null); }); };
    load();
    window.addEventListener(AI_CONSENT_CHANGED_EVENT, load);
    return () => { alive = false; window.removeEventListener(AI_CONSENT_CHANGED_EVENT, load); };
  }, []);
  const aiConsentLabel = aiConsent === undefined ? null
    : isAiConsentCurrent(aiConsent) ? (dateLabelJa(aiConsent.at) ? `${dateLabelJa(aiConsent.at)}に同意` : '同意しています') : 'まだ同意していません';

  // 📊 利用状況の記録（製品改善のためのファーストパーティ計測）。既定 ON。
  //   analyticsOn=true なら記録する（= オプトアウトしていない）。オフ操作で
  //   setAnalyticsOptOut(true) を呼ぶ。fail-silent（localStorage 不可でも壊さない）。
  const [analyticsOn, setAnalyticsOn] = useState(() => !isAnalyticsOptedOut());
  const handleToggleAnalytics = () => {
    setAnalyticsOn((prev) => {
      const next = !prev;
      setAnalyticsOptOut(!next); // next=ON → optout=false
      return next;
    });
  };

  // 🔔 想起の通知（Web Push）。デフォルト OFF・完全オプトイン。
  //   pushOn       : この端末が現在購読済みか（トグルの初期/反映状態）
  //   pushBusy     : 許可要求/購読処理中のロック
  //   pushDenied   : OS で許可を拒否済み（自前ダイアログは二度と出せない → 案内に倒す）
  // ネイティブ(iOS/APNs)と Web(VAPID)で「準備済み/対応済み」の意味が異なる。
  //   - Web:      VAPID 公開鍵の有無 + SW/PushManager/standalone 条件
  //   - ネイティブ: VITE_NATIVE_PUSH=on のビルドだけ（既定は iPhone では通知の欄ごと隠す・lib/nativePush.js・2026-10-11）
  // 🧪 お試しモード（開発専用）では、鍵が無くても通知の欄を出し、スイッチは端末の中の状態だけを切り替える
  //   （「設定からオフにできる」を確かめられるように・2026-09-29）。
  // iPhone のアプリで APNs をまだ使わないビルドは、端末の中だけの思い出しの通知（lib/localReminder.js・2026-11-26）。
  const localReminder = !isDemo && isNative && !isNativePushCapable && isLocalReminderCapable();
  const pushConfigured = isDemo || (isNative ? (isNativePushCapable || localReminder) : isPushConfigured());
  const pushSupported = isDemo || (isNative ? (isNativePushCapable || localReminder) : isPushSupported());
  // A2HS 案内は Web(ブラウザ)のみ。ネイティブ(Capacitor WKWebView)では isIOS()=true /
  // isStandalonePWA()=false になり「ホーム画面に追加」を誤って促してしまうため !isNative で封じる。
  const pushNeedsA2HS = !isDemo && !isNative && isPushConfigured() && isIOS() && !isStandalonePWA(); // iOS ブラウザタブ内
  const [pushOn, setPushOn] = useState(() => (isDemo ? demoPushOn : false));
  // 受ける種類（思い出し・行動の期限）。端末ごとに覚え、購読の行の frequency にも書く（lib/notifyKinds.js・2026-12-17）。
  const [notifyKinds, setNotifyKinds] = useState(() => readNotifyKinds());
  const [pushBusy, setPushBusy] = useState(false);
  const [pushDenied, setPushDenied] = useState(false);

  useEffect(() => {
    let alive = true;
    if (isDemo) return undefined; // お試しモードは端末の中の状態（demoPushOn）だけ
    (async () => {
      try {
        if (localReminder) {
          const perm = await getLocalReminderPermission();
          setPushDenied(perm === 'denied');
          if (alive) setPushOn(perm === 'granted' && isLocalReminderOn());
        } else if (isNative) {
          // ネイティブ(APNs): 権限と DB 上の ios 購読行から初期状態を決める。
          setPushDenied((await getNativePushPermission()) === 'denied');
          const on = await isNativePushSubscribed();
          if (alive) setPushOn(on);
        } else {
          setPushDenied(getPushPermission() === 'denied');
          const on = await isPushSubscribed();
          if (alive) setPushOn(on);
        }
      } catch { /* graceful: トグルは OFF のまま */ }
    })();
    return () => { alive = false; };
  }, []);

  // オンにしたときの知らせは短く（いつ届くかはスイッチの行の説明に書いてある＝同じことを 2 回言わない・2026-09-30）。
  const PUSH_ON_MESSAGE = '通知をオンにしました';
  // kind: 'recall' | 'deadline'（端末の中だけの思い出しの通知は 'recall' だけ）。
  //   どちらもオフになったら購読をやめる。オンの間に種類を替えたら、同じ購読の行の frequency を書き直す。
  const handleTogglePush = async (kind = 'recall') => {
    if (pushBusy) return;
    const current = pushOn ? notifyKinds : { recall: false, deadline: false };
    const next = localReminder ? { recall: !current.recall, deadline: false } : { ...current, [kind]: !current[kind] };
    const anyOn = next.recall || next.deadline;
    const label = localReminder ? '思い出しと行動の通知' : kind === 'deadline' ? '行動の期限の通知' : '思い出しの通知';
    setPushBusy(true);
    try {
      if (isDemo) {
        demoPushOn = anyOn;
        setPushOn(anyOn);
        if (anyOn) { setNotifyKinds(next); writeNotifyKinds(next); }
        if (next[kind]) toast.success(`${label}をオンにしました`); else toast.info(`${label}をオフにしました。`);
        return;
      }
      if (!anyOn) {
        // どちらもオフ — 購読解除 + DB 行削除。失敗しても静かに。
        if (localReminder) await disableLocalReminder(); else if (isNative) await unsubscribeNativePush(); else await unsubscribeFromPush();
        setPushOn(false);
        toast.info(`${label}をオフにしました。`);
        return;
      }
      // オンにする・種類を替える — ここは必ずユーザージェスチャ内なので許可要求してよい。
      const frequency = frequencyFor(next);
      const res = localReminder
        ? await enableLocalReminder()
        : isNative
          ? await subscribeNativePush({ frequency })
          : await subscribeToPush({ frequency });
      if (res.ok) {
        const wasOn = pushOn;
        setPushOn(true);
        setNotifyKinds(next);
        writeNotifyKinds(next);
        // 端末の中の通知は、オンにしたその場で予定を置く（ホームを開き直すまで何も置かれなかった・2026-11-28 提出前の点検）
        if (localReminder && user?.id) {
          import('../hooks/useAllMemoRows').then(({ loadAllMemoRows }) => loadAllMemoRows(user.id)).then((r) => {
            const memos = (r?.rows || []).filter((m) => m.book_id).map((m) => ({ id: m.id, bookId: m.book_id, text: m.text || '', createdAt: m.created_at, sourceType: m.source_type || null }));
            return rescheduleLocalReminders({ memos, books: [] });
          }).catch(() => {});
        }
        if (!wasOn) track(EVENTS.PUSH_ENABLED); // はじめてオンにしたときだけ（props なし・fire-and-forget）
        if (next[kind]) toast.success(`${label}をオンにしました`); else toast.info(`${label}をオフにしました。`);
      } else if (res.reason === 'denied') {
        setPushDenied(true);
        toast.error('通知が許可されていません。端末の設定からオンにできます。');
      } else if (res.reason === 'unsupported') {
        toast.error('この端末では通知をまだ使えません。');
      } else {
        toast.error('通知を設定できませんでした。少し時間をおいて、もう一度お試しください。');
      }
    } finally {
      setPushBusy(false);
    }
  };

  // 📅 月額 → 年額（2026-10-20）。値段と自動更新を先に見せてから、App Store（iPhone）・決済の画面（Web）に任せる。
  const [upgrading, setUpgrading] = useState(false);
  const handleUpgradeAnnual = async () => {
    if (upgrading) return;
    // iPhone のアプリは有料プランの画面（年額を選んだ状態）で買う＝ストアの価格・自動更新の文・規約とプライバシーの
    //   リンク・購入の復元がそろった 1 か所だけで購入する（App 審査 3.1.2・2026-11-21）。
    if (nativeView) { track('plan_upgrade', { to: 'annual', where: 'settings' }); openPaywall(null); return; }
    const ok = await confirm({
      title: '年額プランに変えますか？',
      message: `${PLAN_LABELS.annual.price.replace(/・月あたり[^）)]*/, '')}。1 年ごとに自動更新されます。${nativeView ? '切り替えの日と請求は App Store の決まりに従います。' : 'この先は、お支払いを管理するページで切り替えます。'}`,
      confirmLabel: '年額プランに変える',
      cancelLabel: 'キャンセル',
    });
    if (!ok) return;
    track('plan_upgrade', { to: 'annual', where: 'settings' });
    if (!nativeView) { await handleManageBilling(); return; }
    setUpgrading(true);
    try {
      const res = await purchasePlan('annual', user?.id);
      if (res?.ok) {
        toast.success('年額プランに変えました。');
        try { await refreshPlan?.(); } catch { /* 次に開いたときに反映 */ }
      }
    } catch (e) {
      toast.error(toMessage(e, '年額プランに変えられませんでした。少し時間をおいて、もう一度お試しください。'));
    } finally {
      setUpgrading(false);
    }
  };

  const handleManageBilling = async () => {
    if (billingBusy) return;
    setBillingBusy(true);
    try {
      if (nativeView) {
        // ネイティブ(IAP): 解約・プラン変更は App Store のサブスク設定で行う。
        await openManageSubscriptions();
        setBillingBusy(false);
        return;
      }
      // Web(Stripe): 成功時はページ遷移するので戻らない。
      await openBillingPortal();
    } catch (e) {
      toast.error(toMessage(e, 'プラン管理ページを開けませんでした。'));
      setBillingBusy(false);
    }
  };

  // プランの管理の行き先（「プラン・お支払い」の行と同じ）。iPhone のアプリと Stripe の契約は handleManageBilling、
  //   Web で見ている App Store の契約は App Store のサブスクリプションの画面。退会の欄の文字ボタンも同じものを使う。
  const stripeOnWeb = !nativeView && !!subscription?.stripeCustomerId;
  const planManageLabel = stripeOnWeb ? 'プランを管理する' : 'プランを管理（App\u00a0Store）';
  const openPlanManage = () => withPurposeCheck(
    'cancel',
    stripeOnWeb ? 'どちらを選んでも、プランの管理のページを開きます。' : 'どちらを選んでも、App\u00a0Store のプランの管理を開きます。',
    (nativeView || stripeOnWeb) ? handleManageBilling : () => openManageSubscriptions(),
  );

  const handleForceUpdate = async () => {
    if (updating) return;
    // 確認ダイアログ必須 — 押した瞬間に reload するので、メモ書き / AI 会話の
    // 途中で誤タップすると入力が消える。意図的な操作だけ通す。
    const ok = await confirm({
      title: '読み込み直しますか？',
      message: '書きかけのメモや、入力中の文章は消えます。',
      confirmLabel: '読み込み直す',
      cancelLabel: 'キャンセル',
    });
    if (!ok) return;
    setUpdating(true);
    // iPhone のアプリは中身がアプリに入っているので「最新版に更新」ではなく読み込み直すだけ（2026-10-11）。
    toast.info(isNative ? '読み込み直しています…' : 'アプリを最新版に更新中…');
    // 内部で SW.update() → cache 全消去 → reload。reload するので
    // setUpdating(false) には到達しないが、エラー時の保険として finally。
    try { await forceAppUpdate(); }
    finally { setUpdating(false); }
  };

  useEffect(() => {
    const onKey = (e) => {
      // フィードバックシートが開いている間は、Escape はシート側に任せる
      // （ここで拾うと設定モーダルごと閉じ、送信中の入力が失われる）。
      // IME 変換中の Esc はガード（変換キャンセルで設定ごと閉じない）。
      // 入力欄に書いている間（退会の確認のメール欄など）の Escape では閉じない（書いた文字が消えていた・2026-11-25 点検）。
      const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName || '') && !!document.activeElement?.value;
      if (e.key === 'Escape' && !typing && !feedbackOpen && !whatsNewOpen && !usageOpen && !mcpOpen && !purposeEditOpen && !purposeCheck && !e.isComposing && !e.nativeEvent?.isComposing) animateClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose, feedbackOpen, whatsNewOpen, usageOpen, mcpOpen, purposeEditOpen, purposeCheck, closing]);

  // 退会の確認で入れる言葉（メールアドレス／Apple でサインイン・メールを非公開の人は「削除」・lib/deleteConfirm.js・2026-10-11）。
  const deleteTarget = deleteConfirmTarget(user);
  const expectedConfirm = deleteTarget.expected;

  const handleExport = async () => {
    if (!user || !isSupabaseConfigured) {
      toast.error('ログインが必要です。');
      return;
    }
    setExporting(true);
    try {
      const summary = await exportUserDataAsCSV(user.id);
      if (summary.delivery === 'cancelled') return; // 共有シートを閉じただけ（何も残していない）
      // 知らせは「行」ではなく本とメモの数で（何が入ったかが分かる・2026-09-30）。
      const countOf = (table) => summary.find((s) => s.table === table)?.count || 0;
      track(EVENTS.EXPORT_USED, { kind: 'csv' }); // 成功確定後のみ（fire-and-forget）
      toast.success(`本 ${countOf('books')} 冊・メモ ${countOf('book_memos')} 件を書き出しました。`);
    } catch (e) {
      toast.error(toMessage(e, '書き出せませんでした。'));
    } finally {
      setExporting(false);
    }
  };

  const handleExportMarkdown = async () => {
    if (!user || !isSupabaseConfigured) {
      toast.error('ログインが必要です。');
      return;
    }
    setExportingMd(true);
    try {
      const { memos, delivery } = await exportMemosAsMarkdown(user.id);
      if (delivery === 'cancelled') return;
      track(EVENTS.EXPORT_USED, { kind: 'markdown' }); // 成功確定後のみ（fire-and-forget）
      toast.success(`Markdown を書き出しました（メモ ${memos} 件）。`);
    } catch (e) {
      toast.error(toMessage(e, '書き出せませんでした。'));
    } finally {
      setExportingMd(false);
    }
  };

  // 🧹 データ初期化 — アカウントは残したまま、本・メモ・行動・対話履歴・写真など
  // 自分のデータを全消去して「まっさら」に戻す。アカウント削除と違いサインアウト
  // せず、account_deletion_requests も作らない。完了後はリロードして空状態に。
  const handleResetData = async () => {
    if (!user || !isSupabaseConfigured) {
      toast.error('ログインが必要です。');
      return;
    }
    const ok = await confirm({
      title: 'データを初期化しますか？',
      message:
        '本・メモ・写真・行動・読書の時間・相談の履歴・目標・プロフィールなど、すべてのデータを消去します。AI と連携の接続キーも取り消します。\n\nアカウントと通知の設定は残ります。この操作は取り消せません。',
      confirmLabel: '初期化する',
      cancelLabel: 'キャンセル',
      danger: true,
    });
    if (!ok) return;

    setResetting(true);
    // schema-error（テーブル/列が存在しない）判定は lib/errors.js の isSchemaError
    //（唯一の真実）を使う。未適用 DB（移行 SQL 未実行）でも初期化を止めないため、
    // これらは失敗扱いせずスキップする。
    const dbErrors = [];
    const deleteOwn = async (table) => {
      try {
        const { error } = await supabase.from(table).delete().eq('user_id', user.id);
        if (error && !isSchemaError(error)) dbErrors.push({ table, error });
      } catch (e) {
        if (!isSchemaError(e)) dbErrors.push({ table, error: e });
      }
    };
    try {
      // 写真（メモ写真 + 手動アップロード表紙）を Storage から削除。
      for (const bucket of ['book-memo-photos', 'book-covers']) {
        try {
          const paths = await listAllUserPhotos(user.id, bucket);
          if (paths.length > 0) await supabase.storage.from(bucket).remove(paths);
        } catch { /* 写真の消し残しは致命ではない */ }
      }
      // データテーブルを子 → 親で削除（books は子に CASCADE）。
      await deleteOwn('chat_messages');
      await deleteOwn('book_memos');
      await deleteOwn('book_tags');
      await deleteOwn('actions');
      await deleteOwn('theme_reports');
      await deleteOwn('advisor_sessions');
      await deleteOwn('goal_roadmaps'); // 🧭 目標のロードマップ（未適用 DB はスキップ）
      await deleteOwn('favorite_authors'); // ✍️ お気に入りの著者（2026-11-25・未適用 DB はスキップ）
      await deleteOwn('reading_sessions'); // ⏱ 読書の時間（集中モード・未適用 DB はスキップ）
      await deleteOwn('profiles'); // 👤 プロフィール（2026-11-21・未適用 DB はスキップ）
      await deleteOwn('mcp_tokens'); // 🔌 AI と連携の接続キー（初期化でもつないだ AI から読めなくする）
      // 通知の登録（push_subscriptions）は消さない＝端末の設定でデータではない（消すとスイッチは「オン」のまま、二度と届かなくなっていた・2026-11-25 点検）。
      await deleteOwn('books');

      if (dbErrors.length > 0) {
        console.error('data reset partial failure:', dbErrors);
        toast.error('一部のデータを初期化できませんでした。もう一度お試しください。');
        setResetting(false);
        return;
      }
      // 🧭 目標と入れた理由はログインの情報（user_metadata）にあるので、表とは別に空にする
      //   （前は初期化のあと目標だけ戻り、ロードマップは消えていた・2026-11-22 点検）。空にできなくても初期化は止めない。
      try { await supabase.auth.updateUser({ data: { app_goals: null, app_purpose: null } }); } catch { /* ignore */ }
      // 端末ローカルの一時状態（想起のクリア時刻・週次の問い等）も掃除して完全に空へ。
      // 読書の時間の控え・途中の集中モード・この本で学べること・本の分野の印・写真で共有の選び方なども（lib/deviceData.js）。
      clearDeviceData();
      readingSessions.clearLocal();
      // 端末の中の通知に前のメモが入らないように、予定を空で置き直す（2026-11-28 提出前の点検）
      rescheduleLocalReminders({ memos: [], books: [] }).catch(() => {});
      clearLocalProfile(user.id);
      resetProfileCache();
      toast.success('データを初期化しました。画面を読み込み直します。');
      // 全 state / キャッシュを確実に空へ戻すためリロード（初期化操作なので妥当）。
      // reload がブロックされた場合でもボタンが「初期化中…」で永久固定しないよう解除。
      setResetting(false);
      setTimeout(() => { try { window.location.reload(); } catch { /* ignore */ } }, 600);
    } catch (e) {
      toast.error(toMessage(e, '初期化できませんでした。'));
      setResetting(false);
    }
  };

  // retry: 失敗の「もう一度」から（確かめるダイアログはもう答えてあるので出さない）。
  const handleDelete = async (opts) => {
    const retry = opts?.retry === true;
    if (!user || !isSupabaseConfigured) {
      toast.error('ログインが必要です。');
      return;
    }
    if (!deleteConfirmMatches(confirmText, deleteTarget)) {
      toast.error(deleteTarget.byWord ? '「削除」と入力してください。' : 'メールアドレスが一致しません。');
      return;
    }
    const ok = retry || await confirm({
      title: '本当にすべて削除しますか？',
      message:
        '本・メモ・写真・行動・読書の時間・相談の履歴・タグ・AI 選書の履歴など、すべてのデータとアカウントを削除します。\n\nApple でサインインした方は、Apple の確認の画面が出ます。この操作は取り消せません。',
      confirmLabel: '削除する',
      cancelLabel: 'キャンセル',
      danger: true,
    });
    if (!ok) return;

    setDeleting(true);
    setDeleteError(false);
    let storageError = null;
    // 本当の削除失敗（RLS 拒否・接続断など）だけを集める。テーブル/列が無い
    // schema-error は未適用 DB 互換のため握りつぶしてスキップする。
    const dbErrors = [];

    // schema-error（テーブル/列が存在しない）の判定は lib/errors.js の isSchemaError
    //（唯一の真実）を使う。未適用 DB（移行 SQL 未実行）でも退会を止めないために、
    // これらは失敗扱いしない。
    // 1 テーブルを削除し、本当の失敗のみ dbErrors に積む（schema-error はスキップ）。
    const deleteOwn = async (table) => {
      try {
        const { error } = await supabase.from(table).delete().eq('user_id', user.id);
        if (error && !isSchemaError(error)) dbErrors.push({ table, error });
      } catch (e) {
        if (!isSchemaError(e)) dbErrors.push({ table, error: e });
      }
    };

    try {
      // 1. Delete photos from Storage（メモ写真 + 手動アップロード表紙の両バケット）。
      //    「すべて削除」の約束を守るため book-covers の消し残し（孤児・公開残留）も無くす。
      for (const bucket of ['book-memo-photos', 'book-covers']) {
        try {
          const paths = await listAllUserPhotos(user.id, bucket);
          if (paths.length > 0) {
            const { error } = await supabase.storage.from(bucket).remove(paths);
            if (error) storageError = error;
          }
        } catch (e) {
          storageError = e;
        }
      }

      // 2. Delete data tables, child → parent.
      //
      // 本人が RLS の DELETE ポリシーで自分で消せるテーブルだけをここで消す。
      // books の削除は book_memos / book_tags / actions に CASCADE するが、
      // book_id が null の個人メモや chat_messages は books に紐づかないため
      // 明示削除する。theme_reports / advisor_sessions / push_subscriptions は
      // books と独立しており、かつ本人 DELETE ポリシーがあるので各自消す。
      //
      // ⚠️ analytics_events / subscriptions / ai_usage / feedback は RLS に
      //    ユーザー DELETE ポリシーが無い（設計上クライアントから消せない）ため、
      //    ここでは delete を呼ばない（呼ぶと必ず失敗するため）。これらは管理者が
      //    auth.users を最終削除した時に、各テーブル作成 SQL で定義された FK で
      //    処理される: analytics_events / subscriptions / ai_usage は ON DELETE
      //    CASCADE で消え、feedback は ON DELETE SET NULL で user_id を null 化して
      //    匿名で残す（supabase_feedback.sql の設計）。account_deletion_requests の
      //    記録を見て管理者が auth.users を削除する運用が前提。
      await deleteOwn('chat_messages');     // マイ読書脳の対話履歴（book_id null の学びログ含む）
      await deleteOwn('book_memos');        // カード式メモ（個人メモ含む）
      await deleteOwn('book_tags');         // タグ（user_id 列あり）
      await deleteOwn('actions');           // 行動リスト
      await deleteOwn('theme_reports');     // 📊 テーマまとめの履歴（機能は 2026-09-30 に廃止・過去の行は消す）
      await deleteOwn('advisor_sessions');  // 🕒 AI 選書の会話履歴
      await deleteOwn('goal_roadmaps');     // 🧭 目標のロードマップ（2026-11-15）
      await deleteOwn('favorite_authors');  // ✍️ お気に入りの著者（2026-11-25）
      await deleteOwn('reading_sessions');  // ⏱ 読書の時間（集中モード・2026-10-09）
      await deleteOwn('profiles');          // 👤 プロフィール（2026-11-21・公開のページもすぐ見えなくなる）
      await deleteOwn('push_subscriptions');// 🔔 想起プッシュ購読
      await deleteOwn('mcp_tokens');        // 🔌 AI と連携の接続キー（2026-11-07・つないだ AI もすぐ読めなくなる）
      await deleteOwn('books');             // 親（残った子に CASCADE）

      // 3. Record the deletion request so the admin can finish off auth.users.
      //    一部削除に失敗した場合でも、これは必ず試みる（管理者が手当てできるよう
      //    残失敗の概要を notes に残す）。
      const warnParts = [];
      if (storageError) warnParts.push(`storage_warn: ${storageError.message || storageError}`);
      if (dbErrors.length > 0) {
        warnParts.push(
          `db_warn: ${dbErrors.map((d) => `${d.table}(${d.error?.message || d.error})`).join('; ')}`,
        );
      }
      // supabase-js は失敗を throw せず { error } で返す。この行が書けていないと
      // 管理者は auth.users を削除しない（「7日以内に完全削除」の約束が静かに
      // 破られる）ため、失敗したら成功トーストを出さずサポート連絡を案内する。
      const { error: reqError } = await supabase.from('account_deletion_requests').insert([
        {
          user_id: user.id,
          user_email: user.email || null,
          notes: warnParts.length > 0 ? warnParts.join(' | ') : null,
        },
      ]);
      // 23505 (unique violation) = 既に同一ユーザーの削除リクエストが登録済み
      // （supabase_account_deletion_hardening.sql の UNIQUE(user_id)）。前回の
      // リクエスト後に再ログインして再度削除を押したケースで、リクエスト自体は
      // 有効に存在するので「失敗」ではなく成功として先へ進める。
      if (reqError && reqError.code !== '23505') {
        console.error('account_deletion_requests insert failed:', reqError);
        setDeleteError(true);
        return;
      }

      // 1 つでも本当の削除失敗があれば成功トーストを出さず、サポート連絡を案内。
      // （削除リクエストの insert は上で済ませているので、管理者が追って手当て可能）。
      if (dbErrors.length > 0) {
        console.error('account deletion partial failure:', dbErrors);
        setDeleteError(true);
        return;
      }

      // 🗑 アカウント（ログインの情報）までサーバーで消す（Apple の人は Apple の許可も取り消す・2026-11-21・App 審査 5.1.1(v)）。
      //    終えられなかったときは、依頼の行が残っているので運営が 7 日以内に終える（今までの約束）。
      const finished = await finishAccountDeletion(user);
      // ⏱ 端末に控えた読書の時間・途中の集中モードも消す（表に入らなかった分）。
      clearDeviceData();
      readingSessions.clearLocal();
      clearLocalProfile(user.id);
      resetProfileCache();
      toast.success(finished ? 'アカウントとすべてのデータを削除しました。' : 'すべてのデータを削除しました。アカウントは 7 日以内に削除します。ログアウトします。');
      // Sign out then bubble up to the parent
      try { await signOut(); } catch { /* ignore */ }
      onAfterDelete?.();
    } catch (e) {
      console.error('account deletion failed:', e);
      setDeleteError(true);
    } finally {
      setDeleting(false);
    }
  };


  // 通知: 操作可能な状態（許可要求できる）のときだけ右にスイッチを出す。
  // 準備中 / A2HS 必要 / 非対応 / OS で拒否済み の各状態は案内文に倒す。
  const canTogglePush = pushConfigured && pushSupported && !pushNeedsA2HS && !(pushDenied && !pushOn);
  const pushNote = !pushConfigured ? (
    // VAPID 鍵未設定 = 機能準備中（env 投入前）。静かに案内のみ。
    'ただいま準備中です。もう少しお待ちください。'
  ) : pushNeedsA2HS ? (
    // iOS タブ内 = ホーム画面に追加しないと通知は使えない。
    <>
      iPhone / iPad では、<strong style={{ fontWeight: 600 }}>ホーム画面に追加</strong>したアプリから開くと通知を受け取れます。<br />
      共有メニュー（□↑）→「ホーム画面に追加」→ 追加したアイコンから開いてください。
    </>
  ) : !pushSupported ? (
    // 非対応ブラウザ等。
    'この端末・ブラウザでは通知に対応していません。'
  ) : pushDenied && !pushOn ? (
    // OS で拒否済み = 自前ダイアログは出せない。設定からの手動許可を案内。
    '通知がオフになっています。端末の「設定 → 通知」から orime の通知を許可すると受け取れます。'
  ) : null;

  // 規約・お問い合わせは文字ボタン（DESIGN §5 の btnLink。脇役でも色は変えず、並びと位置で控えめに）。
  const legalLinkStyle = { ...btnLink, textDecoration: 'none' };

  return (
    <div
      style={closing ? { ...overlayStyle, background: 'transparent', WebkitBackdropFilter: 'none', backdropFilter: 'none', transition: 'background-color .18s ease' } : overlayStyle}
      role="dialog" aria-modal="true" aria-label="設定" onClick={animateClose}
      data-closing={closing ? 'true' : undefined}
    >
      <style>{SHEET_CSS}</style>
      <div
        ref={trapRef}
        className="lvg-settings-sheet"
        style={closing ? { ...modalStyle, animation: 'leverage-sheet-down .22s cubic-bezier(0.3,0,0.8,0.3) forwards' } : modalStyle}
        onClick={(e) => e.stopPropagation()}
      >
        <div aria-hidden="true" style={{ padding: 'var(--space-2) 0 var(--space-1)' }}>
          <div className="lvg-sheet-handle" />
        </div>
        <div style={headerStyle}>
          <h2 style={{ fontSize: 'var(--text-body)', color: 'var(--text)', margin: 0, fontWeight: 600, flex: 1, lineHeight: 1.3 }}>設定</h2>
          <button type="button" style={doneBtnStyle} onClick={animateClose}>完了</button>
        </div>

        <div style={bodyStyle}>
          {/* 上はメールアドレスだけ。ログアウトは下の「アカウント」の欄（削除の上）に置く。 */}
          <Group ariaLabel={guest ? 'アカウントを作る' : 'ログイン中のアカウント'}>
            {/* 登録せずに始めた人は、メールの代わりに「アカウントを作る」（2026-11-19・App 審査 5.1.1(v)） */}
            {guest ? <GuestAccountCard /> : (
            <div style={{ padding: 'var(--space-3) 0' }}>
              <p style={{ fontSize: 'var(--text-meta)', color: 'var(--text-2)', margin: 0, lineHeight: 1.5 }}>ログイン中</p>
              <p style={{ fontSize: 'var(--text-body)', color: 'var(--text)', margin: 0, lineHeight: 1.5, overflowWrap: 'anywhere' }}>{user?.email ? user.email.split('@').map((p, i) => <Fragment key={i}>{i > 0 && <><wbr />@</>}{p}</Fragment>) : '(未取得)'}</p>
            </div>
            )}
          </Group>

          {/* 👤 プロフィールとフォローは 2026-11-22 に設定から分けた（上の行の自分のアイコン → ProfileScreen）。
              設定から探す人の道も 1 行だけ残す（iOS の設定のいちばん上の自分の行と同じ考え）。 */}
          {onOpenProfile && (
            <Group>
              <button type="button" onClick={onOpenProfile} style={{ ...rowButtonStyle, gap: 'var(--space-3)' }}>
                <span style={{ flex: 1, minWidth: 0, ...rowTitleStyle, color: 'inherit' }}>プロフィール</span>
                <ChevronRight size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
              </button>
            </Group>
          )}

          {/* 🎯 orime を入れた理由の行は 2026-11-16 にやめた（オーナー「不要」・目標は 振り返り › 行動 の 1 年後・3 年後・5 年後）。
              前に書いた人には、解約・退会の前の確かめ（PurposeCheckSheet）でだけ見せる。 */}
          {/* ── プラン・お支払い ── */}
          <Group label="プラン・お支払い">
            {subLoading ? (
              <div role="status" aria-label="契約の状態を確認しています" style={{ padding: 'var(--space-3) 0', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
                <SkeletonBlock width="40%" height="var(--text-body)" radius="var(--radius)" />
                <SkeletonBlock width="70%" height="var(--text-meta)" radius="var(--radius)" />
              </div>
            ) : isActive ? (
              <>
                {/* プランの呼び名は 1 つだけ（無料プラン / 7 日間無料（◯月◯日まで）/ 月額プラン / 年額プラン・GLOSSARY）。
                    無料期間の終わる日はこの行に入れる（「無料期間の終わり」の行と二重にしない）。
                    支払いが止まっているなど「利用中」以外の状態のときだけ、状態の行を足す。 */}
                {/* 無料期間は「終わる」だけに読めないよう、同じ行の下に続くプランを添える
                    （「その後 年額 ¥12,800（税込）で自動更新」＝終わる日はすぐ上の行にあるので繰り返さない・月額か年額かは product id から・分からなければ「プラン」）。 */}
                {plan === 'trial' ? (
                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 'var(--space-3)', minHeight: 44, padding: 'var(--space-3) 0' }}>
                    <span style={{ fontSize: 'var(--text-body)', color: 'var(--text)', flexShrink: 0 }}>プラン</span>
                    <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', textAlign: 'right', minWidth: 0 }}>
                      <span style={{ fontSize: 'var(--text-body)', color: 'var(--text-2)' }}>
                        {planNameFor({ plan, priceId: subscription?.priceId, trialEnd: formatPeriodEnd(subscription?.currentPeriodEnd) || '' })}
                      </span>
                      {/* 語の途中（「自／動更新」）で折り返さない（文節の切れ目だけ）。 */}
                      <span style={{ fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                        {withPhraseBreaks(trialRenewalLine({ priceId: subscription?.priceId, trialEnd: formatPeriodEnd(subscription?.currentPeriodEnd) || '' }))}
                      </span>
                    </span>
                  </div>
                ) : (
                  <ValueRow
                    label="プラン"
                    value={planNameFor({ plan, priceId: subscription?.priceId, trialEnd: formatPeriodEnd(subscription?.currentPeriodEnd) || '' })}
                  />
                )}
                {subscription?.status && subscription.status !== 'active' && (
                  <ValueRow label="状態" value={billingStatusLabel(subscription.status)} style={divider} />
                )}
                {plan !== 'trial' && formatPeriodEnd(subscription?.currentPeriodEnd) && (
                  <ValueRow label="次回更新" value={formatPeriodEnd(subscription.currentPeriodEnd)} style={divider} />
                )}
                {/* 📅 月額プランの人だけ、年額プランへ（2026-10-20 オーナー「課金している人の満足度・売り上げを最大化」）。
                    月あたりの差を事実だけで。追う通知・案内は作らない（この行があるだけ）。7 日間無料の途中の人には出さない。 */}
                {plan !== 'trial' && planPeriodOf(subscription?.priceId) === 'monthly' && (
                  <button type="button" onClick={handleUpgradeAnnual} disabled={upgrading} style={{ ...(upgrading ? rowButtonBusy : rowButtonStyle), ...divider }}>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ ...rowTitleStyle, display: 'block', color: 'inherit' }}>{upgrading ? '手続き中…' : '年額プランに変える'}</span>
                      {!nativeView && <span style={{ ...rowDescStyle, display: 'block', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks(ANNUAL_UPGRADE_NOTE)}</span>}
                    </span>
                    <ChevronRight size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
                  </button>
                )}
                {tokensRemaining != null ? (
                  // 有料プランは、いつ戻るかも一緒に（無料プランの行と同じ・2026-09-29）。無料期間のトークンは月で戻らないので出さない。
                  <ValueRow
                    label={plan === 'trial' ? '無料期間の残り' : '今月の残り'}
                    value={`${fmtTokens(tokensRemaining)} / ${fmtTokens(tokenAllowance)} トークン`}
                    onClick={() => setUsageOpen(true)}
                    ariaLabel={`トークンの使い方を開く（${plan === 'trial' ? '無料期間' : '今月'}の残り ${fmtTokens(tokensRemaining)} / ${fmtTokens(tokenAllowance)} トークン）`}
                    // まだ使っていない（残り＝その月の分）ときは「戻ります」を出さない（戻るものが無い・2026-09-30）。
                    // 1 行目の下に「AI の答え 約 N 回」（相談の上の行と同じ物差し＝トークンだけだと何回使えるか分からない・2026-11-26 全体の UX 監査）。
                    sub={<>{tokensRemaining > 0 && <span style={{ display: 'block' }}><span style={{ whiteSpace: 'nowrap' }}>{`AI の答え ${remainingAnswersLabel(tokensRemaining)}`}</span></span>}{plan === 'trial' || tokensRemaining >= tokenAllowance ? null : <><span style={{ whiteSpace: 'nowrap' }}>{nextResetLabelJa()}に</span> <span style={{ whiteSpace: 'nowrap' }}>{fmtTokens(tokenAllowance)} トークンに戻ります</span></>}</>}
                    style={divider}
                  />
                ) : tokensLoading ? (
                  <ValueRowSkeleton label={plan === 'trial' ? '無料期間の残り' : '今月の残り'} style={divider} />
                ) : null}
                {lotRow}
                {canBuyTokens && (
                  // 設定を閉じてからシートを開く（設定の上に重ねるとシートが設定の下に隠れる・z-index 880 > 700）。
                  // シートを閉じたとき・「戻る」で設定に戻る（from: 'settings'・App の PaywallGate）。
                  <button type="button" onClick={() => { onClose?.(); openTokenSheet({ from: 'settings' }); }} style={{ ...rowButtonStyle, ...divider }}>
                    <span style={{ ...rowTitleStyle, flex: 1 }}>トークンを追加</span>
                    <ChevronRight size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
                  </button>
                )}
                {/* iPhone のアプリで有料のときは中身が無いので、区切り線ごと出さない（空の行が 2 本の線に挟まれていた・2026-10-22 ui-critic）。 */}
                {(plan === 'trial' || !nativeView) && <div style={{ ...blockStyle, ...divider }}>
                  {/* 管理ボタンを出せる状態かどうかで説明文を出し分ける。
                      出せない（Web で stripeCustomerId 未同期 / 付与契約 等）のに
                      「こちらから」と書くと、ボタンが無いのに導線を匂わせて分かりにくいため。 */}
                  {/* 7 日間無料のときだけ、いつまでに解約すれば料金がかからないかを日付で（App Store は終わる 24 時間前まで）。 */}
                  {plan === 'trial' && (
                    <p style={{ ...noteStyle, color: 'var(--text)', marginBottom: 'var(--space-2)', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                      {withPhraseBreaks(`${trialCancelNote(dateLabelJa(trialCancelByTime(subscription?.currentPeriodEnd)) || '')}。`)}
                    </p>
                  )}
                  {/* 解約したらどうなるか（無料プランで続けられる・メモは消えない）を、解約の案内のすぐ下に（2026-09-29）。 */}
                  {plan === 'trial' && (
                    <p style={{ ...noteStyle, marginBottom: 'var(--space-2)', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                      {/* 量は書かない（この本で学べることも同じトークンから・長く「・」で割れていた・2026-11-25 点検）。 */}
                      {withPhraseBreaks('解約しても、無料プラン（ずっと無料）で使い続けられます。メモは残ります。')}
                    </p>
                  )}
                  {/* 文節の切れ目でだけ折り返す（「でき／ます」と語の途中で切らない・2026-10-04）。 */}
                  {/* iPhone のアプリでは下の「プランを管理（App Store）」の 1 行に任せ、同じ説明を重ねない（2026-10-12 ui-critic） */}
                  {!nativeView && <p style={{ ...noteStyle, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                    {withPhraseBreaks(nativeView
                      ? '解約やプランの変更は、App Store のサブスクリプション設定からいつでもできます。解約しても無料プランで使えます。メモは残ります。'
                      : subscription?.stripeCustomerId
                        ? `解約、カードの変更、請求履歴の確認は、下のボタンからいつでもできます。${plan === 'trial' ? '' : '解約しても無料プランで使えます。メモは残ります。'}`
                        : `アプリで購入した場合は、iPhone の設定アプリの「サブスクリプション」からいつでも解約できます。${plan === 'trial' ? '' : '解約しても無料プランで使えます。メモは残ります。'}`)}
                  </p>}
                  {!nativeView && subscription?.stripeCustomerId ? (
                    <button
                      type="button"
                      style={billingBusy ? btnGhostOff : btnGhost}
                      disabled={billingBusy}
                      onClick={() => withPurposeCheck('cancel', 'どちらを選んでも、プランの管理のページを開きます。', handleManageBilling)}
                    >
                      {billingBusy ? '移動中…' : 'プランを管理する'}
                    </button>
                  ) : null}
                </div>}
                {/* 管理ボタンを出せない契約状態では、探させずにその場で連絡導線を置く
                    （旧: 「画面下部のお問い合わせから」と下端リンクを自力で
                    探させる行き止まりだった）。一覧の行として置く（枠のボタンにしない）。 */}
                {/* iPhone のアプリ: Web と同じ一覧の行（文字＋›）で App Store の管理を開く（枠のボタンにしない・2026-10-09 ui-critic）。 */}
                {nativeView && (
                  <button type="button" onClick={() => withPurposeCheck('cancel', 'どちらを選んでも、App\u00a0Store のプランの管理を開きます。', handleManageBilling)} disabled={billingBusy} style={{ ...(billingBusy ? rowButtonBusy : rowButtonStyle), ...divider }}>
                    <span style={{ ...rowTitleStyle, flex: 1 }}>{billingBusy ? '移動中…' : 'プランを管理（App\u00a0Store）'}</span>
                    <ChevronRight size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
                  </button>
                )}
                {/* Web で見ている App Store の契約: App Store のサブスクリプション画面を開ける行（iPhone なら App Store が開く・2026-09-29）。 */}
                {!nativeView && !subscription?.stripeCustomerId && (
                  <button type="button" onClick={() => withPurposeCheck('cancel', 'どちらを選んでも、App\u00a0Store のプランの管理を開きます。', () => openManageSubscriptions())} style={{ ...rowButtonStyle, ...divider }}>
                    <span style={{ ...rowTitleStyle, flex: 1 }}>{'プランを管理（App\u00a0Store）'}</span>
                    <ChevronRight size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
                  </button>
                )}
                {/* 「解約・変更について問い合わせる」（メール）はやめた: App Store の契約は運営からは解約できず、上の行で足りる（2026-10-13 点検）。 */}
              </>
            ) : (
              <>
                <ValueRow label="プラン" value={planNameFor({ plan: 'free' })} />
                {tokensRemaining != null ? (
                  // いつ戻るかも一緒に（使い切った人が「いつまた相談できるか」を設定でも分かるように・2026-09-29）。
                  <ValueRow
                    label="今月の残り"
                    value={`${fmtTokens(tokensRemaining)} / ${fmtTokens(tokenAllowance)} トークン`}
                    onClick={() => setUsageOpen(true)}
                    ariaLabel={`トークンの使い方を開く（今月の残り ${fmtTokens(tokensRemaining)} / ${fmtTokens(tokenAllowance)} トークン）`}
                    // まだ使っていない（残り＝その月の分）ときは「戻ります」を出さない（2026-09-30）。
                    // 🌱 はじめの月（アカウントを作った月）は、今月だけ多いことと来月からの量を（2026-10-09）。
                    // 1 行目の下に「AI の答え 約 N 回」（相談の上の行と同じ物差し・2026-11-26 全体の UX 監査）。
                    sub={<>{tokensRemaining > 0 && <span style={{ display: 'block' }}><span style={{ whiteSpace: 'nowrap' }}>{`AI の答え ${remainingAnswersLabel(tokensRemaining)}`}</span></span>}{(freeFirstMonth && (tokenNextAllowance ?? FREE_TOKENS) === tokenAllowance
                      // 来月も同じ量なら、同じ数を 2 回言わない（2026-10-30 点検）
                      ? <><span style={{ whiteSpace: 'nowrap' }}>はじめの 2 か月は</span> <span style={{ whiteSpace: 'nowrap' }}>{fmtTokens(tokenAllowance)} トークン</span><span style={{ whiteSpace: 'nowrap' }}>使えます</span></>
                      : freeFirstMonth
                      ? <><span style={{ whiteSpace: 'nowrap' }}>はじめの 2 か月は {fmtTokens(tokenAllowance)} トークン。</span><span style={{ whiteSpace: 'nowrap' }}>{nextResetLabelJa()}に</span> <span style={{ whiteSpace: 'nowrap' }}>{fmtTokens(tokenNextAllowance ?? FREE_TOKENS)} トークンに戻ります</span></>
                      : tokensRemaining >= tokenAllowance ? null : <><span style={{ whiteSpace: 'nowrap' }}>{nextResetLabelJa()}に</span> <span style={{ whiteSpace: 'nowrap' }}>{fmtTokens(tokenNextAllowance ?? tokenAllowance)} トークンに戻ります</span></>)}</>}
                    style={divider}
                  />
                ) : tokensLoading ? (
                  <ValueRowSkeleton label="今月の残り" style={divider} />
                ) : null}
                {lotRow}
                <div style={{ ...blockStyle, ...divider }}>
                  <p style={{ ...noteStyle, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                    {/* 1 文だけ（2026-11-23 点検・プランの中身は「プランを見る」の先で言う＝ボタンを目立たせる）。
                        トークンの目安（AI の答え 約 N 回）はトークンの使い方のシートに。 */}
                    {withPhraseBreaks('無料プランはずっと無料です。AI は、相談・AI 選書・この本で学べること・写真から書き起こし（')}<span style={{ whiteSpace: 'nowrap' }}>毎月 {FREE_OCR_PER_MONTH} 回</span>）に使えます。
                  </p>
                  <button
                    type="button"
                    // まだ残りがある無料プランは枠線（トークンの使い方のシートとそろえる・強くすすめない・2026-10-11）。
                    style={tokensRemaining != null && tokensRemaining > 0 ? btnGhost : btnPrimary}
                    // 有料プランの画面は設定の上に重なる（閉じると設定に戻る）。
                    onClick={() => openPaywall(null)}
                  >
                    プランを見る
                  </button>
                </div>
              </>
            )}
            {/* 🎟 コードを使う（iPhone のアプリだけ・契約の有無にかかわらずグループの最後に）。 */}
            {!subLoading && codeRow}
            {!subLoading && referralRow}
          </Group>

          {/* ── 通知 ── 準備中（鍵が未設定）の間はグループごと出さない。 */}
          {pushConfigured && (
          <Group label="通知" ariaLabel="通知">
            {/* 2 つのスイッチ（2026-12-17 オーナー承認・前は 1 つで 2 種類をまとめてオン/オフ）。端末の中だけの思い出しの通知は 1 つ。 */}
            {/* 端末の中だけの通知（APNs を使わないビルド）は、思い出しと行動の期限を 1 つのスイッチで置く（lib/localReminder.js）。 */}
            <SettingRow
              title={localReminder ? '思い出しと行動の通知' : '思い出しの通知'}
              desc={localReminder ? 'しばらく開かない日が続いたときと、行動の期限の朝に' : '残したメモを、週 1 回まで'}
              extra={localReminder ? pushNote : null}
              control={canTogglePush ? (
                <ToggleSwitch
                  checked={pushOn && notifyKinds.recall}
                  busy={pushBusy}
                  ariaLabel={localReminder ? '思い出しと行動の通知' : '思い出しの通知'}
                  onChange={() => handleTogglePush('recall')}
                />
              ) : null}
            />
            {!localReminder && (
              <SettingRow
                title="行動の期限の通知"
                desc="期限の日の朝に"
                // 上の行との区切り（ほかのグループの行と同じ 1px の線）
                style={{ borderTop: '1px solid var(--separator)' }}
                extra={pushNote}
                control={canTogglePush ? (
                  <ToggleSwitch
                    checked={pushOn && notifyKinds.deadline}
                    busy={pushBusy}
                    ariaLabel="行動の期限の通知"
                    onChange={() => handleTogglePush('deadline')}
                  />
                ) : null}
              />
            )}
          </Group>
          )}

          {/* ── ほかのアプリから取り込む（ブクログ・読書メーター・Kindle） ── */}
          {onOpenImport && (
            <Group label="取り込む">
              <button type="button" style={rowButtonStyle} onClick={onOpenImport}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ ...rowTitleStyle, display: 'block' }}>ほかのアプリから取り込む</span>
                  <span style={{ ...rowDescStyle, display: 'block' }}>ブクログ・読書メーター・Kindle</span>
                </span>
                <ChevronRight size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
              </button>
            </Group>
          )}

          {/* ── ✍️ お気に入りの著者（2026-11-25）: 新しい本が出たらホームで知らせる著者の一覧 ── */}
          {onOpenFavAuthors && (
            <Group label="著者">
              <button type="button" style={rowButtonStyle} onClick={onOpenFavAuthors}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ ...rowTitleStyle, display: 'block' }}>お気に入りの著者{favAuthorsCount > 0 ? `（${favAuthorsCount}）` : ''}</span>
                </span>
                <ChevronRight size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
              </button>
            </Group>
          )}

          {/* ── 🔌 AI と連携（MCP・2026-11-07）: Claude・ChatGPT・Claude Code から自分の本・メモ・行動を呼べる接続キー ── */}
          <Group label="AI と連携">
            <button type="button" style={rowButtonStyle} onClick={() => setMcpOpen(true)}>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ ...rowTitleStyle, display: 'block' }}>Claude・ChatGPT とつなぐ</span>
              </span>
              <ChevronRight size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
            </button>
          </Group>

          {/* ── データをダウンロード ── */}
          <Group label="データをダウンロード">
            <button type="button" aria-label="表で見る（CSV をダウンロード）" style={exporting ? rowButtonBusy : rowButtonStyle} aria-busy={exporting || undefined} disabled={exporting} onClick={handleExport}>
              <span style={{ ...rowTitleStyle, flex: 1, color: 'inherit' }}>{exporting ? '準備中…' : '表で見る（CSV）'}</span>
              <IcDownload size={20} aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
            </button>
            <button type="button" aria-label="文章で読み返す（Markdown で書き出す）" style={{ ...(exportingMd ? rowButtonBusy : rowButtonStyle), ...divider }} aria-busy={exportingMd || undefined} disabled={exportingMd} onClick={handleExportMarkdown}>
              <span style={{ ...rowTitleStyle, flex: 1, color: 'inherit' }}>{exportingMd ? '書き出し中…' : '文章で読み返す（Markdown）'}</span>
              <IcDownload size={20} aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
            </button>
          </Group>

          {/* ── プライバシー: AI へのデータ送信（同意・App Review 5.1.2(i)）と、利用状況の記録（ファーストパーティ計測） ── */}
          <Group label="プライバシー">
            {/* 押すと同意のシート（送るもの・送り先）。同意済みなら「同意を取り消す」、まだなら「同意する」。 */}
            <button
              type="button"
              style={rowButtonStyle}
              onClick={() => { requestAiConsent({ mode: 'manage' }); }}
              aria-label={`AI へのデータ送信（${aiConsentLabel || '確認中'}）`}
            >
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ ...rowTitleStyle, display: 'block' }}>AI へのデータ送信</span>
                <span style={{ ...rowDescStyle, display: 'block', ...(aiConsentLabel ? {} : { visibility: 'hidden' }) }}>{aiConsentLabel || 'まだ同意していません'}</span>
              </span>
              <ChevronRight size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
            </button>
            <SettingRow
              style={divider}
              title="利用状況の記録"
              desc="記録するのは機能名と回数だけです。外部には送りません。"
              control={(
                <ToggleSwitch
                  checked={analyticsOn}
                  ariaLabel="利用状況の記録"
                  onChange={handleToggleAnalytics}
                />
              )}
            />
          </Group>

          {/* ── アプリ・サポート ── */}
          <Group label="アプリ・サポート">
            {/* 使い方（ヘルプ）。ホーム・振り返りでは右上の ？ から開けるが、設定からも探せるように（2026-09-29）。 */}
            {onOpenHelp && (
              <button type="button" style={rowButtonStyle} onClick={onOpenHelp}>
                <span style={{ ...rowTitleStyle, flex: 1 }}>ヘルプ・使い方</span>
                <ChevronRight size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
              </button>
            )}
            {/* くわしい説明書（note）。アプリの外（ブラウザ）で開くので、右は外へ出る印。 */}
            {noteHome && (
              <a
                href={noteHome}
                target="_blank"
                rel="noopener noreferrer"
                style={{ ...rowButtonStyle, ...(onOpenHelp ? divider : null), textDecoration: 'none' }}
              >
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ ...rowTitleStyle, display: 'block' }}>くわしい使い方（note）</span>
                  <span style={{ ...rowDescStyle, display: 'block' }}>機能ごとの説明書</span>
                  <span style={srOnly}>（ブラウザで開きます）</span>
                </span>
                <ExternalLink size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
              </a>
            )}
            {/* 🌱 orime を友だちに教える（オファーコードの行があるビルドでは、そちらが同じ役目）。 */}
            {!showReferralRow && (
              <button type="button" style={{ ...rowButtonStyle, ...(onOpenHelp || noteHome ? divider : null) }} onClick={handleInvite}>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ ...rowTitleStyle, display: 'block' }}>orime を友だちに教える</span>
                  <span style={{ ...rowDescStyle, display: 'block' }}>紹介の文を送る</span>
                  <span style={srOnly}>（共有のシートを開きます）</span>
                </span>
                {/* 画面へ進む › ではなく、共有のシートを開く印（2026-11-26 ui-critic） */}
                <Share size="1.2em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
              </button>
            )}
            {/* ⭐ App Store でレビューを書く（2026-11-26・継続の点検）: iPhone のアプリの評価の依頼（InAppReview）は部品が無いと
                出ないので、自分から書きたい人の入口を 1 つ。App Store の URL があるときだけ・特典なし・押しつけない（審査 5.6.1）。 */}
            {showReviewRow && (
              <a
                href={`${APP_STORE_URL.split('?')[0]}?action=write-review`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => track('review_link', { action: 'open' })}
                style={{ ...rowButtonStyle, ...(onOpenHelp || noteHome || !showReferralRow ? divider : null), textDecoration: 'none' }}
              >
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ ...rowTitleStyle, display: 'block' }}>App Store でレビューを書く</span>
                  <span style={{ ...rowDescStyle, display: 'block' }}>使ってみた感想を、ほかの方に</span>
                  <span style={srOnly}>（App Store で開きます）</span>
                </span>
                <ExternalLink size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
              </a>
            )}
            {/* 新しくなったこと（2026-10-05）: 版ごとの どこの・何が・これまで → これから・影響・意図。下はいちばん新しい版の日付。 */}
            {!!BUNDLED_RELEASE_ID && (
              <button
                type="button"
                style={{ ...rowButtonStyle, ...(onOpenHelp || noteHome || !showReferralRow || showReviewRow ? divider : null) }}
                onClick={openWhatsNew}
              >
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ ...rowTitleStyle, display: 'block' }}>新しくなったこと</span>
                  <span style={{ ...rowDescStyle, display: 'block' }}>{releaseHeading({ id: BUNDLED_RELEASE_ID })}</span>
                </span>
                <ChevronRight size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
              </button>
            )}
            {/* 通常は自動更新（autoApply）。困った時の復旧用に顧客語で控えめに置く。
                書きかけが消える注意は押した後の確認ダイアログで伝える。 */}
            <button
              type="button"
              aria-label="読み込み直す"
              style={{ ...(updating ? rowButtonBusy : rowButtonStyle), ...(onOpenHelp || noteHome || BUNDLED_RELEASE_ID ? divider : null) }}
              aria-busy={updating || undefined}
              disabled={updating}
              onClick={handleForceUpdate}
            >
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ ...rowTitleStyle, display: 'block', color: 'inherit' }}>{updating ? '更新中…' : '画面を読み込み直す'}</span>
                <span style={{ ...rowDescStyle, display: 'block' }}>表示が古いまま・崩れているとき</span>
              </span>
              <IcRefresh size={20} aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
            </button>
            <button type="button" aria-label="フィードバックを送る" style={{ ...rowButtonStyle, ...divider }} onClick={() => setFeedbackOpen(true)}>
              <span style={{ ...rowTitleStyle, flex: 1 }}>フィードバック・要望を送る</span>
              <ChevronRight size="1.1em" aria-hidden="true" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
            </button>
          </Group>

          {/* ── アカウント（破壊的操作・最下部に分離） ── */}
          <Group label="アカウント">
            {/* ログアウト（アカウントを切り替えたい人の導線）。いちばん使う操作なので、消す 2 つ（初期化・削除）より先に（2026-11-26 全体の UX 監査）。ふつうの一覧の行（本文色）。 */}
            <button
              type="button"
              style={{ ...rowButtonStyle, fontSize: 'var(--text-body)' }}
              onClick={async () => {
                // 押し間違いで出てしまわないように、ひと声かける（消す操作ではないので赤くしない・2026-09-29）。
                // 登録せずに始めた人は、ログアウトすると同じアカウントに戻れない（2026-11-19）。
                //   脇のボタンは「先にアカウントを作る」＝いちばん上のカードへ戻す（言葉で場所を案内しない・ui-critic）。外を押したら何もしない。
                const ok = await confirm(guest ? {
                  title: 'ログアウトしますか？',
                  message: 'アカウントを作っていないので、ログアウトすると、いまの本・メモ・行動と追加したトークンに戻れなくなります。',
                  confirmLabel: 'ログアウトする',
                  cancelLabel: '先にアカウントを作る',
                  danger: true,
                  dismissValue: null,
                } : {
                  title: 'ログアウトしますか？',
                  message: 'メモはアカウントに残ります。',
                  confirmLabel: 'ログアウト',
                  cancelLabel: 'キャンセル',
                });
                if (guest && ok === false) {
                  const card = document.querySelector('[aria-label="アカウントを作る"]');
                  card?.scrollIntoView?.({ behavior: scrollBehavior(), block: 'start' });
                  setTimeout(() => card?.querySelector('button')?.focus?.(), 300);
                  return;
                }
                if (!ok) return;
                try { await signOut(); onClose?.(); } catch { toast.error('ログアウトできませんでした。'); }
              }}
            >
              ログアウト
            </button>

            {/* データ初期化（アカウントは残す） */}
            <div style={{ ...blockStyle, ...divider }} role="group" aria-label="データを初期化">
              <div>
                <p style={{ ...rowTitleStyle, fontWeight: 600 }}>データを初期化（ログインは残す）</p>
                <p style={rowDescStyle}>本・メモ・行動・目標・プロフィールを消します。</p>
              </div>
              <button
                type="button"
                // 読み上げの名前は見えている文字と同じ（aria-label で別の名前にしない・2026-09-30）。
                // 同じカードの退会（アカウントの削除を開始）と同じ形＝枠線＋エラー色の文字（2026-11-23 点検・
                //   片方が文字だけ、片方が枠のボタンで、同じ重さの消す操作が別の物に見えていた）。押すと確かめる。
                style={resetting ? btnGhostOff : btnDestructiveGhost}
                aria-busy={resetting || undefined}
                disabled={resetting}
                onClick={handleResetData}
              >
                {resetting ? '初期化中…' : 'データをすべて初期化する'}
              </button>
            </div>

            {/* アカウント削除 */}
            <div ref={deleteRef} style={{ ...blockStyle, ...divider }} role="group" aria-label="アカウント削除">
              <div>
                <p style={{ ...rowTitleStyle, fontWeight: 600, color: 'var(--text)' }}>アカウント削除（退会）</p>
                <p style={rowDescStyle}>本・メモ・写真・相談の履歴が消えます。</p>
              </div>
              {/* 退会してもサブスク（App Store / 決済）は自動では止まらない旨を明示。
                  Apple ガイドライン要件＋過剰請求トラブルの防止。解約の手順は上の「プラン」の欄の 1 か所だけ。
                  赤は削除の 2 つのボタンだけにして、ここは補足の文字色の 1 文。 */}
              {isActive && (
                // 文節の切れ目でだけ折り返す（文字最大で「止まりませ／ん」と割れていた・2026-10-11 リリース前の採点）。
                // すぐ下に、上の「プラン・お支払い」の管理の行と同じ行き先の文字ボタン（探しに戻らなくてよい・2026-11-23）。
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
                  <p style={{ ...rowDescStyle, margin: 0, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                    {withPhraseBreaks(`退会しても、プランの支払いは止まりません。下の「${planManageLabel}」から解約してください。`)}
                  </p>
                  <button
                    type="button"
                    onClick={openPlanManage}
                    disabled={billingBusy}
                    style={{ ...btnLink, marginLeft: 'calc(-1 * var(--space-1))', opacity: 1, cursor: billingBusy ? 'default' : 'pointer' }}
                  >
                    {billingBusy ? '移動中…' : planManageLabel}
                  </button>
                </div>
              )}
              {!deleteOpen ? (
                <button type="button" aria-label="アカウントを削除する" style={btnDestructiveGhost} onClick={() => withPurposeCheck('delete', 'どちらを選んでも、アカウント削除の手続きに進みます。', () => setDeleteOpen(true))}>
                  アカウントを削除する
                </button>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
                  {/* 詳しい説明は開いてから（閉じた状態は 1 行だけ）。 */}
                  {/* 文節の切れ目でだけ折り返す（「くだ／さい」と語の途中で切らない・2026-10-04）。
                      文字は上の行の説明と同じ 13/--text-2（rowDescStyle）。「本・メモ・写真・相談の履歴が消えます」は上の行で言うので繰り返さない。 */}
                  <p style={{ ...rowDescStyle, margin: 0, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                    {withPhraseBreaks('アカウントもその場で削除します。この操作は取り消せません。')}
                  </p>
                  <p style={{ ...rowDescStyle, margin: 0, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                    {deleteTarget.byWord
                      ? withPhraseBreaks('確認のため、「削除」と入力してください。')
                      : <>{withPhraseBreaks('確認のため、ご自身のメールアドレス')} <strong style={{ fontWeight: 600, color: 'var(--text)', overflowWrap: 'anywhere' }}>{expectedConfirm}</strong> {withPhraseBreaks('を入力してください。')}</>}
                  </p>
                  <input
                    type="text"
                    // メールのときはメールのキーボード（＠がすぐ打てる・2026-11-26 点検）
                    inputMode={deleteTarget.byWord ? undefined : 'email'}
                    autoCapitalize="none"
                    value={confirmText}
                    onChange={(e) => setConfirmText(e.target.value)}
                    // 欄の中の例は短く（長いメールアドレスが欄からはみ出していた・2026-10-11 リリース前の採点）。
                    placeholder={deleteTarget.byWord ? '削除と入力' : 'メールアドレスを入力'}
                    aria-label={deleteTarget.byWord ? '確認のための入力（削除）' : '確認用メールアドレス'}
                    style={inputStyle}
                    maxLength={LIMITS.email}
                    autoCorrect="off"
                    spellCheck={false}
                  />
                  {/* 活性判定は handleDelete と同じ正規化（trim + 小文字化）で統一する。
                      旧: ここだけ大文字小文字を区別していたため、メールを大文字混じりで
                      入力した人はボタンが薄いまま理由も分からず退会が詰んでいた。 */}
                  {(() => {
                    const confirmMatches = deleteConfirmMatches(confirmText, deleteTarget);
                    return (
                      <>
                        {confirmText.trim() !== '' && !confirmMatches && (
                          <p style={{ fontSize: 'var(--text-meta)', color: 'var(--error)', margin: 0, lineHeight: 1.5 }}>
                            {deleteTarget.byWord ? '「削除」と入力してください。' : 'メールアドレスが一致しません。'}
                          </p>
                        )}
                        {/* 2 つが 1 行に入らない大きな文字では縦に積む（削除を上・「キャンセ／ル」と割らない・2026-10-11 リリース前の採点）。 */}
                        <div style={{ display: 'flex', flexWrap: 'wrap-reverse', gap: 'var(--space-3)', marginTop: 'var(--space-1)' }}>
                          <button
                            type="button"
                            aria-label="削除をキャンセル"
                            // 削除中は押せない見た目（btnGhostOff・薄くしない・DESIGN §5）。
                            style={{ ...(deleting ? btnGhostOff : btnGhost), flex: '1 1 6.5em', whiteSpace: 'nowrap', opacity: 1 }}
                            onClick={() => { setDeleteOpen(false); setConfirmText(''); setDeleteError(false); }}
                            disabled={deleting}
                          >
                            キャンセル
                          </button>
                          <button
                            type="button"
                            aria-label="アカウントを完全に削除"
                            // 一致するまでは押せない見た目（薄くしない・DESIGN §5）。削除中は塗りのまま文言で示す。
                            // カードの上なので、押せない間は --separator の枠の形（--fill の面だとカードに溶けて暗い画面で見えなかった・2026-10-11）。
                            style={{ ...(confirmMatches ? btnDanger : btnGhostOff), flex: '1 1 6.5em', whiteSpace: 'nowrap', opacity: 1 }}
                            disabled={deleting || !confirmMatches}
                            onClick={handleDelete}
                          >
                            {deleting ? '削除中…' : '完全に削除'}
                          </button>
                        </div>
                        {deleteError && !deleting && (
                          // ほかの画面の失敗と同じ ErrorMessage（題＋次にすること＋「もう一度」）。中の理由は出さない（toMessage はログだけ）。
                          // 出たらそこまで送る（ボタンの下で画面の外に出て、押しても何も変わらないように見えた・2026-11-18 ui-critic）。
                          <div ref={deleteErrorRef} style={{ marginTop: 'var(--space-1)', scrollMarginBottom: 'calc(var(--space-6) + env(safe-area-inset-bottom, 0px))' }}>
                            <ErrorMessage
                              title="削除を受け付けられませんでした"
                              description="時間をおいて、もう一度お試しください。解決しないときはお問い合わせください。"
                              actions={[{ label: 'もう一度', variant: 'secondary', onClick: () => handleDelete({ retry: true }) }]}
                            />
                          </div>
                        )}
                      </>
                    );
                  })()}
                </div>
              )}
            </div>
          </Group>

          {/* Legal links — LP と同じ /legal/* ページを参照 (単一ソース)。
              新規タブで開いて、設定モーダルの状態を保つ。 */}
          <nav aria-label="規約とお問い合わせ" style={{ display: 'flex', flexWrap: 'wrap', gap: '0 var(--space-2)', justifyContent: 'center' }}>
            <a href={TERMS_URL} target="_blank" rel="noopener noreferrer" style={legalLinkStyle}>
              利用規約
            </a>
            <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" style={legalLinkStyle}>
              プライバシーポリシー
            </a>
            {/* 特商法リンクはネイティブでは反ステアリング順守のため非表示にし、価格開示は
                App Store に委ねる（特商法ページ自体は ¥1,480 / App Store 課金前提に更新済み）。 */}
            {!nativeView && (
              <a href={SCT_URL} target="_blank" rel="noopener noreferrer" style={legalLinkStyle}>
                特定商取引法に基づく表記
              </a>
            )}
            <a href={`mailto:${SUPPORT_EMAIL}`} style={legalLinkStyle}>
              お問い合わせ
            </a>
          </nav>
        </div>
      </div>

      {feedbackOpen && <FeedbackForm onClose={() => setFeedbackOpen(false)} />}
      {/* 入れた理由のシートも、中のタップを設定の背景に届けない（「保存」「まだ途中」で設定ごと閉じていた・2026-10-18） */}
          {purposeEditOpen && (
        <div onClick={(e) => e.stopPropagation()}>
          <AppPurposeEditSheet purpose={appPurpose} onClose={() => setPurposeEditOpen(false)} />
        </div>
      )}
      {purposeCheck && (
        <div onClick={(e) => e.stopPropagation()}>
          <PurposeCheckSheet
            purpose={appPurpose}
            where={purposeCheck.where}
            nextText={purposeCheck.nextText}
            onClose={() => setPurposeCheck(null)}
            onContinue={() => { const run = purposeCheck.run; setPurposeCheck(null); run(); }}
          />
        </div>
      )}
      {/* 設定の外側（背景）を押すと設定を閉じる仕組みに、シートの中のタップが届かないようにする
          （畳んだ前の版を開こうとしたら設定ごと閉じていた・2026-10-05）。 */}
      {whatsNewOpen && allReleases && (
        <div onClick={(e) => e.stopPropagation()}>
          <WhatsNewSheet
            releases={allReleases}
            mode="all"
            layer="dialog"
            onClose={() => setWhatsNewOpen(false)}
            // 「開く ›」は設定から移れる画面だけ（いまはプロフィール・2026-11-23）。
            openTargets={onOpenProfile ? ['profile'] : []}
            onOpen={(target) => { if (target !== 'profile' || !onOpenProfile) return; setWhatsNewOpen(false); onOpenProfile(); }}
          />
        </div>
      )}
      {/* 🪙📊 トークンの使い方（設定の上に重ねる）。「トークンを追加」は設定を閉じてから開く（閉じたら設定に戻る）。
          有料プランの画面は設定の上に重なるので、シートだけ閉じて開く。 */}
      {mcpOpen && (
        <div onClick={(e) => e.stopPropagation()}>
          <McpConnectSheet onClose={() => setMcpOpen(false)} />
        </div>
      )}
      {usageOpen && (
        <div onClick={(e) => e.stopPropagation()}>
          <TokenUsageSheet
            from="settings"
            layer="dialog"
            onClose={() => setUsageOpen(false)}
            onAdd={() => { setUsageOpen(false); onClose?.(); openTokenSheet({ from: 'settings' }); }}
            onPlans={(reason) => { setUsageOpen(false); openPaywall(reason); }}
          />
        </div>
      )}
    </div>
  );
}
