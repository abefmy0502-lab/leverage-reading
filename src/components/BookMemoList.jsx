import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useBookMemos, memoDeleteFailMessage } from '../hooks/useBookMemos';
import { useAppDataCache } from '../state/AppDataCache';
import { useToast } from './Toast';
import { useHaptic } from '../hooks/useHaptic';
import { useConfirm } from './ConfirmDialog';
import { toMessage } from '../lib/errors';
import { summarizeCards } from '../lib/ai';
import { ensureAiConsent } from '../lib/aiConsent';
import { usePaywall } from '../state/PaywallContext';
import { MemoListSkeleton } from './Skeleton';
import EmptyState from './EmptyState';
import ErrorMessage from './ErrorMessage';
import { LIMITS } from '../lib/limits';
import ContextMenu from './ContextMenu';
import BookMemoCard from './BookMemoCard';
import BookMemoEditor from './BookMemoEditor';
import MemoReadThrough from './MemoReadThrough';
import { OverlayFallback } from './lazyParts';
import { BookOpen, BookOpenText, PencilLine, Pencil, Copy, Share, Send, Trash2, Sparkles, Target, ChevronDown, Check, Blend } from 'lucide-react';
import { btnGhost, btnGhostOff, btnLink, btnLinkQuiet } from '../styles/ui';
import MemoLinks from './MemoLinks';
import { openOverlap } from '../lib/overlap';
import NotifyOptInCard from './NotifyOptInCard';
import { useMemoLinkFinder } from '../hooks/useMemoLinkFinder';
import TagSuggest from './TagSuggest';
import { useTagSuggestions } from '../hooks/useTagSuggestions';
import { track } from '../lib/analytics';
import { requestOpenMemo } from '../lib/openMemo';
import { isLargeText } from '../lib/largeText';
import { buildMemoShareText } from '../lib/memoShareText';
import { shareTextOut } from '../lib/shareImage';
import { storeLinkFor } from '../lib/appStore';
import { campaignToken } from '../lib/storeCampaign';
import { SITE_URL } from '../lib/legalLinks';

// メモの並び順（'page' | 'created_desc'）を端末に覚える（2026-11-26）。読めない・書けない端末では「ページ順」。
const MEMO_SORT_KEY = 'orime.memoSort.v1';
function readMemoSort() {
  try {
    const v = localStorage.getItem(MEMO_SORT_KEY);
    return v === 'created_desc' ? 'created_desc' : 'page';
  } catch {
    return 'page';
  }
}
function writeMemoSort(v) {
  try { localStorage.setItem(MEMO_SORT_KEY, v); } catch { /* 覚えられなくても並びは変わる */ }
}

// 写真で共有は押したときに読む（一覧の読み込みを軽くする・2026-10-11）。
const ShareSheet = lazy(() => import('./ShareSheet'));

// SPEC §2（2026-09-26）: 「カード｜まとめ」の切替タブと、二段の並び替え・引用チップ・
// 点線の「新しいメモ」は撤去。メモはカード式が基本で、並び順は小さなメニュー 1 つ。
// まとめは一覧の下の「この本のまとめ」（折りたたみ）1 か所に寄せた。
// 新しいメモの入口は、本の詳細画面右下の「メモを書く」1 つだけ（二重の入口をなくす）。
const summaryTextarea = {
  width: '100%',
  minHeight: 240,
  maxHeight: 600,
  padding: 'var(--space-3)',
  fontSize: 'var(--text-read)',
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius)',
  background: 'var(--surface)',
  color: 'var(--text)',
  fontFamily: 'var(--font-read)', // まとめは「読む文章」（DESIGN §2）
  lineHeight: 1.6,
  resize: 'none',
  outline: 'none',
  boxSizing: 'border-box',
};

// 保存した新しいメモを送るときの下の空き（右下の「メモを書く」48＋12＋16＋「保存しました。」の知らせ 64）。
const NEW_MEMO_SCROLL_MARGIN = 'calc(var(--fab-live-h, var(--fab-h)) + var(--space-3) + var(--space-4) + var(--space-16))';

// 画面の下を覆っているもの（下の知らせ・右下の「メモを書く」・data-toast-above の欄）のいちばん上の端（無ければ Infinity）。
//   知らせは出てくる動き（中の transform）の途中でも、決まった位置にある入れ物（position: fixed）で測る。
function bottomCoverTop() {
  if (typeof document === 'undefined') return Infinity;
  let top = Infinity;
  const take = (node) => {
    if (!node) return;
    const r = node.getBoundingClientRect();
    if (r.height > 0 && r.top < top) top = r.top;
  };
  document.querySelectorAll('.toast-enter').forEach((item) => {
    let box = item.parentElement;
    while (box && box !== document.body && getComputedStyle(box).position !== 'fixed') box = box.parentElement;
    take(box && box !== document.body ? box : item);
  });
  document.querySelectorAll('[data-fab], [data-toast-above]').forEach((node) => {
    if (node.closest('[role="dialog"]')) return;
    take(node);
  });
  return top;
}

// 絞り込みのメニューの印（選んでいる行は ✓・ほかは同じ幅の空き）。
const menuCheck = (on) => (on ? <Check size={16} aria-hidden="true" /> : <span aria-hidden="true" style={{ display: 'inline-block', width: 16 }} />);

// まとめの保存は副ボタン（詳細画面の主ボタンは「メモを書く」1 つ・DESIGN §0）。
// 保存中は薄くせず btnGhostOff（DESIGN §5「押せないボタン」）。
const summarySaveBtn = (off) => (off ? btnGhostOff : btnGhost);


// 保存していない「この本のまとめ」の書きかけを端末に控える（画面を離れても消えない・2026-11-17 点検）。
const SUMMARY_DRAFT_KEY = 'orime.summaryDraft.v1:';
function readSummaryDraft(bookId) { try { return bookId ? localStorage.getItem(SUMMARY_DRAFT_KEY + bookId) : null; } catch { return null; } }
function writeSummaryDraft(bookId, text) { try { if (!bookId) return; if (text == null) localStorage.removeItem(SUMMARY_DRAFT_KEY + bookId); else localStorage.setItem(SUMMARY_DRAFT_KEY + bookId, text); } catch { /* ignore */ } }

function SummarySection({ bookId, bookTitle, cards = [], summaryText, onSaveSummary }) {
  const [text, setTextRaw] = useState(() => { const d = readSummaryDraft(bookId); return d != null && d !== (summaryText || '') ? d : (summaryText || ''); });
  const setText = (v) => { setTextRaw(v); writeSummaryDraft(bookId, v === (summaryText || '') ? null : v); };
  // 前に書きかけて閉じた文を戻したときだけ、そのことを言う（1 文字打つたびに出ていた・2026-11-25 点検）。
  const [restored, setRestored] = useState(() => { const d = readSummaryDraft(bookId); return d != null && d !== (summaryText || ''); });
  // 保存してある内容（変えていないときは「保存」を押せない見た目にする・2026-09-29）。
  const [savedText, setSavedText] = useState(summaryText || '');
  const dirty = text !== savedText;
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  // 失敗した操作（'save' | 'generate'）。エラーの「もう一度」で同じ操作をやり直す。
  const [errorKind, setErrorKind] = useState(null);
  const [generating, setGenerating] = useState(false);
  const flashTimerRef = useRef(null);
  const haptic = useHaptic();
  const toast = useToast();
  const confirm = useConfirm();

  // カードが2枚以上たまっていれば「カードからまとめを生成」を提案できる。
  const cardTexts = (cards || []).map((t) => String(t || '').trim()).filter(Boolean);
  const canGenerate = cardTexts.length >= 2;

  // 📝 カード→まとめ生成。既存のまとめがあれば上書き確認してから差し替える。
  // メモからまとめを作るはプランの機能（フリーミアム）。無料プランなら有料プランの画面を開く。
  const { requirePlan } = usePaywall();
  const handleGenerate = async () => {
    if (generating || !canGenerate) return;
    if (!requirePlan('メモからのまとめ作成')) return;
    // 🤝 はじめて AI に送るときの同意（lib/aiConsent.js）。やめたら何も変えない。
    if (!(await ensureAiConsent('cards_to_summary'))) return;
    if (text.trim()) {
      const ok = await confirm({
        title: 'メモからまとめを作りますか？',
        message: 'いまの「この本のまとめ」は、新しい内容に置き換わります。',
        confirmLabel: '作る',
      });
      if (!ok) return;
    }
    setGenerating(true);
    setErrorMsg('');
    try {
      const result = await summarizeCards({ title: bookTitle, cards: cardTexts });
      if (!result) {
        toast.error('まとめを作れませんでした。少し時間をおいて、もう一度お試しください。');
        return;
      }
      setText(result);
      haptic.success();
      toast.success('まとめを作りました。内容を確認して保存してください。');
    } catch (e) {
      // プランの案内（402）は有料プランの画面が開くので、ここには出さない。
      if (!(e?.notice && /^この AI 機能は/.test(e.message))) {
        setErrorMsg(toMessage(e, 'つながりを確かめて、もう一度お試しください。'));
        setErrorKind('generate');
      }
    } finally {
      setGenerating(false);
    }
  };

  // Reset local text only when the underlying book changes,
  // so unsaved typing is preserved when toggling tabs.
  useEffect(() => {
    const d = readSummaryDraft(bookId);
    setTextRaw(d != null && d !== (summaryText || '') ? d : (summaryText || ''));
    setRestored(d != null && d !== (summaryText || ''));
    setSavedText(summaryText || '');
    setErrorMsg('');
    setSavedFlash(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookId]);

  useEffect(() => () => {
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
  }, []);

  const handleSave = async () => {
    if (saving || !onSaveSummary || !dirty) return;
    setSaving(true);
    setErrorMsg('');
    try {
      await onSaveSummary(text);
      setSavedText(text);
      writeSummaryDraft(bookId, null);
      haptic.success();
      setSavedFlash(true);
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      flashTimerRef.current = setTimeout(() => setSavedFlash(false), 1000);
    } catch (e) {
      console.error('summary save error', e);
      setErrorMsg(toMessage(e, 'つながりを確かめて、もう一度お試しください。'));
      setErrorKind('save');
    } finally {
      setSaving(false);
    }
  };

  const label = saving ? '保存中…' : savedFlash ? '保存しました ✓' : '保存';

  return (
    // 文字ボタン・入力欄・保存の間は 12（DESIGN §1 グループ内のボタン同士）。
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      {/* 説明の補足文は置かない（DESIGN §0-6）。入力欄の案内文とこの文字ボタンで伝わる。 */}
      {canGenerate && (
        <button
          type="button"
          onClick={handleGenerate}
          disabled={generating}
          // 文字ボタン（DESIGN §5）。作成中は薄くせず、文字色だけ --text-3 に。
          style={{ ...btnLink, alignSelf: 'flex-start', padding: 0, gap: 'var(--space-1)', ...(generating ? { color: 'var(--text-3)', cursor: 'default' } : null) }}
        >
          <Sparkles size={16} aria-hidden="true" />
          {generating ? 'まとめを作っています…' : 'メモからまとめを作る'}
        </button>
      )}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.nativeEvent.isComposing) {
            e.preventDefault();
          }
        }}
        placeholder={'学んだこと、全体の感想、行動に移したいことなど'}
        style={summaryTextarea}
        maxLength={LIMITS.summaryMemo}
        aria-label="この本のまとめ"
      />
      {restored && dirty && !saving && <p style={{ margin: 'var(--space-2) 0 0', fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5 }}>前の書きかけを戻しました。まだ保存していません。</p>}
      {errorMsg && (
        // 題（何が起きたか）＋説明（どうすればいいか）。アイコンは付けない（DESIGN §5）。
        <ErrorMessage
          title={errorKind === 'generate' ? 'まとめを作れませんでした' : 'まとめを保存できませんでした'}
          description={errorMsg}
          actions={[{ label: 'もう一度', onClick: errorKind === 'generate' ? handleGenerate : handleSave }]}
        />
      )}
      <button
        type="button"
        onClick={handleSave}
        // 変えていないときは押せない見た目（薄くせず btnGhostOff・DESIGN §5「押せないボタン」）。
        disabled={saving || !dirty}
        style={summarySaveBtn(saving || !dirty)}
      >
        {label}
      </button>
    </div>
  );
}

// afterList: メモ一覧のすぐ下（「この本のまとめ」の上）に置く要素（本の詳細の「この本に相談する」・SPEC §2 の並び）。
// onShareMemo(memo): 「この一文をシェア」を親（本の詳細）の一文シェアのシートで開く。無ければこの一覧の中で開く。
// editFocusedMemo: focusMemoId のメモまで送ったあと、そのメモの編集を開く（振り返りの月ごとのメモを押したとき・2026-09-30）。
// books: 本棚の本（本と本がつながる＝ほかの本の書名・表紙に使う）。
// savedMemo: いま保存したメモ { id, bookId, text, nonce }（メモを書くシート・全画面の入力で保存したとき・App が渡す）。
//   ほかの本で似たことを書いていれば、一覧の上に「いま書いたメモと似たメモ」を 1 枚（次に保存するか、本を離れるまで）。
export default function BookMemoList({ bookId, bookTitle, bookAuthor = '', summaryText = '', onSaveSummary, onMakeAction, onShareMemo, afterList = null, focusMemoId = null, editFocusedMemo = false, onEditFocusedOpened, onWriteMemo, books = [], savedMemo = null, heading = null, purposeText = '', onMemoCreated = null }) {
  // 書きかけのまとめがあるときだけ、はじめから開く。最初に 1 回だけ決める（保存して控えが消えると欄が勝手に畳まれていた・2026-11-25 点検）。
  const [summaryOpenInit] = useState(() => { const d = readSummaryDraft(bookId); return d != null && d !== (summaryText || ''); });
  // 並び順は端末に覚える（本を開くたびに「ページ順」に戻っていた・2026-11-26）。
  const [sortBy, setSortByState] = useState(readMemoSort);
  const setSortBy = (v) => { setSortByState(v); writeMemoSort(v); };
  const [sortMenu, setSortMenu] = useState(null); // { x, y } | null
  // 📖 メモを通して読む（2026-10-18・MemoReadThrough）
  const [readThrough, setReadThrough] = useState(false);
  const [quoteOnly, setQuoteOnly] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingMemo, setEditingMemo] = useState(null);
  const [shareMemo, setShareMemo] = useState(null);
  // 直近に追加したメモ id — 1.5 秒だけ .just-added グローを当てる。
  const [justAddedId, setJustAddedId] = useState(null);
  const toast = useToast();
  const haptic = useHaptic();
  const confirm = useConfirm();
  const {
    memos,
    loading,
    error: loadError,
    refresh,
    isUsableBookId,
    createMemo,
    updateMemo,
    deleteMemo,
    restoreMemoFromSnapshot,
  } = useBookMemos(bookId, { sortBy });
  // 読み込み中の形は、最後に分かったメモの件数に合わせる（登録したばかりの本＝0 件なら「一行を残しましょう」の高さ）。
  //   分からない（null）ときは 3 件分。読み込み中は件数・並び替えの行、「この本に相談する」、「この本のまとめ」も
  //   見えない形で場所を取っておく（読み込み後に下が押し下げられて跳ねないように・2026-09-29）。
  const cache = useAppDataCache();
  const countHint = useMemo(() => cache?.getMemoCountHint?.(bookId) ?? null, [cache, bookId]);
  const waiting = loading && memos.length === 0;
  const hidden = { visibility: 'hidden' };
  // 空の案内の「メモを書く」（右下のボタンと同じメモを書くシートを開く・2026-09-30）。
  const emptyActions = onWriteMemo ? [{ label: 'メモを書く', variant: 'primary', onClick: onWriteMemo }] : [];

  const rootRef = useRef(null);

  // 🔎 振り返りの検索などから「このメモ」を指して開いたとき（focusMemoId）: 読み込めたら
  // そのメモまで送って、少しのあいだ栗色で示す（2026-09-29）。1 つの id につき 1 回だけ。
  const [focusedId, setFocusedId] = useState(null);
  const focusDoneRef = useRef(null);
  useEffect(() => {
    if (!focusMemoId || focusDoneRef.current === focusMemoId || loading) return undefined;
    if (!memos.some((m) => m.id === focusMemoId)) return undefined;
    focusDoneRef.current = focusMemoId;
    if (quoteOnly) setQuoteOnly(false);
    setFocusedId(focusMemoId);
    let reduce = false;
    try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { /* noop */ }
    const id = focusMemoId;
    let scrolled = false;
    const target = editFocusedMemo ? memos.find((m) => m.id === id) : null;
    const scrollTimer = setTimeout(() => {
      scrolled = true;
      const el = rootRef.current?.querySelector(`[data-memo-id="${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(String(id)) : String(id)}"]`);
      el?.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
      // 押して開いたメモは、そのまま編集を開く（閉じると、そのメモの位置に戻っている）。
      if (target) { openEditRef.current?.(target); onEditFocusedOpenedRef.current?.(); }
    }, 60);
    const glowTimer = setTimeout(() => setFocusedId((cur) => (cur === id ? null : cur)), 2400);
    // 送る前に片付けられたとき（StrictMode の二度呼び・quoteOnly の解除による再実行・アンマウント）は、
    // 「済んだ」印も戻して次の実行でもう一度送る（印だけ残ってタイマーが消え、送られないことがあった・2026-09-29）。
    // 送ったあとの片付け（メモの読み直しなど）では、印を残して送り直さない（読んでいる位置を奪わない）。
    return () => {
      clearTimeout(scrollTimer);
      if (!scrolled) {
        clearTimeout(glowTimer);
        focusDoneRef.current = null;
      }
    };
  }, [focusMemoId, memos, loading, quoteOnly, editFocusedMemo]);

  // 🔗 本と本がつながる（2026-10-01・SPEC §2）: 開いたメモ（検索などから示した・「続きを読む」で開いた）のカードの中と、
  //   いま保存したメモ（一覧の上の 1 枚）に、ほかの本で似たことを書いたメモを出す。使い始めたときにだけ自分のメモを全部読む。
  const [openLinkIds, setOpenLinkIds] = useState(() => new Set());
  useEffect(() => { setOpenLinkIds(new Set()); }, [bookId]);
  useEffect(() => {
    if (focusedId) setOpenLinkIds((prev) => (prev.has(focusedId) ? prev : new Set(prev).add(focusedId)));
  }, [focusedId]);
  const onExpandChange = (memo, expanded) => setOpenLinkIds((prev) => {
    const next = new Set(prev);
    if (expanded) next.add(memo.id); else next.delete(memo.id);
    return next;
  });
  const [localSaved, setLocalSaved] = useState(null);
  const [dismissedSaved, setDismissedSaved] = useState(null);
  const saved = (() => {
    const s = [savedMemo, localSaved].filter((x) => x && x.bookId === bookId && x.id).sort((a, b) => (b.nonce || 0) - (a.nonce || 0))[0] || null;
    return s && s.nonce !== dismissedSaved ? s : null;
  })();
  const { find: findLinks } = useMemoLinkFinder({ books, enabled: !!saved || openLinkIds.size > 0 });
  const savedLinks = useMemo(() => (saved ? findLinks({ text: saved.text, bookId, memoId: saved.id }) : []), [saved, findLinks, bookId]);
  const linksFor = (m) => (openLinkIds.has(m.id) ? findLinks({ text: m.text, bookId, memoId: m.id }) : null);

  // 🏷 タグの提案（2026-10-02・SPEC §2）: いま保存したメモに、自分のタグから合いそうなものを 1〜3 個。押すと付く・もう一度で外す。
  //   保存した 1 回ごとに 1 度だけ決める（hooks/useTagSuggestions.js）。× で閉じたら次に保存するまで出さない。
  const savedRow = saved ? memos.find((m) => m.id === saved.id) || null : null;
  const thisBook = useMemo(() => (books || []).find((b) => b.id === bookId) || null, [books, bookId]);
  const { suggestions: tagSuggestions, source: tagSource } = useTagSuggestions({ saved, book: thisBook, current: savedRow?.tags || [], books });
  const [dismissedTags, setDismissedTags] = useState(null);
  const [tagBusy, setTagBusy] = useState(null);
  // 押したらすぐ付いた形にする（楽観的）。保存に失敗したら元に戻して知らせる。{ id, tags } | null
  const [optimisticTags, setOptimisticTags] = useState(null);
  const appliedTags = optimisticTags && savedRow && optimisticTags.id === savedRow.id ? optimisticTags.tags : (savedRow?.tags || []);
  const toggleSuggestedTag = async (tag) => {
    if (!savedRow || tagBusy) return;
    const prev = appliedTags;
    const has = prev.includes(tag);
    const next = has ? prev.filter((t) => t !== tag) : [...prev, tag];
    setOptimisticTags({ id: savedRow.id, tags: next });
    setTagBusy(tag);
    haptic.light();
    // 付けるとメモのカードにタグの行が増えて背が伸び、合いそうなタグの下が知らせ・メモを書くの下に入っていた
    //   （2026-11-23 ui-critic）。伸びたあとに、保存したときと同じ送りでもう一度画面の中へ（見えていれば動かさない）。
    if (!has) revealNewMemo(savedRow.id, 120);
    try {
      await updateMemo(savedRow.id, { pageNumber: savedRow.pageNumber, text: savedRow.text, photoFile: null, tags: next, removePhotoFlag: false });
      if (!has) track('tag_suggest_added', { source: tagSource || 'local' });
    } catch (e) {
      setOptimisticTags({ id: savedRow.id, tags: prev }); // 元に戻す
      // 何が失敗したかを必ず先に（「保存しました。」の直後に理由だけが出ると、メモの保存が失敗したように読める）。
      // 理由は最初の 1 文だけ（390 幅の知らせで 2 行に収める）。
      const reason = (toMessage(e, '').match(/^[^。]*。/) || [''])[0];
      toast.error(`${has ? 'タグを外せませんでした。' : 'タグを付けられませんでした。'}${reason}`);
    } finally {
      setTagBusy(null);
    }
  };
  const showTagSuggest = !!saved && !!savedRow && saved.nonce !== dismissedTags && tagSuggestions.length > 0;
  const openLink = (book, memoId) => {
    if (book?.id) requestOpenMemo(book.id, memoId);
  };
  // 保存したメモへの案内（タグ・つながるメモ・通知）。top＝一覧の上に置くとき（下に余白）。
  const savedExtras = (top) => {
    const mb = top ? { marginBottom: 'var(--space-3)' } : null;
    return (
      <>
        {showTagSuggest && (!top || visibleMemos.length > 0) && (
          <TagSuggest
            suggestions={tagSuggestions}
            applied={appliedTags}
            busyTag={tagBusy}
            onToggle={toggleSuggestedTag}
            onDismiss={() => setDismissedTags(saved.nonce)}
            style={mb}
          />
        )}
        {savedLinks.length > 0 && (!top || visibleMemos.length > 0) && (
          <MemoLinks variant="saved" links={savedLinks} onOpen={openLink} onDismiss={() => setDismissedSaved(saved.nonce)} style={mb}
            onOverlap={() => openOverlap({ id: saved.id, text: saved.text, bookId }, savedLinks[0]?.hit?.memoId || null)} />
        )}
        {saved?.fromPhoto && <NotifyOptInCard where="ocr" primary={false} style={mb} />}
      </>
    );
  };

  const allTags = useMemo(() => {
    const s = new Set();
    memos.forEach((m) => (m.tags || []).forEach((t) => s.add(t)));
    return [...s];
  }, [memos]);

  const lastPageNumber = useMemo(() => {
    const nums = memos.map((m) => m.pageNumber).filter((n) => Number.isFinite(n));
    if (nums.length === 0) return '';
    return Math.max(...nums);
  }, [memos]);

  // 「📖 引用のみ」フィルタ: ページ番号が入っているメモ＝引用・抜き書きとみなす。
  // 並び（page / created_desc）は useBookMemos 側で済んでいるので順序は保たれる。
  const visibleMemos = useMemo(
    () => (quoteOnly ? memos.filter((m) => Number.isFinite(m.pageNumber)) : memos),
    [memos, quoteOnly]
  );
  const savedInList = !!savedRow && visibleMemos.some((m) => m.id === savedRow.id);

  // メモ本文をクリップボードへ。ページ番号があれば「(p.42)」を併記して引用作業を楽にする。
  // 📋 この本のまとめを 1 回でコピー（2026-10-18）
  const copySummary = async () => {
    const body = (summaryText || '').trim();
    if (!body) return;
    try {
      await navigator.clipboard.writeText(body);
      haptic.light();
      toast.success('コピーしました。');
    } catch {
      toast.error('コピーできませんでした。');
    }
  };

  const handleCopy = async (memo) => {
    const body = (memo?.text || '').trim();
    if (!body) {
      toast.error('コピーできる本文がありません。');
      return;
    }
    const text = Number.isFinite(memo.pageNumber) ? `${body} (p.${memo.pageNumber})` : body;
    try {
      await navigator.clipboard.writeText(text);
      haptic.light();
      toast.success('コピーしました。');
    } catch {
      toast.error('コピーできませんでした。');
    }
  };

  // 📤 このメモを文字で送る（LINE・メールなどへ・2026-12-19 オーナー「自分のメモを共有時に送られるように」）。
  //   押した直後に共有シートを開く（await を挟まない＝iPhone の Safari で開かなくなるのを防ぐ）。
  const handleSend = async (memo) => {
    const text = buildMemoShareText({
      memo,
      book: { title: bookTitle, author: bookAuthor },
      link: storeLinkFor(campaignToken('share', 'memo')) || SITE_URL,
    });
    if (!text) {
      toast.error('送れる本文がありません。');
      return;
    }
    haptic.light();
    const result = await shareTextOut(text, 'このメモを送る');
    if (result === 'shared') track('memo_share_text', { scope: 'one' });
    else if (result === 'copied') toast.info('この端末では送れないので、メモをコピーしました。');
    else if (result === 'failed') toast.error('送れませんでした。メモの「…」の「コピー」から写してください。');
  };

  // 🖼 この一文をシェア（一文カードのシートを、このメモを選んだ状態で開く）。本文が空のメモは
  // 導線が出ないので（コピー同様）ここでは到達しない想定だが、念のためガードする。
  const handleShare = (memo) => {
    if (!(memo?.text || '').trim()) {
      toast.error('共有できる本文がありません。');
      return;
    }
    haptic.light();
    if (onShareMemo) onShareMemo(memo);
    else setShareMemo(memo);
  };

  // 🎯 このメモを、その場で行動に変える（メモ本文＋ページを起点に紐づけ）。
  const handleMakeAction = async (memo) => {
    if (!onMakeAction || !(memo?.text || '').trim()) return;
    const ok = await onMakeAction(bookId, {
      text: memo.text,
      sourceMemoId: memo.id || null,
      sourcePage: memo.pageNumber ?? memo.page_number ?? null,
    });
    // 'exists'＝もう追加してある（知らせは App が出す）。文は短く 1 行に（「…期限は明日／です。」と割れていた・2026-11-27 点検）
    if (ok && ok !== 'exists') { haptic.success(); toast.success('行動に追加しました（期限は明日）'); }
  };

  const openEdit = (memo) => {
    setEditingMemo(memo);
    setEditorOpen(true);
  };
  const openEditRef = useRef(openEdit);
  openEditRef.current = openEdit;
  // 一度開いたら親に知らせる（戻ってきて一覧を作り直したときに、もう一度開かないように）。
  const onEditFocusedOpenedRef = useRef(onEditFocusedOpened);
  onEditFocusedOpenedRef.current = onEditFocusedOpened;
  const closeEditor = () => {
    setEditorOpen(false);
    setEditingMemo(null);
  };

  // opts.quiet: 「保存して次へ」で書き続けるとき。知らせ（トースト）は出さない（全画面の入力欄に重なるので、
  //   書く画面の「保存しました」で伝える・2026-09-29）。
  const handleCreate = async (payload, opts = {}) => {
    const result = await createMemo(payload);
    haptic.success();
    if (result?.id) setLocalSaved({ id: result.id, bookId, text: result.text ?? payload?.text ?? '', nonce: Date.now() });
    // 💡 重なりの発見（App の useOverlapDiscovery・2026-11-26）
    if (result?.id) onMemoCreated?.({ id: result.id, bookId, text: result.text ?? payload?.text ?? '' });
    if (opts.quiet) {
      if (result?.id) {
        setJustAddedId(result.id);
        setTimeout(() => setJustAddedId((cur) => (cur === result.id ? null : cur)), 1600);
      }
      return result;
    }
    // 🎯 保存直後に「行動にする」を 1 タップで提案し、キャプチャと行動を溶接する
    //    （読む→行動の最大リークを塞ぐ）。本文のあるメモかつ onMakeAction がある時だけ。
    const actionText = (result?.text ?? payload?.text ?? '').trim();
    if (onMakeAction && actionText && result?.id) {
      toast.show({
        type: 'success',
        // 「行動に追加」のボタンと並ぶので短く（390 幅で 2 行に折れていた・2026-09-30）。
        message: '保存しました。',
        duration: 6000,
        action: {
          label: '行動に追加',
          onClick: () => handleMakeAction({
            id: result.id,
            text: actionText,
            pageNumber: result.page_number ?? payload?.pageNumber ?? null,
          }),
        },
      });
    } else {
      toast.success('メモを保存しました。');
    }
    // 新着カードを 1.5 秒だけ淡くグロー（.just-added）— どこに入ったかを
    // 無音で示す。timeout で必ず class を外す（forwards の透明が固定される為）。
    if (result?.id) {
      setJustAddedId(result.id);
      setTimeout(() => setJustAddedId((cur) => (cur === result.id ? null : cur)), 1600);
      revealNewMemo(result.id);
    }
    return result;
  };

  // 📍 保存した新しいメモを画面の中まで送る（ページ順ではページの無いメモは一覧の最後に入り、光っても画面の外だった・
  //   2026-10-04）。並びは変えずに送るだけ。シートが閉じ終わってから（約 250ms）、見えていなければ下の「保存しました。」の
  //   知らせと右下の「メモを書く」の上まで（scroll-margin）。もう見えていれば動かさない（block: 'nearest'）。
  //   最初の送り（260ms）はシートが閉じきる前・知らせが出てくる途中のことがある（測った知らせの位置がまだ動いていて、
  //   送ったあとに知らせとメモを書くの下に入っていた・2026-11-23 点検）。そこで送ったあとも 1.8 秒まで 100ms ごとに見て、
  //   シートが閉じ・知らせが止まり・送りの動きも止まったところで、まだ隠れていればもう一度送る（多くても 2 回）。
  //   指で触る・ホイールを回したらやめる（本人が動かした位置を奪わない）。新しい送りが始まったら前の見直しはやめる。
  const revealSeqRef = useRef(0);
  const revealNewMemo = (id, delay = 260) => {
    const seq = ++revealSeqRef.current;
    let stopped = false;
    const stop = () => { stopped = true; };
    try {
      window.addEventListener('touchstart', stop, { once: true, passive: true });
      window.addEventListener('wheel', stop, { once: true, passive: true });
    } catch { /* ignore */ }
    const cleanup = () => {
      try {
        window.removeEventListener('touchstart', stop);
        window.removeEventListener('wheel', stop);
      } catch { /* ignore */ }
    };
    const findTarget = () => {
      const el = rootRef.current?.querySelector(`[data-memo-id="${typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(String(id)) : String(id)}"]`);
      return el ? (el.closest('[data-memo-group]') || el) : null;
    };
    const scrollerOf = (target) => {
      let sc = target.parentElement;
      while (sc && !(sc.scrollHeight > sc.clientHeight && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc = sc.parentElement;
      return sc;
    };
    // 今の位置で、知らせ・メモを書くの上 8 まで見えているか（上は送れる箱の上の端より下）。
    const isClear = (target, sc) => {
      const r = target.getBoundingClientRect();
      const box = sc ? sc.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
      const floor = Math.min(box.bottom, bottomCoverTop() - 8);
      return r.top >= box.top - 1 && r.bottom <= floor + 1;
    };
    const place = (target) => {
      let reduce = false;
      try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { /* noop */ }
      target.style.scrollMarginBottom = NEW_MEMO_SCROLL_MARGIN;
      // 'nearest' は、下の端が欄の中に入っていると下の空き（知らせ・メモを書く）を数えずに止まる（2026-10-12 点検）。
      //   下の空きまで入らないときは 'end'（空きを数える）で送る。上にはみ出しているときは今までどおり 'nearest'。
      let block = 'nearest';
      try {
        const sc = scrollerOf(target);
        const bottom = sc ? sc.getBoundingClientRect().bottom : window.innerHeight;
        // 実際に下を覆っているもの（「保存しました。」の知らせ・右下の「メモを書く」）の上端を測り、決まった空きより
        //   高ければその上 8 まで空ける（知らせが 2 行になる・文字が大きいと、決まった空きでは知らせの下に隠れていた・2026-11-23 点検）。
        const coverTop = bottomCoverTop();
        if (coverTop < bottom) {
          const need = Math.ceil(bottom - coverTop + 8);
          const now = parseFloat(getComputedStyle(target).scrollMarginBottom) || 0;
          if (need > now) target.style.scrollMarginBottom = `${need}px`;
        }
        const r = target.getBoundingClientRect();
        const margin = parseFloat(getComputedStyle(target).scrollMarginBottom) || 0;
        if (r.bottom + margin > bottom && r.top >= 0) block = 'end';
      } catch { /* ignore */ }
      try { target.scrollIntoView({ block, behavior: reduce ? 'auto' : 'smooth' }); } catch { /* ignore */ }
    };
    setTimeout(() => {
      if (seq !== revealSeqRef.current || stopped) { cleanup(); return; }
      const first = findTarget();
      if (!first) { cleanup(); return; }
      place(first);
      let last = null;
      let tries = 0;
      let again = 0;
      const check = () => {
        if (seq !== revealSeqRef.current || stopped || tries >= 18) { cleanup(); return; }
        tries += 1;
        const target = findTarget();
        if (!target) { cleanup(); return; }
        let snap = null;
        try {
          const sc = scrollerOf(target);
          const sheetOpen = !!document.querySelector('[role="dialog"][aria-modal="true"]');
          snap = { top: sc ? sc.scrollTop : window.scrollY, cover: Math.round(bottomCoverTop()), sheetOpen, clear: isClear(target, sc) };
        } catch { /* ignore */ }
        const settled = snap && last && !snap.sheetOpen && snap.top === last.top && snap.cover === last.cover;
        last = snap;
        if (settled) {
          if (snap.clear) { cleanup(); return; }
          if (again >= 2) { cleanup(); return; }
          again += 1;
          place(target);
          last = null;
        }
        setTimeout(check, 100);
      };
      setTimeout(check, 100);
    }, delay);
  };

  // 合いそうなタグ・つながるメモが少し遅れて出たら、保存したメモと合わせてもう一度画面の中へ（1 回の保存につき 1 回）。
  const extrasRevealedRef = useRef(null);
  const hasSavedExtras = savedInList && (showTagSuggest || savedLinks.length > 0);
  useEffect(() => {
    if (!hasSavedExtras || !saved?.nonce || extrasRevealedRef.current === saved.nonce) return;
    extrasRevealedRef.current = saved.nonce;
    // 先の送り（なめらかに動く間・約 0.5 秒）が終わってから。途中で重ねると先の送りの位置で止まった。
    revealNewMemo(saved.id, 800);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSavedExtras, saved?.nonce]);

  // 本の詳細の右下の「メモを書く」（App のメモを書くシート）で保存したメモ（savedMemo）も、一覧に入ったら同じように
  //   光らせて画面の中まで送る（2026-10-04）。1 回の保存（nonce）につき 1 回だけ。
  const revealedNonceRef = useRef(null);
  useEffect(() => {
    if (!savedMemo || savedMemo.bookId !== bookId || !savedMemo.id || !savedMemo.nonce) return;
    if (revealedNonceRef.current === savedMemo.nonce) return;
    if (!memos.some((m) => m.id === savedMemo.id)) return;
    revealedNonceRef.current = savedMemo.nonce;
    const id = savedMemo.id;
    if (quoteOnly && !memos.some((m) => m.id === id && Number.isFinite(m.pageNumber))) setQuoteOnly(false);
    setJustAddedId(id);
    // 片付けで消さない（memos が変わるたびにこの effect は走り直すので、ここで clearTimeout すると光が残り続ける）。
    setTimeout(() => setJustAddedId((cur) => (cur === id ? null : cur)), 1600);
    revealNewMemo(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedMemo?.nonce, savedMemo?.id, bookId, memos]);

  const handleUpdate = async (memoId, payload) => {
    const result = await updateMemo(memoId, payload);
    haptic.success();
    toast.success('メモを更新しました。');
    return result;
  };

  // Inner delete: snapshot, fire delete, show Undo toast. Used by both the
  // confirm-fronted handler (kebab/long-press menu) and the swipe gesture.
  const performDelete = (memo) => {
    const snapshot = { ...memo };
    let deleteFailed = false;
    let undoToastId = null;
    const deletionPromise = deleteMemo(memo.id).catch((e) => {
      // 消せなかったら「削除しました｜元に戻す」を下げて、知らせは 1 つだけ（2 つ並んでいた・2026-11-26）。
      if (undoToastId) toast.dismiss(undoToastId, { skipExpire: true });
      toast.error(memoDeleteFailMessage(e));
      deleteFailed = true;
      throw e;
    });
    // 元に戻すを押さなかったときに、拒否が誰にも受け取られないまま残らないように。
    deletionPromise.catch(() => {});
    undoToastId = toast.undo({
      message: snapshot.photoPath
        ? 'メモを削除しました。\n写真は元に戻せません。'
        : 'メモを削除しました。',
      onUndo: async () => {
        try {
          await deletionPromise.catch(() => {});
          // DELETE が失敗していたらメモは DB に健在 — 再 INSERT すると PK 重複で
          // 偽のエラーを出すため、Undo は no-op にする。
          if (deleteFailed) { toast.info('メモは削除されていません。'); return; }
          await restoreMemoFromSnapshot(snapshot);
          toast.info('削除を取り消しました。');
        } catch (e) {
          toast.error(toMessage(e, '元に戻せませんでした。'));
        }
      },
    });
  };

  // Confirmed delete (kebab "⋮" → 削除 / long-press menu → 削除).
  const handleDelete = async (memo) => {
    const ok = await confirm({
      title: 'このメモを削除しますか？',
      message: memo.photoPath
        // 内部の名前（Storage）は見せない。スワイプの確認と同じ文（2026-10-04）。
        ? '写真もいっしょに削除されます。元に戻しても、写真は戻りません。'
        : '削除したあと、少しの間は「元に戻す」で戻せます。',
      confirmLabel: '削除する',
      cancelLabel: 'キャンセル',
      danger: true,
    });
    if (!ok) return;
    performDelete(memo);
  };

  // Swipe-driven delete (gesture itself = intent, no confirm modal).
  // 例外: 写真付きメモだけは確認を挟む — Undo（取消）を押しても写真は
  // Storage から即削除されて戻らないため、誤スワイプ＝写真の恒久消失になる。
  const handleSwipeDelete = async (memo) => {
    if (memo.photoPath) {
      const ok = await confirm({
        title: 'このメモを削除しますか？',
        message: '写真もいっしょに削除されます。元に戻しても、写真は戻りません。',
        confirmLabel: '削除する',
        cancelLabel: 'キャンセル',
        danger: true,
      });
      if (!ok) return;
    }
    performDelete(memo);
  };

  // Long-press → ContextMenu state
  const [memoMenu, setMemoMenu] = useState(null); // { x, y, memo }

  const cardSection = !isUsableBookId ? (
    <div
      style={{
        padding: 'var(--space-4)',
        background: 'var(--surface)',
        border: '1px solid var(--separator)',
        borderRadius: 'var(--radius)',
        fontSize: 'var(--text-sub)',
        color: 'var(--text-2)',
        lineHeight: 1.6,
      }}
    >
      本を保存すると、メモを書けます。
    </div>
  ) : (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
      {/* 並べ替え・絞り込みは、並べ替える対象（メモ）ができてから出す。
          0 件の画面で最初に見えるのが「ページ順/新しい順/引用のみ」だと、
          書き始めのボタンがその下に埋もれる。 */}
      {/* 件数がまだ分からない（初めて開いた本）ときも、メモがある形で場所を取る（3 枚の形と同じ前提）。 */}
      {/* heading: 見出し「メモ」をこの行に置き、件数を見出しの右に小さく（「メモ」と「3 件」が 2 段に分かれていた・2026-10-16 ui-critic）。 */}
      {heading && !(memos.length > 0 || (waiting && countHint !== 0)) && (
        <h2 id={heading.id} style={{ ...heading.style, margin: 0, scrollMarginTop: 'var(--space-4)' }}>{heading.label}</h2>
      )}
      {(memos.length > 0 || (waiting && countHint !== 0)) && (
        // 行の高さ 44 は押せる範囲のため。見た目では見出しとカードに寄せる（グループ内は詰める）。
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)', margin: heading ? 'calc(-1 * var(--space-2)) 0 calc(-1 * var(--space-1))' : 'calc(-1 * var(--space-2)) 0' }}>
          {heading ? (
            <h2 id={heading.id} style={{ ...heading.style, margin: 0, display: 'flex', alignItems: 'baseline', gap: 'var(--space-2)', minWidth: 0, scrollMarginTop: 'var(--space-4)' }}>
              {heading.label}
              <span aria-hidden={waiting || undefined} style={{ fontSize: 'var(--text-meta)', fontWeight: 400, color: 'var(--text-3)', whiteSpace: 'nowrap', ...(waiting ? hidden : null) }}>
                {quoteOnly ? `ページ番号つき ${visibleMemos.length} 件` : `${memos.length} 件`}
              </span>
            </h2>
          ) : (
          <span aria-hidden={waiting || undefined} style={{ fontSize: 'var(--text-meta)', color: 'var(--text-3)', ...(waiting ? hidden : null) }}>
            {quoteOnly ? `ページ番号つき ${visibleMemos.length} 件` : `${memos.length} 件`}
          </span>
          )}
          {/* メモが 1 件のときは並べ替えるものが無いので「ページ順 ▾」を出さない（行の高さ 44 はそのまま・2026-10-10 第 9 回 総点検）。
              ページ番号つきだけに絞っているときは、外せるように出す。 */}
          {memos.length <= 1 && !quoteOnly && !waiting ? <span aria-hidden="true" style={{ minHeight: 'var(--tap-min)' }} /> : (
          <button
            type="button"
            onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setSortMenu({ x: r.right - 8, y: r.bottom + 4 }); }}
            aria-haspopup="menu"
            aria-hidden={waiting || undefined}
            tabIndex={waiting ? -1 : undefined}
            // 並べ替えは脇役なので栗色にしない（--text-2・栗色は「メモを書く」だけ・2026-10-16 ui-critic）。
            style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', minHeight: 'var(--tap-min)', padding: '0 0 0 var(--space-2)', background: 'none', border: 'none', color: 'var(--text-2)', fontSize: 'var(--text-sub)', fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', ...(waiting ? hidden : null) }}
          >
            {sortBy === 'page' ? 'ページ順' : '新しい順'}{quoteOnly ? '・ページ番号つき' : ''}
            <ChevronDown size="1.1em" aria-hidden="true" style={{ flexShrink: 0 }} />
          </button>
          )}
        </div>
      )}

      {waiting && countHint !== 0 && <MemoListSkeleton rows={countHint == null ? 3 : Math.min(countHint, 5)} />}
      {/* 0 件と分かっている本: 読み込み後に出る空の案内と同じ高さで待つ（見えない形） */}
      {waiting && countHint === 0 && (
        <div aria-hidden="true" style={hidden}>
          <EmptyState icon={<PencilLine size={32} strokeWidth={1.5} aria-hidden="true" />} title="心が動いた一行を残しましょう" actions={emptyActions} />
        </div>
      )}

      {/* 読み込みに失敗したときは、空（「一行を残しましょう」）と見せずにやり直しを出す。 */}
      {!loading && memos.length === 0 && loadError && (
        <ErrorMessage
          title="メモを読み込めませんでした"
          description="つながりを確かめて、もう一度お試しください。"
          actions={[{ label: 'もう一度', onClick: () => refresh() }]}
        />
      )}

      {!loading && memos.length === 0 && !loadError && (
        // メモが 0 件の間は、入口はここの「メモを書く」1 つ（右下の浮いたボタンは出さない・SPEC §2・2026-09-30）。
        // 空の案内は上下にゆとりを持たせる（EmptyState の上下 24＋次のまとまりとの間 24＝下 48・DESIGN §1 の空状態）。
        <EmptyState
          icon={<PencilLine size={32} strokeWidth={1.5} aria-hidden="true" />}
          title="心が動いた一行を残しましょう"
          actions={emptyActions}
        />
      )}

      {!loading && memos.length > 0 && quoteOnly && visibleMemos.length === 0 && (
        <EmptyState
          icon={<BookOpen size={32} strokeWidth={1.5} aria-hidden="true" />}
          title="ページ番号つきのメモはまだありません"
          actions={[{ label: 'すべてのメモを表示', onClick: () => setQuoteOnly(false), variant: 'secondary' }]}
        />
      )}

      {/* 保存したメモが一覧に見えていないとき（絞り込み中など）だけ、いちばん上に置く。 */}
      {!savedInList && savedExtras(true)}

      {visibleMemos.length > 0 && (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
        {visibleMemos.map((m) => {
          const card = (
          <BookMemoCard
            key={m.id}
            memo={m}
            highlight={m.id === focusedId ? 'focus' : m.id === justAddedId}
            onEdit={openEdit}
            onSwipeDelete={handleSwipeDelete}
            // 長押しと「…」で同じメニュー（編集・コピー・行動に追加・この一文をシェア・削除・2026-09-30）。
            onLongPress={(payload) => setMemoMenu(payload)}
            links={linksFor(m)}
            onExpandChange={onExpandChange}
            onOpenLink={openLink}
          />
          );
          // 🏷 いま保存したメモのすぐ下に、合いそうなタグ・つながるメモ・通知の案内（2026-10-12 点検: 一覧の上だと、
          //   どのメモの話か分からず、保存したメモは下の知らせに隠れていた）。メモと案内をまとめて画面の中へ送る（data-memo-group）。
          if (!savedInList || m.id !== savedRow.id) return card;
          return (
            // メモと案内の間は 8・次のメモまでは 24（どのメモに付いた案内か、余白で分かるように・ui-critic）。
            <div key={m.id} data-memo-group="" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', marginBottom: hasSavedExtras || saved?.fromPhoto ? 'var(--space-3)' : 0 }}>
              {card}
              {savedExtras(false)}
            </div>
          );
        })}
      </div>
      )}
      {/* 📖 メモが 2 件以上あるときだけ、一覧の下に「メモを通して読む」（1 冊のメモをページ順に 1 枚で読み返す・2026-10-18）。
          （AI への指示文は 2026-10-21 に本の詳細の「…」へ移した）。 */}
      {!loading && memos.filter((m) => (m.text || '').trim()).length >= 2 && (
      <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 'var(--space-4)', marginLeft: 'calc(-1 * var(--space-1))' }}>
      {memos.filter((m) => (m.text || '').trim()).length >= 2 && (
        <button
          type="button"
          onClick={() => { haptic.light(); setReadThrough(true); }}
          aria-haspopup="dialog"
          style={{ ...btnLinkQuiet, display: 'inline-flex', alignItems: 'center', gap: 'var(--space-2)' }}
        >
          <BookOpenText size="1.1em" aria-hidden="true" />メモを通して読む
        </button>
      )}
      </div>
      )}
    </div>
  );

  // 保存先（onSaveSummary）が無い呼び出しでは「この本のまとめ」を出さない（呼び出し側はどちらも渡している）。
  const summarySection = onSaveSummary ? (
    <SummarySection bookId={bookId} bookTitle={bookTitle} cards={memos.map((m) => m.text)} summaryText={summaryText} onSaveSummary={onSaveSummary} />
  ) : null;

  return (
    <div ref={rootRef} style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-6)' }}>
      {cardSection}

      {/* 「この本に相談する」などはメモが 1 件以上あるときだけ（材料が無いと相談しても答えられない）。 */}
      {memos.length > 0 && afterList}
      {waiting && countHint !== 0 && afterList && <div aria-hidden="true" style={hidden}>{afterList}</div>}

      {/* この本のまとめ（旧「まとめ」タブ）。一覧の下に 1 か所だけ・普段は畳む。
          畳む見出しは DESIGN §5: 高さ 48・右端にシェブロン（開くと回る）・list-style なし。 */}
      {/* 読み込み中は同じ高さの見えない形で場所を取る（メモの一覧が入ったときに、まとめが下へ押し下げられて見えないように・
          読み込み後に 48 の見出しが足されて下が跳ねないように）。 */}
      {summarySection && loading && (
        <div aria-hidden="true" style={{ ...hidden, minHeight: 'var(--btn-h)', boxSizing: 'content-box', border: '1px solid var(--separator)', borderRadius: 'var(--radius)' }} />
      )}
      {summarySection && !loading && (
        // 「コピー」は summary の中に入れない（VoiceOver は summary を 1 つのボタンとして読み、中のボタンに届かない・2026-10-18 ui-critic）。
        // 畳みの箱を相対の箱で包み、コピーはその右上（シェブロンの左）に重ねる。summary はその幅を右に空ける。
        <div style={{ position: 'relative' }}>
        {/* 保存していない書きかけがあれば開いておく（2026-11-17）。 */}
        <details open={summaryOpenInit || undefined} style={{ background: 'var(--surface)', border: '1px solid var(--separator)', borderRadius: 'var(--radius)', padding: '0 var(--space-4)' }}>
          <summary style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)', minHeight: 'var(--btn-h)', fontSize: 'var(--text-body)', fontWeight: 600, color: 'var(--text)', cursor: 'pointer', listStyle: 'none' }}>
            {/* 題は割らない・右の一言は残りの幅で … に切る（文字最大で「この本のま／とめ」と割れていた・2026-10-11 点検）。 */}
            <span style={{ whiteSpace: 'nowrap', flexShrink: 0 }}>この本のまとめ</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', gap: 'var(--space-2)', minWidth: 0, flex: '1 1 auto' }}>
              {/* 文字が大きいときは右の一言を出さない（「…」だけが残って読めない・lib/largeText）。書いてあればコピーの空き */}
              {(summaryText || '').trim()
                ? <span aria-hidden="true" style={{ width: '5em', flexShrink: 0 }} />
                : (!isLargeText() && <span style={{ fontSize: 'var(--text-meta)', fontWeight: 400, color: 'var(--text-3)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>まだありません</span>)}
              <ChevronDown size="1.2em" aria-hidden="true" className="fold-chevron" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
            </span>
          </summary>
          <div style={{ paddingBottom: 'var(--space-4)' }}>{summarySection}</div>
        </details>
        {/* 書いてあれば、畳んだままの行から 1 回でコピー（2026-10-18 オーナー「この本のまとめをワンクリックでコピー」） */}
        {(summaryText || '').trim() && (
          <button
            type="button"
            onClick={copySummary}
            aria-label="この本のまとめをコピー"
            style={{ position: 'absolute', top: 0, right: 'calc(var(--space-4) + 1.2em + var(--space-2))', height: 'var(--btn-h)', display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', padding: '0 var(--space-1)', background: 'none', border: 'none', color: 'var(--accent)', fontSize: 'var(--text-sub)', fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap' }}
          >
            <Copy size="1.1em" aria-hidden="true" style={{ flexShrink: 0 }} />コピー
          </button>
        )}
        </div>
      )}

      {readThrough && (
        <MemoReadThrough title={bookTitle} purpose={purposeText} memos={memos} summary={summaryText} onClose={() => setReadThrough(false)} />
      )}

      {sortMenu && (
        <ContextMenu
          x={sortMenu.x}
          y={sortMenu.y}
          onClose={() => setSortMenu(null)}
          // DESIGN §5「絞り込みのメニュー」: 選んでいる行に ✓、ほかの行は同じ幅の空き（行ごとの絵のアイコンは付けない・
          // 振り返りの「すべての種類 ▾」と同じ作法・2026-10-04）。「ページ番号つきだけ」はもう一度押すと外れる。
          items={[
            { label: 'ページ順', icon: menuCheck(sortBy === 'page'), onClick: () => setSortBy('page') },
            { label: '新しい順', icon: menuCheck(sortBy === 'created_desc'), onClick: () => setSortBy('created_desc') },
            { label: 'ページ番号つきだけ', icon: menuCheck(quoteOnly), onClick: () => setQuoteOnly((v) => !v) },
          ]}
        />
      )}

      {memoMenu && (
        <ContextMenu
          x={memoMenu.x}
          y={memoMenu.y}
          onClose={() => setMemoMenu(null)}
          items={[
            { label: '編集', icon: <Pencil size="1.1em" aria-hidden="true" />, onClick: () => openEdit(memoMenu.memo) },
            { label: 'コピー', icon: <Copy size="1.1em" aria-hidden="true" />, onClick: () => handleCopy(memoMenu.memo) },
            ...(onMakeAction && (memoMenu.memo?.text || '').trim()
              ? [{ label: '行動に追加', icon: <Target size="1.1em" aria-hidden="true" />, onClick: () => handleMakeAction(memoMenu.memo) }]
              : []),
            // 🔗 重なり（2026-11-25）: このメモに、ほかの本のメモや学びを重ねて、自分の答えを残す。
            ...((memoMenu.memo?.text || '').trim()
              ? [{ label: '重ねて考える', icon: <Blend size="1.1em" aria-hidden="true" />, onClick: () => { const m = memoMenu.memo; openOverlap({ id: m.id, text: m.text, bookId }); } }]
              : []),
            ...((memoMenu.memo?.text || '').trim()
              ? [{ label: 'この一文を写真で共有', icon: <Share size="1.1em" aria-hidden="true" />, onClick: () => handleShare(memoMenu.memo) }]
              : []),
            // 📤 文のまま送る（2026-12-19）。写真で共有のすぐ下。
            ...((memoMenu.memo?.text || '').trim()
              ? [{ label: 'このメモを送る', icon: <Send size="1.1em" aria-hidden="true" />, onClick: () => handleSend(memoMenu.memo) }]
              : []),
            { label: '削除', icon: <Trash2 size="1.1em" aria-hidden="true" />, destructive: true, onClick: () => handleDelete(memoMenu.memo) },
          ]}
        />
      )}

      {editorOpen && (
        <BookMemoEditor
          bookTitle={bookTitle}
          bookId={bookId}
          books={books}
          initial={editingMemo}
          defaultPageNumber={
            !editingMemo && Number.isFinite(lastPageNumber) ? lastPageNumber + 1 : ''
          }
          allTags={allTags}
          onClose={closeEditor}
          onCreate={handleCreate}
          onUpdate={handleUpdate}
        />
      )}

      {shareMemo && (
        <Suspense fallback={<OverlayFallback />}>
          <ShareSheet
            book={{ id: bookId, title: bookTitle, author: bookAuthor }}
            memos={memos}
            initialMemoId={shareMemo.id}
            onClose={() => setShareMemo(null)}
          />
        </Suspense>
      )}
    </div>
  );
}
