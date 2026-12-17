// 📷 写真で共有 — Strava のように、撮った写真の上に読書の記録（と一文）を重ねて、1 タップで共有する。
// （旧「一文をシェア」も同じシート。メモの「…」から開くと、その一文を選んだ「一文」の見せ方で開く。）
//
// 開いた時点で、いちばんよい 1 枚を描き終えておく＝そのまま「共有する」を押すだけ:
//   写真あり（選ぶシートでカメラ・写真）… 写真＋記録（書名・著者・メモの件数／実行した行動）＋いちばん新しいメモの一文
//                              （読書中の本はメモがあれば「心に残った一文」から・日付は既定で入れない・2026-10-09）
//                              （重ね方・形は前に選んだもの＝端末に覚える）
//   写真なし（選ぶシートの「写真なし」・画像で共有）… 表紙がある本は「表紙の色」（ぼかした表紙を敷いた地＋表紙）、無ければ紙
//   メモから                … 紙＋その一文
// 変えたいときだけ:
//   どの本？（ホームから開いたとき）… 今月／（12 月だけ）今年／読書中・読了の本を 1 タップで切り替え
//   画像に入れる一文（行）           … いま重ねている一文と「変える ›」。押すと一覧（記録では「一文を入れない」も・長いメモは 1 文ずつ・2026-11-15・QuotePickerSheet）
//   重ね方（見せ方）                 … 記録／数字（大きな数字を縦に積む）／一文／雑誌（本 1 冊でメモがあるときだけ・2026-10-09）。
//                                      小さな見本を押す・プレビューを左右にスワイプ
//   形                               … 投稿 4:5 ／ ストーリー 9:16（どちらも SNS で切られない範囲に文字を置く）
//   地                               … 写真（撮り直す・アルバムから選ぶ）／紙／夜／表紙の色／透明（ステッカー）
// orime のロゴはどの 1 枚にも必ず入る（隠せない・2026-10-05 オーナー裁定）。
// 大きくして直したいとき（2026-10-01）: プレビューを押す／「編集」→ 全画面の編集画面（ShareEditor.jsx）。
//   写真を指で動かす・拡大、自分の言葉を入れる（形 4 つ・指で動かす・大きさ）、表示する項目のスイッチ。
//   表示する項目（隠した項目）は端末に覚えて次の共有でも使う。言葉は覚えない（その 1 枚だけ）。
// 画像に入るのは、本人が画面で見ている情報だけ（書名・著者・日付・件数・一文・入れた言葉・orime のロゴ）。
// 写真は端末の中だけで描く（どこにも送らない・アップロードしない）。
// 選んだ重ね方・形は端末に覚える（orime.share.prefs）。地はアプリを開いている間だけ（写真そのものは覚えない）。
// 書き出す画像は幅 1080・写真は JPEG（0.92）・紙や夜・透明は PNG（shareImageType）。
//
// props:
//   book            … 開いた本 { id, title, author, cover, totalPages, status, doneDate, startDate, actions, leverageMemo }
//   books           … 本棚の本（上の行の「写真で共有」から開いたとき＝「どの本？」の切り替えと今月の数字に使う）
//   memos           … book のメモ（無ければこのシートで読み込む）
//   initialMemoId   … 先に選んでおくメモ（メモの「…」→「この一文をシェア」）
//   initialPhotoFile… カメラで撮った写真（ホーム・本の詳細・読了の入口）
//   initialSubject  … { kind: 'book', bookId } | { kind: 'month' } | { kind: 'year' }（省略時は book、無ければ pickShareSubject）
//                     今年は 12 月で今年の読了が 1 冊以上のときだけ（それ以外は今月にする・2026-10-08）
// 今月・今年の共有の文には「#10月読了本」「#2026年の読書」を添える（画像には入れない・shareHashtags）。
//   from            … 計測用の入口の名前（home / review / consult / detail / done / focus / memo / menu）
//   onClose

import { primeKeyboard } from '../lib/primeKeyboard';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, TextQuote, CalendarDays, CalendarRange, ChevronDown, ChevronRight, Check, SlidersHorizontal, Camera, Type } from 'lucide-react';
import BottomSheet from './BottomSheet';
import SegThumb from './SegThumb';
import ErrorMessage from './ErrorMessage';
import ContextMenu from './ContextMenu';
import ShareEditor from './ShareEditor';
import QuotePickerSheet from './QuotePickerSheet';
import { SkeletonBlock } from './Skeleton';
import { MiniCover } from './BookCards';
import { useToast } from './Toast';
import { useHaptic } from '../hooks/useHaptic';
import { useBookMemos } from '../hooks/useBookMemos';
import { useReadingSessions } from '../hooks/useReadingSessions';
import { shareReadingNote, secondsWithin } from '../lib/readingTime';
import { rangeSeconds, monthRange, yearRange } from '../lib/readingStats';
import { useAuth } from '../hooks/useAuth';
import { useProfile } from '../hooks/useProfile';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { toMessage } from '../lib/errors';
import { checkSharePhoto, canUseNativePhoto, pickNativePhoto, photoPickErrorText, photoFailAction, PHOTO_FAIL_TOAST_MS } from '../lib/sharePhotoPick';
import { track, EVENTS } from '../lib/analytics';
import { SITE_URL } from '../lib/legalLinks';
import { appNow } from '../lib/appNow';
import { monthMemoCache, yearMemoCache } from '../lib/shareMemoCache';
import {
  drawShareCard, canvasToBlob, prepareCover, prepareFonts, prepareLogo, loadPhotoFile, filmPhoto,
} from '../lib/shareCard';
import { buildShareText, shareFilename, FORMATS } from '../lib/shareCardLayout';
import {
  pickShareSubject, subjectChoices, hasFinishedThisMonth, bookRecord, monthRecord, yearRecord, yearChoiceAllowed, orderQuoteCandidates,
  orderYearQuoteCandidates, shareHashtags, yearMemoCountFor, quoteText,
  availableVariants, defaultVariant, buildRecordShareText, fmtStamp, fmtMagazineStamp,
  shareItemsFor, applyShareItems, shareVisibility, readHiddenItems, writeHiddenItems,
  readSharePrefs, writeSharePrefs, stepVariant,
} from '../lib/shareOverlay';
import { phraseDisplayText } from '../lib/sharePhrase';
import { shareImage, saveImage } from '../lib/shareImage';
import { storeLinkFor } from '../lib/appStore';
import { shareCampaign } from '../lib/storeCampaign';
import { btnPrimary, btnPrimaryOff, btnLink, btnLinkQuiet } from '../styles/ui';
// 指で使う端末か（キーボードを先に開くのはこのときだけ・パソコンでは要らない）。
const coarsePointer = () => { try { return window.matchMedia('(pointer: coarse)').matches; } catch { return false; } };

// 「どの本？」の行の左右をふわっと消す（選んだ本へ送られて開いたとき、左端に前のチップの切れ端が残っていた・2026-10-11）。
//   左は 8 まで透明・16 で不透明（送っていないときの最初のチップは左の余白 16 から始まるので消えない）。
const SUBJECT_ROW_MASK = 'linear-gradient(90deg, transparent 0, transparent var(--space-2), black var(--space-4), black 90%, transparent 100%)';

const FORMAT_OPTIONS = [
  { v: 'post', label: '投稿', aria: '投稿（4:5）' },
  { v: 'story', label: 'ストーリー', aria: 'ストーリー（9:16）' },
];
// 重ね方の名前は、押す前に中身が分かる言葉で（2026-10-08 オーナー「記録、数字という意味が伝わりにくい」）。
// コードの名前（record / stats / quote）と端末に覚える値は変えない。
// 雑誌（magazine・2026-10-09）＝大きな引用＋続きの文＋右の本のカード（本 1 冊でメモがあるときだけ）。
const VARIANT_LABELS = { record: '書名と数字', stats: '大きな数字', quote: '心に残った一文', magazine: '雑誌' };
// 見本の下の名前は、決まった切れ目で 2 行まで（列が狭くても「心に／残った／一文」の 3 行にしない・行は割らない・2026-10-10）。
const VARIANT_LINES = { record: ['書名と', '数字'], stats: ['大きな', '数字'], quote: ['心に残った', '一文'], magazine: ['雑誌'] };
// フィルム＝写真の色を端末の中で整えた地（彩度を少し落とし・温かく・黒を少し持ち上げる・2026-10-08）。写真があるときだけ。
const STYLE_LABELS = { photo: '写真', film: 'フィルム', paper: '紙', night: '夜', cover: '表紙の色', sticker: '透明' };
const BG_OPTIONS = ['paper', 'night', 'cover', 'sticker'];
const NO_COVER = { image: null, tone: null };
// プレビューを左右に振ったとみなす距離（これより短い・縦に近い動きは「押した」）。
const SWIPE_PX = 40;

// 🧪 開発専用（お試しモード）: &share=slow で画像を作っている途中、&share=fail で作れなかったときの表示を撮る。
// 本番は import.meta.env.DEV=false で常に null。
const DEMO_SHARE = import.meta.env.DEV && import.meta.env.VITE_DEMO === 'true' && typeof window !== 'undefined'
  ? new URLSearchParams(window.location.search).get('share')
  : null;

// 地はアプリを開いている間だけ覚える（写真そのものは覚えない）。null＝まだ選んでいない（自動で決める）。
// 形は端末にも覚える（readSharePrefs）。端末に書けないときは、ここだけで覚える。
const session = { style: null, format: 'post' };

// 表示する項目（隠した項目）は端末に覚える（private ブラウズ・保存できない端末では毎回すべて出す）。
function safeStorage() {
  try { return typeof window !== 'undefined' ? window.localStorage : null; } catch { return null; }
}

// プレビューの高さ（シートが 1 画面に収まるように・形が変わっても高さは同じ）。
//   重ね方の見本の名前（2 行）まで下の固定の欄の上に収まる高さ（390×844 で名前が欄に隠れていた・2026-11-18 ui-critic）。
const PREVIEW_H = 'min(23vh, 208px)';
// 見せ方の見本の高さ（幅は形に合わせる）。
const THUMB_H = 64;

// 選んでいる状態は中立の見た目（DESIGN §3-1 の --fill＝選択中の面・--text の輪）。栗色は主ボタンと文字ボタンだけに
// 残し、「共有する」がいちばん目立つようにする（2026-09-30 ui-critic）。
const SELECTED_RING = '0 0 0 2px var(--surface), 0 0 0 4px var(--text)';
// 形の切り替え（投稿／ストーリー）＝ iOS のセグメント（DESIGN §5「セグメント」・2026-10-10 ui-critic）。
//   --fill の溝の中に 2 つ並べ、選んでいる方だけ --surface の面。太さは 600 のまま変えない（選ぶたびに幅が変わって跳ねない）。
//   選んだ面は --seg-on（明るい設定は --surface・暗い設定は溝より 1 段明るい面）。暗い設定で --surface だと溝より暗く凹んで見えた（2026-10-10 ui-critic）。
// 選んだ面は SegThumb（face-strong）が描いて押した所へ滑る（2026-10-28）。ボタン自身は透明。
const segTrack = { display: 'flex', flexDirection: 'column', gap: 'var(--space-1)', padding: 'var(--space-1)', background: 'var(--fill)', borderRadius: 'var(--radius)', position: 'relative' };
const segBtn = (on) => ({
  minHeight: 'var(--tap-min)', // 押せる範囲 44 のまま（溝の内側 2 はその外）
  padding: '0 var(--space-3)',
  border: 'none',
  borderRadius: 'calc(var(--radius) - var(--space-1))', // 溝の角丸と同心（溝の内側の余白ぶん小さく）
  background: 'transparent',
  // 選んだ側の面と細い縁（暗い設定で溝と面の差が小さく、どちらを選んでいるか見分けにくかった・2026-10-11 ui-critic）は SegThumb が描く。
  boxShadow: 'none',
  position: 'relative',
  zIndex: 1,
  color: on ? 'var(--text)' : 'var(--text-2)',
  fontFamily: 'inherit',
  fontSize: 'var(--text-sub)',
  fontWeight: 600,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
});
const swatchLabel = (on) => ({ fontSize: 'var(--text-meta)', lineHeight: 1.2, fontWeight: on ? 600 : 400, color: on ? 'var(--text)' : 'var(--text-2)', whiteSpace: 'nowrap' });
const ring = (on) => (on ? SELECTED_RING : 'inset 0 0 0 1px var(--border)');
// 透明の見本・プレビューの地（暗い市松＝白い文字が見える。画像には入らない）。
const checker = (size) => `repeating-conic-gradient(var(--share-sticker-backdrop-a) 0% 25%, var(--share-sticker-backdrop-b) 0% 50%) 50% / ${size}px ${size}px`;
// 「どの本？」のチップ（選ぶためのチップ 44）。選んでいる本は DESIGN §5 の選ぶチップと同じ --accent-soft の面＋--accent/600
//   （2026-10-11 リリース前の採点で統一・以前は --fill の面＋--border の枠）。幅は文字の大きさに合わせて 12em まで。
const subjectChip = (on) => ({
  display: 'inline-flex',
  alignItems: 'center',
  gap: 'var(--space-2)',
  flexShrink: 0,
  minHeight: 'var(--tap-min)',
  maxWidth: 'min(100%, 12em)',
  padding: 'var(--space-1) var(--space-3) var(--space-1) var(--space-1)',
  borderRadius: 'var(--radius)',
  // 押せる枠は 3:1 の --border・選んだ本は枠もアクセント（DESIGN §3・2026-11-23 ui-critic）。
  border: on ? '1px solid var(--accent)' : '1px solid var(--border)',
  background: on ? 'var(--accent-soft)' : 'transparent',
  color: on ? 'var(--accent)' : 'var(--text)',
  fontFamily: 'inherit',
  fontSize: 'var(--text-sub)',
  fontWeight: on ? 600 : 400,
  cursor: 'pointer',
  scrollSnapAlign: 'start',
});
// 見せ方の見本（押せる範囲は見本＋名前・選んでいるものは --text の輪）。
const thumbBtn = {
  display: 'inline-flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 'var(--space-2)',
  padding: 'var(--space-1)',
  minWidth: 'var(--tap-min)',
  border: 'none',
  background: 'transparent',
  borderRadius: 'var(--radius)',
  fontFamily: 'inherit',
  cursor: 'pointer',
};

// 写真の形と大きさを確かめる（HEIC は大きさだけ）は lib/sharePhotoPick.js の checkSharePhoto（選ぶシートと同じ）。

function monthStartIso(now = new Date()) {
  return new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
}

// 今月書いたメモ（今月の数字と一文の候補）。「今月」を選んだときだけ読む。アプリを開いている間は覚えておく
// （メモが動いたら捨てる＝lib/shareMemoCache.js）。
function useMonthMemos(enabled, now) {
  const { user } = useAuth();
  const key = `${user?.id || ''}|${monthStartIso(now)}`;
  const [state, setState] = useState(() => monthMemoCache.get(key) || { memos: [], loading: !!enabled });
  useEffect(() => {
    if (!enabled) return undefined;
    const hit = monthMemoCache.get(key);
    if (hit) { setState(hit); return undefined; }
    if (!isSupabaseConfigured || !user?.id) { setState({ memos: [], loading: false }); return undefined; }
    let alive = true;
    setState((s) => ({ ...s, loading: true }));
    (async () => {
      const { data, error } = await supabase
        .from('book_memos')
        .select('id, text, book_id, page_number, photo_path, created_at')
        .eq('user_id', user.id)
        .gte('created_at', monthStartIso(now))
        .order('created_at', { ascending: false })
        .limit(500);
      if (!alive) return;
      const memos = error ? [] : (data || []).map((m) => ({
        id: m.id, text: m.text || '', bookId: m.book_id, pageNumber: m.page_number ?? null, photoPath: m.photo_path || null, createdAt: m.created_at,
      }));
      const next = { memos, loading: false };
      if (!error) monthMemoCache.set(key, next);
      setState(next);
    })();
    return () => { alive = false; };
  }, [enabled, key, user?.id]);
  return state;
}

// 今年書いたメモ（今年の数字と「いちばん残した一文」の候補・2026-10-08）。「今年」を選んだときだけ読む。
// 一文を決めるのに、思い出しカードで「覚えた」を押した回数（recall_count）も読む。件数は数え上げ（読む上限より多い人のため）。
// recall_count・source_type の列が無い古い DB では外して読み直す（覚えた回数は 0 として扱う）。
// 読めなかったときは error（数字の欠けた 1 枚を作らない＝シートは「今年のメモを読み込めませんでした」）。reload で読み直す。
const YEAR_MEMO_LIMIT = 2000;
// 今月に書いたメモの件数だけ（「どの本？」に「今月」を出すかの判定・2026-10-11）。読めなければ 0（今月は出さない側）。
function useMonthMemoCount(enabled, now) {
  const { user } = useAuth();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled || !isSupabaseConfigured || !user?.id) return undefined;
    let alive = true;
    const from = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const to = new Date(now.getFullYear(), now.getMonth() + 1, 1).toISOString();
    (async () => {
      try {
        const { count: c, error } = await supabase.from('book_memos').select('id', { count: 'exact', head: true })
          .eq('user_id', user.id).gte('created_at', from).lt('created_at', to);
        if (alive && !error && Number.isFinite(c)) setCount(c);
      } catch { /* 数えられなければ 0 のまま */ }
    })();
    return () => { alive = false; };
  }, [enabled, user?.id, now]);
  return count;
}

function useYearMemos(enabled, now, since = null) {
  const { user } = useAuth();
  const year = now.getFullYear();
  const key = `${user?.id || ''}|${year}|${since || ''}`;
  const [state, setState] = useState(() => yearMemoCache.get(key) || { memos: [], count: null, loading: !!enabled, error: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return undefined;
    // 🧪 お試しモードの &share=yearfail（今年のメモを読めなかったときの表示を撮る）。
    if (DEMO_SHARE === 'yearfail' && attempt === 0) { setState({ memos: [], count: null, loading: false, error: true }); return undefined; }
    const hit = yearMemoCache.get(key);
    if (hit) { setState(hit); return undefined; }
    if (!isSupabaseConfigured || !user?.id) { setState({ memos: [], count: null, loading: false, error: false }); return undefined; }
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: false }));
    (async () => {
      // はじめて 1 年の 1 枚（since）は、作った日からいままで。ほかは暦の年。
      const from = since ? new Date(since).toISOString() : new Date(year, 0, 1).toISOString();
      const to = since ? new Date(now.getTime() + 86400000).toISOString() : new Date(year + 1, 0, 1).toISOString();
      const run = (cols) => supabase
        .from('book_memos')
        .select(cols, { count: 'exact' })
        .eq('user_id', user.id)
        .gte('created_at', from)
        .lt('created_at', to)
        .order('created_at', { ascending: false })
        .limit(YEAR_MEMO_LIMIT);
      let res;
      try {
        res = await run('id, text, book_id, page_number, photo_path, created_at, recall_count, source_type');
        if (res.error) res = await run('id, text, book_id, page_number, photo_path, created_at');
      } catch (e) {
        res = { data: null, error: e, count: null };
      }
      if (!alive) return;
      const { data, error, count } = res;
      if (error) { setState({ memos: [], count: null, loading: false, error: true }); return; }
      const memos = (data || []).map((m) => ({
        id: m.id, text: m.text || '', bookId: m.book_id, pageNumber: m.page_number ?? null, photoPath: m.photo_path || null,
        createdAt: m.created_at, recallCount: m.recall_count ?? 0, sourceType: m.source_type || null,
      }));
      const next = { memos, count: Number.isFinite(count) ? count : null, loading: false, error: false };
      yearMemoCache.set(key, next);
      setState(next);
    })();
    return () => { alive = false; };
  }, [enabled, key, user?.id, year, attempt, since]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, reload: () => setAttempt((n) => n + 1) };
}


// 画像に入れる一文の行（押すと一覧）。面は surface・枠は separator・角丸 12（DESIGN §5 の行）。
const quoteRowBtn = (on) => ({
  alignSelf: 'stretch',
  display: 'flex',
  alignItems: 'flex-start',
  gap: 'var(--space-3)',
  width: '100%',
  minHeight: 'var(--tap-min)',
  padding: 'var(--space-2) var(--space-4)',
  border: '1px solid var(--separator)',
  borderRadius: 'var(--radius)',
  background: 'var(--surface)',
  color: 'var(--text)',
  textAlign: 'left',
  font: 'inherit',
  opacity: 1, // 読み込み中も薄くしない（押せないことは「変える」の色で伝える・DESIGN §5）
  cursor: on ? 'pointer' : 'default',
});
// 一文は 2 行まで。「どの本？」の行があるときは 1 行（見本の名前の 2 行目まで最初の画面に収める・2026-11-18 ui-critic）。
const quoteRowText = (empty, lines = 2) => ({
  display: '-webkit-box',
  WebkitLineClamp: lines,
  WebkitBoxOrient: 'vertical',
  overflow: 'hidden',
  fontSize: 'var(--text-body)',
  lineHeight: 1.5,
  color: empty ? 'var(--text-2)' : 'var(--text)',
  wordBreak: 'keep-all',
  overflowWrap: 'break-word',
});

export default function ShareSheet({
  book: bookProp = null,
  books = null,
  memos: memosProp,
  initialMemoId = null,
  initialPhotoFile = null,
  initialSubject = null,
  from = 'menu',
  onClose,
}) {
  const toast = useToast();
  const haptic = useHaptic();
  // 文字の大きさの設定が大きいとき（ルートの文字 22px 以上・ImportSheet と同じ目安）。見本を 1 行で横に送る。
  const [largeText] = useState(() => {
    try { return parseFloat(getComputedStyle(document.documentElement).fontSize) >= 22; } catch { return false; }
  });
  // 端末の日付（お試しモードは &today= で差し替えられる＝lib/appNow.js）。
  const now = useMemo(() => appNow(), []);
  // 👤 プロフィールのニックネーム（2026-11-21）。下の行の日付の前に小さく（表示する項目で外せる）。
  const { user: me } = useAuth();
  const { profile: myProfile } = useProfile(me?.id || '');
  const signature = String(myProfile?.nickname || '').trim();
  // 「今年」は 12 月で、今年に読み終えた本が 1 冊以上あるときだけ（ホームなど本棚を渡された入口だけ）。
  const yearAllowed = !!books && yearChoiceAllowed(books, now);

  // ---- どの本？（本 1 冊 か 今月 か 今年）
  const [subject, setSubject] = useState(() => {
    const s = initialSubject || (bookProp ? { kind: 'book', bookId: bookProp.id } : pickShareSubject(books));
    return s.kind === 'year' && !yearAllowed && !Number.isFinite(s.since) ? { kind: 'month' } : s;
  });
  // 🌱 はじめて 1 年の 1 枚（ホームの節目の 1 行から・subject.since＝アカウントを作った時刻・2026-11-27）: 暦の年ではなく、はじめてからいままで。
  const since = subject.kind === 'year' && Number.isFinite(subject.since) ? subject.since : null;
  // 期間の名前（はじめて 1 か月の 1 行からは「この 1 か月」・2026-11-27 模擬 7 回目「人に見せたいものが 1 年目まで無い」）。
  const sinceLabel = since != null && subject.sinceLabel === 'この 1 か月' ? 'この 1 か月' : 'この 1 年';
  // ⏱ 集中モードの記録（今月の中身の判定・今月／今年の読書の時間・雑誌の短い数の欄で使う）。
  const readingRows = useReadingSessions().rows;
  // 中身の無い月（読了 0・メモ 0・読書の時間 0）は「どの本？」に「今月」を出さない（2026-10-11 ui-critic）。
  //   いま「今月」を選んでいる（ほかに選べる本が無い・入口が今月を渡した）ときは残す。今月のメモは件数だけ数える。
  const monthMemoCount = useMonthMemoCount(!!books, now);
  const monthHasContent = useMemo(() => {
    if (!books) return true;
    if (hasFinishedThisMonth(books, now)) return true;
    const r = monthRange(now.getTime());
    if (rangeSeconds(readingRows, books, r.from, r.to) >= 60) return true;
    return monthMemoCount > 0;
  }, [books, now, readingRows, monthMemoCount]);
  const choices = useMemo(() => {
    if (!books) return [];
    // 「この 1 年」（since）で開いたときは、12 月でも暦の「今年」を並べない（期間がほぼ同じチップが 2 つ並ぶ・2026-11-27 ui-critic）。
    const list = subjectChoices(books, { selectedId: subject.kind === 'book' ? subject.bookId : null, includeYear: since != null || yearAllowed });
    // 「この 1 か月」で開いたときは「今月」を並べない（期間がほぼ同じ・2026-11-27）。
    if (sinceLabel === 'この 1 か月' && subject.kind !== 'month') return list.filter((c) => c.kind !== 'month');
    if (monthHasContent || subject.kind === 'month') return list;
    return list.filter((c) => c.kind !== 'month');
  }, [books, subject, yearAllowed, monthHasContent, since, sinceLabel]);
  const showSwitcher = choices.length > 1;
  const subjectBook = subject.kind === 'book'
    ? ((bookProp && bookProp.id === subject.bookId) ? bookProp : (books || []).find((b) => b.id === subject.bookId) || null)
    : null;
  // 本 1 冊でない 1 枚（今月・今年）。period＝'month' | 'year' | null（本 1 冊）。
  const period = subject.kind === 'year' && (yearAllowed || since != null) ? 'year' : (subject.kind === 'month' || !subjectBook) ? 'month' : null;
  const isPeriod = !!period;
  // ⏱ 雑誌の下の行の短い数の欄: この本の今日の読書時間（集中モード）があれば「読書 32 分」。無ければ出さない（2026-10-09）。
  const readingNote = subject.kind === 'book' && subjectBook ? shareReadingNote(readingRows, subjectBook.id, now.getTime()) : null;
  const readingNoteKey = readingNote ? readingNote.value : '';

  // メモ: 開いた本のメモを渡されたらそれを使い、ほかの本はここで読む。今月は今月の、今年は今年のメモを読む。
  const usePropMemos = !!memosProp && !!subjectBook && !!bookProp && subjectBook.id === bookProp.id;
  const loaded = useBookMemos(!usePropMemos && subjectBook ? subjectBook.id : null);
  const month = useMonthMemos(period === 'month', now);
  const yearM = useYearMemos(period === 'year', now, since);
  const memos = period === 'year' ? yearM.memos : period === 'month' ? month.memos : (usePropMemos ? memosProp : loaded.memos);
  const memosLoading = period === 'year' ? yearM.loading : period === 'month' ? month.loading : (!usePropMemos && loaded.loading);

  // ⏱ 今月・今年の 1 枚には、その期間の集中モードの合計（読書の時間）も数字の欄に（無ければ出さない・2026-10-11）。
  const periodReadingSec = useMemo(() => {
    if (!period) return 0;
    const r = period === 'year' ? (since != null ? { from: since, to: now.getTime() + 1 } : yearRange(now.getTime())) : monthRange(now.getTime());
    return rangeSeconds(readingRows, books, r.from, r.to);
  }, [period, readingRows, books, now, since]);
  const record = useMemo(
    () => (period === 'year'
      ? yearRecord(books || [], yearM.memos, now, { memoCount: yearMemoCountFor(yearM.memos, yearM.count, YEAR_MEMO_LIMIT), readingSec: periodReadingSec, since, sinceLabel })
      : period === 'month' ? monthRecord(books || [], month.memos, now, { readingSec: periodReadingSec }) : bookRecord(subjectBook, memos, now)),
    [period, books, month.memos, yearM.memos, yearM.count, subjectBook, memos, now, periodReadingSec, since],
  );
  // 今年は「いちばん残した一文」から（思い出しカードで「覚えた」を押した回数 → しっかり書いた → 新しい順・AI まとめは入れない）。
  const candidates = useMemo(
    () => (period === 'year' ? orderYearQuoteCandidates(memos) : orderQuoteCandidates(memos, { preferId: initialMemoId })),
    [period, memos, initialMemoId],
  );
  const variants = availableVariants(candidates.length > 0, (record.stats || []).length > 0, { book: !isPeriod && !!subjectBook });

  // ---- 重ね方（見せ方）・一文・形・地。重ね方と形は前に選んだもの（端末に覚える）。メモから開いたときは一文。
  const prefs = useMemo(() => readSharePrefs(safeStorage()), []);
  // 前に選んだ重ね方（無ければ null）。最初の重ね方は defaultVariant（読書中の本はメモがあれば一文・
  // 大きく出せる数が無い本で「大きな数字」を選んでいたら一文へ・2026-10-09）。
  const [variantPref, setVariantPref] = useState(initialMemoId ? 'quote' : (prefs.variant || null));
  const variant = defaultVariant({
    fromMemo: !!initialMemoId && variantPref === 'quote',
    hasQuote: candidates.length > 0,
    preferred: variantPref,
    variants,
    readingBook: !isPeriod && subjectBook?.status === 'reading',
  });
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [quotePicker, setQuotePicker] = useState(false);
  // 長いメモの中から選んだ 1 文（{ id, text }・null＝全文）。2026-11-15 オーナー「自分がメモした文章を選択できるように」。
  const [quotePart, setQuotePart] = useState(null);
  // 本を切り替えたら、その本のいちばん新しい一文から。
  const subjectKey = period || `b:${subject.bookId}`;
  const lastSubjectKey = useRef(subjectKey);
  useEffect(() => {
    if (lastSubjectKey.current !== subjectKey) { lastSubjectKey.current = subjectKey; setQuoteIndex(0); setQuotePart(null); }
  }, [subjectKey]);
    // 一文・雑誌は一文が主役なので「なし」にしない。
  const quoteLed = variant === 'quote' || variant === 'magazine';
  const qi = candidates.length === 0 ? -1 : (quoteLed && quoteIndex < 0 ? 0 : Math.min(quoteIndex, candidates.length - 1));
  const chosenMemo = qi >= 0 ? candidates[qi] : null;
  // 1 文だけを選んでいるときは、その文を重ねる（ページ・日付・本はそのメモのまま）。
  const chosen = chosenMemo && quotePart && quotePart.id === chosenMemo.id ? { ...chosenMemo, text: quotePart.text } : chosenMemo;
  // 一文の本（今月・今年の一文は、その一文を書いた本）。
  const lineBook = chosen && isPeriod ? ((books || []).find((b) => b.id === chosen.bookId) || null) : subjectBook;
  const knownMaxPage = useMemo(
    () => (memos || []).reduce((mx, m) => (Number.isFinite(m.pageNumber) && (!lineBook || !m.bookId || m.bookId === lineBook.id) ? Math.max(mx, m.pageNumber) : mx), 0),
    [memos, lineBook],
  );

  const [format, setFormatState] = useState(prefs.format || (session.format === 'story' ? 'story' : 'post'));
  // 地: 'auto'＝まだ選んでいない（写真が無いとき、表紙のある本は表紙の色・無ければ紙。メモから開いたときは紙）。
  const noPhotoStyle = () => (session.style && session.style !== 'photo' ? session.style : 'auto');
  const [style, setStyleState] = useState(initialPhotoFile ? 'photo' : noPhotoStyle());
  const setFormat = (v) => { session.format = v; writeSharePrefs(safeStorage(), { format: v }); setFormatState(v); };
  const setStyle = (v) => { session.style = v; setStyleState(v); };
  const chooseVariant = (v) => {
    setVariantPref(v);
    writeSharePrefs(safeStorage(), { variant: v });
    if ((v === 'quote' || v === 'magazine') && qi < 0) setQuoteIndex(0);
    haptic.light();
  };

  const [photo, setPhoto] = useState(null); // { source, width, height, thumb }
  const [photoLoading, setPhotoLoading] = useState(!!initialPhotoFile);
  const [view, setView] = useState({ panX: 0, panY: 0, zoom: 1 });
  // 表示する項目で隠した項目（前の選択を覚えておく）・自分で入れる言葉・編集画面。
  const [savedHidden, setHiddenState] = useState(() => readHiddenItems(safeStorage()));
  // 言葉を入れたら、この 1 枚だけメモの一文を隠す（1 枚に「引用」を 2 つ並べない・2026-10-01 オーナー判断）。
  // 端末には覚えない。「表示する項目」の一文をオンにすれば戻る。
  const [phraseHidesQuote, setPhraseHidesQuote] = useState(false);
  const hidden = useMemo(
    () => (phraseHidesQuote && !savedHidden.includes('quote') ? [...savedHidden, 'quote'] : savedHidden),
    [savedHidden, phraseHidesQuote],
  );
  const toggleItem = (key) => {
    if (key === 'quote' && phraseHidesQuote) { setPhraseHidesQuote(false); return; }
    setHiddenState((h) => {
      const next = h.includes(key) ? h.filter((k) => k !== key) : [...h, key];
      writeHiddenItems(safeStorage(), next);
      return next;
    });
  };
  const [phrase, setPhraseState] = useState(null);
  //   一文を隠すのは、言葉の中身が入ってから（入れる前に一文が消えて見えた・2026-11-26 点検）。
  const setPhrase = (next) => {
    const had = !!(phrase && phraseDisplayText(phrase));
    const has = !!(next && phraseDisplayText(next));
    if (!had && has) setPhraseHidesQuote(true);
    if (!has) setPhraseHidesQuote(false);
    setPhraseState(next);
  };
  const [editorOpen, setEditorOpen] = useState(false);
  const [baseAssets, setBaseAssets] = useState(null); // { fonts, logo, ver }
  const [coverAssets, setCoverAssets] = useState(null); // { key, cover, covers, ver }
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [dims, setDims] = useState(FORMATS.post);
  const [card, setCard] = useState(null); // { blob, key, line }
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef(null);
  const fileRef = useRef(null);
  const cameraRef = useRef(null);
  const keyRef = useRef('');
  const styleRef = useRef('paper');
  const blobTimer = useRef(null);
  const drawnLineRef = useRef('');

  // ---- 写真を読む（撮った写真・選んだ写真）。端末の中だけで縮めて使う。
  // 失敗の知らせの操作（2026-10-11）: 「選び直す」＝アルバムからもう一度／許可が無いときは「設定を開く」。操作つきは 8 秒。
  const reselectRef = useRef(null);
  const photoFailed = useCallback((message, err = null) => {
    const a = photoFailAction(err, () => reselectRef.current?.(), { onSettingsFailed: (route) => toast.info(route) });
    toast.error(a.message || message, {
      duration: PHOTO_FAIL_TOAST_MS,
      ...(a.label ? { action: { label: a.label, onClick: a.onClick } } : {}),
    });
  }, [toast]);
  const readPhoto = useCallback(async (file) => {
    const err = checkSharePhoto(file);
    if (err) {
      if (err !== 'no-file') photoFailed(err);
      return false;
    }
    try {
      const p = await loadPhotoFile(file);
      let thumb = '';
      try {
        const t = document.createElement('canvas');
        t.width = 56; t.height = 56;
        const s = Math.max(56 / p.width, 56 / p.height);
        t.getContext('2d').drawImage(p.source, (56 - p.width * s) / 2, (56 - p.height * s) / 2, p.width * s, p.height * s);
        thumb = t.toDataURL('image/jpeg', 0.7);
      } catch { /* 見本の小さな写真が作れなくても使える */ }
      setPhoto({ ...p, thumb, id: Date.now() });
      setView({ panX: 0, panY: 0, zoom: 1 });
      setStyle('photo');
      return true;
    } catch (e2) {
      photoFailed(toMessage(e2, 'この写真は読み込めませんでした。'));
      return false;
    }
  }, [toast, photoFailed]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!initialPhotoFile) return undefined;
    let alive = true;
    readPhoto(initialPhotoFile).then((ok) => {
      if (!alive) return;
      setPhotoLoading(false);
      if (!ok) setStyleState(noPhotoStyle());
    });
    return () => { alive = false; };
  }, [initialPhotoFile]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- 書体・ロゴを準備する（端末の中・すぐ終わる）。
  useEffect(() => {
    let alive = true;
    if (DEMO_SHARE === 'slow') return () => { alive = false; };
    const sample = `${record.title}${record.sub}${record.kicker} · ${record.date?.text || ''}${(memos || []).map((m) => m.text || '').join('').slice(0, 1500)}${(record.stats || []).map((s) => s.label + s.value).join('')}`;
    Promise.all([prepareFonts(sample), prepareLogo()])
      .then(([fonts, logo]) => { if (alive) setBaseAssets({ fonts, logo, ver: Date.now() }); });
    return () => { alive = false; };
  }, [subjectKey, memos?.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- 表紙を準備する（外部の表紙は自前の中継を通す・読めなければ代用表紙）。通信なので遅いことがある。
  // 写真・透明の 1 枚は表紙を描かないので、表紙を待たずに描く（撮ってから重ねた画像が出るまでを短く・2026-10-05）。
  const coverBook = variant === 'quote' ? lineBook : subjectBook;
  // 今月・今年の表紙: 読み終えた本。読了が 0 冊なら、その期間にメモを書いたか読書の時間がある本（4 冊まで・新しい順）
  //   （表紙が 0 枚で上の 4 割が空いていた・2026-10-11 ui-critic）。それも無ければ表紙なし（文字の塊を縦の中央へ＝shareCard）。
  const periodActiveBooks = useMemo(() => {
    if (!isPeriod || (record.finishedBooks || []).length > 0) return [];
    const r = period === 'year' ? (since != null ? { from: since, to: now.getTime() + 1 } : yearRange(now.getTime())) : monthRange(now.getTime());
    const ids = [];
    const add = (id) => { if (id && !ids.includes(id)) ids.push(id); };
    [...(memos || [])].sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))).forEach((m) => add(m.bookId));
    [...(readingRows || [])].sort((a, b) => String(b.started_at || '').localeCompare(String(a.started_at || '')))
      .forEach((row) => { if (secondsWithin(row, r.from, r.to) > 0) add(row.book_id); });
    return ids.map((id) => (books || []).find((b) => b.id === id)).filter(Boolean).slice(0, 4);
  }, [isPeriod, period, record.finishedBooks, memos, readingRows, books, now]);
  const monthCoverBooks = isPeriod && variant !== 'quote'
    ? ((record.finishedBooks || []).length ? record.finishedBooks : periodActiveBooks)
    : [];
  const coverKey = JSON.stringify([coverBook?.cover || '', coverBook?.title || '', monthCoverBooks.map((b) => b.cover || b.title)]);
  useEffect(() => {
    let alive = true;
    if (DEMO_SHARE === 'slow') return () => { alive = false; };
    Promise.all([
      coverBook ? prepareCover(coverBook).catch(() => NO_COVER) : Promise.resolve(NO_COVER),
      Promise.all(monthCoverBooks.map((b) => prepareCover(b).catch(() => NO_COVER).then((c) => ({ cover: c, title: b.title })))),
    ]).then(([cover, covers]) => { if (alive) setCoverAssets({ key: coverKey, cover, covers, ver: Date.now() }); });
    return () => { alive = false; };
  }, [coverKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const coverReady = !!coverAssets && coverAssets.key === coverKey;

  // 表紙の色は、表紙のある 1 冊（今月・今年なら読み終えた本があるとき）だけ。本が無い今月の 1 枚では意味が無いので出さない。
  const coverAllowed = !isPeriod || (record.finishedBooks || []).length > 0;
  // 地を選んでいないとき（auto）: メモから開いたら紙、表紙の画像がある本は表紙の色（写真が無いときの見栄えのよい代わり）、ほかは紙。
  const autoStyle = !initialMemoId && !isPeriod && coverReady && coverAssets.cover?.image ? 'cover' : 'paper';
  const wantStyle = style === 'auto' ? autoStyle : style;
  const effStyle = ((wantStyle === 'photo' || wantStyle === 'film') && !photo) || (wantStyle === 'cover' && !coverAllowed) ? 'paper' : wantStyle;
  // 描くときはフィルムも写真の地（色を整えた写真を使う）。書き出しも写真と同じ JPEG。
  const drawStyle = effStyle === 'film' ? 'photo' : effStyle;
  const drawPhoto = useMemo(() => (effStyle === 'film' && photo ? filmPhoto(photo) : photo), [effStyle, photo]);
  styleRef.current = drawStyle;
  // 雑誌は写真・透明の上にも本のカード（表紙）を描くので、表紙を待つ。
  // 写真の記録で「表紙」をオンにしたとき（2026-11-15）も表紙を待つ。
  const needCover = variant === 'magazine' || (drawStyle !== 'photo' && drawStyle !== 'sticker')
    || (variant === 'record' && drawStyle === 'photo' && !isPeriod && !hidden.includes('photoCover'));
  const assets = baseAssets
    ? {
      ...baseAssets,
      cover: coverReady ? coverAssets.cover : NO_COVER,
      covers: coverReady ? coverAssets.covers : [],
      // 写真・透明は表紙を描かないので、表紙が届いても描き直さない（「共有する」が押せなくならない）。
      ver: needCover ? `${baseAssets.ver}:${coverReady ? coverAssets.ver : 0}` : `${baseAssets.ver}`,
    }
    : null;
  const [bgMenu, setBgMenu] = useState(null); // 「背景：◯ ▾」のメニューの位置
  const lineText = chosen ? quoteText(chosen.text, variant) : '';
  // 今年のメモを読めなかったときは描かない（数字の欠けた 1 枚を共有させない）。
  const yearError = period === 'year' && !!yearM.error;
  const ready0 = !!assets && (coverReady || !needCover) && !memosLoading && !photoLoading && !yearError;
  const drawKey = ready0
    ? JSON.stringify([variant, subjectKey, chosen?.id, lineText, chosen?.pageNumber, effStyle, format, photo?.id, view, record.kicker, record.date, record.title, record.sub, record.stats, lineBook?.title, lineBook?.author, retry, assets.ver, hidden, phrase, readingNoteKey, signature])
    : '';

  // 描く材料（書き出す 1 枚・動かしている間の 1 コマ・見本で共通）。
  const cardOpts = (v = variant) => {
    const q = chosen || (v === 'quote' || v === 'magazine' ? candidates[0] : null);
    const lb = q && isPeriod ? ((books || []).find((b) => b.id === q.bookId) || null) : subjectBook;
    return {
      layout: v,
      record,
      // 雑誌の日付は「2026.10.09 FRI」（小さく・主役にしない）。
      stamp: v === 'magazine' ? fmtMagazineStamp(now) : fmtStamp(now),
      signature,
      line: q ? quoteText(q.text, v) : '',
      page: v === 'quote' && q && Number.isFinite(q.pageNumber) ? q.pageNumber : null,
      title: (v === 'quote' ? lb?.title : subjectBook?.title) || record.title || '',
      author: (v === 'quote' ? lb?.author : subjectBook?.author) || '',
      totalPages: lb?.totalPages,
      knownMaxPage,
      seedKey: q?.id || subjectKey,
      // 今年の一文には見出し「2026」（記録の見出しと同じ部品・第 2 回 ui-critic）。
      kicker: period === 'year' && v === 'quote' ? (since != null ? sinceLabel : String(now.getFullYear())) : '',
      cover: assets.cover,
      covers: v !== 'quote' && v !== 'magazine' ? assets.covers : [],
      fonts: assets.fonts,
      logo: assets.logo,
      style: drawStyle,
      format,
      photo: drawPhoto,
      view,
      textPos: 'bottom',
      hidden,
      phrase: phrase && phraseDisplayText(phrase) ? phrase : null,
      // 雑誌だけが使う（ほかの重ね方は見ない）。
      note: v === 'magazine' ? readingNote : null,
    };
  };
  // canvas に描く（同期・書き出す大きさで全部）。失敗は ErrorMessage へ。
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !ready0) return false;
    try {
      if (DEMO_SHARE === 'fail') throw new Error('もう一度お試しください。');
      const r = drawShareCard(canvas, cardOpts());
      drawnLineRef.current = r.line || '';
      setDims((d) => (d.w === r.width && d.h === r.height ? d : { w: r.width, h: r.height }));
      setStatus('ready');
      return true;
    } catch (e) {
      console.error('share card draw error', e);
      setError(toMessage(e, 'もう一度お試しください。'));
      setStatus('error');
      return false;
    }
  }, [drawKey, ready0]); // eslint-disable-line react-hooks/exhaustive-deps

  // 描いたものを画像にしておく（共有を押した瞬間に共有シートを開けるように）。写真は JPEG・ほかは PNG。
  const scheduleBlob = useCallback((key) => {
    keyRef.current = key;
    clearTimeout(blobTimer.current);
    blobTimer.current = setTimeout(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvasToBlob(canvas, { style: styleRef.current })
        .then((blob) => {
          if (keyRef.current !== key) return;
          setCard({ blob, key, line: drawnLineRef.current });
        })
        .catch((e) => {
          if (keyRef.current !== key) return;
          setError(toMessage(e, 'もう一度お試しください。'));
          setStatus('error');
        });
    }, 180);
  }, []);

  // 編集画面を開いている間は、編集画面だけが描く（閉じたら描き直して PNG にする）。
  useEffect(() => {
    if (yearError) { setStatus('error'); return; }
    if (!drawKey) { setStatus('loading'); return; }
    if (editorOpen) return;
    if (draw()) scheduleBlob(drawKey);
  }, [drawKey, editorOpen, yearError]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { clearTimeout(blobTimer.current); }, []);

  // ---- 重ね方の見本（記録／数字／一文）。本物の画像を小さく描く（描き終えてから少し待って・指を動かしている間は描かない）。
  const thumbRefs = useRef({});
  const thumbKey = drawKey ? JSON.stringify([drawKey, variants]) : '';
  useEffect(() => {
    if (!thumbKey || variants.length < 2 || editorOpen || status !== 'ready') return undefined;
    const t = setTimeout(() => {
      variants.forEach((v) => {
        const tc = thumbRefs.current[v];
        if (!tc) return;
        try {
          let src = canvasRef.current;
          if (v !== variant) {
            src = document.createElement('canvas');
            drawShareCard(src, cardOpts(v));
          }
          const ctx = tc.getContext('2d');
          ctx.clearRect(0, 0, tc.width, tc.height);
          const s = Math.min(tc.width / src.width, tc.height / src.height);
          const w = src.width * s;
          const h = src.height * s;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(src, (tc.width - w) / 2, (tc.height - h) / 2, w, h);
        } catch { /* 見本が描けなくても本体は使える */ }
      });
    }, 260);
    return () => clearTimeout(t);
  }, [thumbKey, editorOpen, status]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- 編集画面（写真を動かす・拡大／言葉／表示する項目）。写真を動かせるのは写真の地のときだけ。
  const canPan = drawStyle === 'photo' && !!photo;
  // 表紙の行（記録・1 冊の本だけ）。写真・フィルムの地は 'photoCover'（既定は出さない）、それ以外は 'cover'（既定は出す）。
  const coverItemKey = variant === 'record' && !isPeriod && subjectBook && effStyle !== 'sticker'
    ? (effStyle === 'photo' || effStyle === 'film' ? 'photoCover' : 'cover')
    : null;
  const items = shareItemsFor({ record, variant, hasQuote: !!chosen && variant === 'record', hasAuthor: !!String(lineBook?.author || '').trim(), coverKey: coverItemKey, hasName: !!signature });
  const getEditorOpts = useCallback(() => cardOpts(), [drawKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // 編集を開いたときの状態（「キャンセル」で、端末に覚えた表示する項目まで含めて元に戻す＝一文を黙って隠したままにしない・2026-11-26 点検）
  const editorSnapRef = useRef(null);
  // withPhrase: 「言葉を入れる」から開いたとき＝編集の画面を言葉の欄から始める（2026-12-17 オーナー承認・操作テスト
  //   「言葉を入れる場所が編集の中だけで探した」）。
  const [editorPhraseStart, setEditorPhraseStart] = useState(false);
  const openEditor = (withPhrase = false) => {
    if (status !== 'ready') return;
    haptic.light();
    editorSnapRef.current = { view, phrase, savedHidden: [...savedHidden], phraseHidesQuote };
    setEditorPhraseStart(withPhrase === true);
    // 言葉の欄から開くときは、押した瞬間にキーボードを開いておく（iPhone は後から focus してもキーボードを出さない）。
    keyboardReleaseRef.current?.();
    keyboardReleaseRef.current = withPhrase === true && coarsePointer() ? primeKeyboard() : null;
    setEditorOpen(true);
  };
  const keyboardReleaseRef = useRef(null);
  useEffect(() => () => { keyboardReleaseRef.current?.(); }, []);
  const restoreFromEditor = () => {
    const o = editorSnapRef.current;
    if (o) {
      setView(o.view);
      setPhraseState(o.phrase);
      setPhraseHidesQuote(o.phraseHidesQuote);
      setHiddenState(o.savedHidden);
      writeHiddenItems(safeStorage(), o.savedHidden);
    }
    setEditorOpen(false);
  };

  // ---- 写真を選ぶ。「アルバム」「写真」は capture なし（iOS は「フォトライブラリ／写真を撮る」を選べる）、
  // 「撮り直す」は capture あり（すぐカメラ）。どちらも端末の中だけで使う。
  // iPhone のアプリに Camera のプラグインがあれば、それで直接開く（input だと iOS のメニューが二重に出る・2026-10-11）。
  const pickNative = (source) => {
    pickNativePhoto(source)
      .then(async (file) => { if (file && await readPhoto(file)) haptic.light(); })
      .catch((err) => photoFailed(photoPickErrorText(err) || toMessage(err, 'この写真は読み込めませんでした。'), err));
  };
  const openPicker = () => { if (canUseNativePhoto()) { pickNative('album'); return; } try { fileRef.current?.click(); } catch { /* ignore */ } };
  reselectRef.current = openPicker;
  // 写真が無いときの「写真」のチップ（撮る・選ぶ）は、iPhone のアプリではどちらか聞く。
  const openCamera = () => { if (canUseNativePhoto()) { pickNative('camera'); return; } try { cameraRef.current?.click(); } catch { /* ignore */ } };

  // ---- プレビューを左右に振ると、隣の重ね方へ（Strava の共有と同じ）。押しただけなら編集画面。
  const swipeRef = useRef(null);
  const onPreviewPointerDown = (e) => {
    swipeRef.current = { x: e.clientX, y: e.clientY, swiped: false };
    // 指（マウス）がプレビューの外まで振れても、離したことをここで受け取る。
    try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
  };
  const onPreviewPointerUp = (e) => {
    const s = swipeRef.current;
    if (!s) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5) {
      s.swiped = true;
      const next = stepVariant(variants, variant, dx < 0 ? 1 : -1);
      if (next !== variant) chooseVariant(next);
    }
  };
  const onPreviewClick = () => {
    const swiped = swipeRef.current?.swiped;
    swipeRef.current = null;
    if (!swiped) openEditor();
  };
  const onPhotoPicked = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // 同じ写真をもう一度選べるように
    if (!file) return;
    if (await readPhoto(file)) haptic.light();
  };

  const ready = status === 'ready' && !!card && card.key === drawKey && !busy && !editorOpen;
  const filename = shareFilename({ format: effStyle === 'sticker' ? 'sticker' : format, style: drawStyle });
  const trackProps = (via) => ({ kind: variant === 'quote' ? 'line' : variant, style: effStyle, format: effStyle === 'sticker' ? 'sticker' : format, via, subject: period || 'book', from });

  const handleShare = async () => {
    if (!ready) return;
    haptic.light();
    setBusy(true);
    try {
      // 共有の文は、画像に入れたものと同じ。await を挟まずに共有シートを開く。
      // 隠した項目（書名など）は文にも入れない。今月・今年は「#10月読了本」「#2026年の読書」を添える（画像には入れない）。
      // 「#◯月読了本」は、その月に読み終えた本があるときだけ（メモだけの月は #orime だけ・オーナー判断）。
      // 今年の 1 枚に一文が入っていれば「#今年の一行」も（2026-12-03・SNS の参加の企画）。
      // 📊 リンクは、App Store の URL があればキャンペーン名（ct=share_<今月・今年>_<重ね方>）付きの App Store
      //   （どの共有から入手されたかを数える・lib/storeCampaign.js）。無い間は今までどおり紹介ページ。画像には URL を入れない。
      const tags = since != null ? [] : shareHashtags(period, now, { finishedCount: (record.finishedBooks || []).length, hasLine: !!String(card.line || '').trim() });
      const link = storeLinkFor(shareCampaign({ variant, period })) || SITE_URL;
      // 雑誌は一文と同じ（書名と一文）。
      const text = variant !== 'quote' && variant !== 'magazine'
        ? buildRecordShareText({ record: applyShareItems(record, hidden), quote: card.line, siteUrl: link, tags })
        : buildShareText({ title: shareVisibility(hidden).title ? lineBook?.title : '', line: card.line, siteUrl: link, tags });
      const result = await shareImage({ blob: card.blob, filename, text });
      if (result !== 'cancelled') track(EVENTS.SHARE_CARD, trackProps(result));
      if (result === 'saved') toast.info('この端末では共有できないので、画像を保存しました。');
    } catch (e) {
      toast.error(toMessage(e, '共有できませんでした。'));
    } finally {
      setBusy(false);
    }
  };

  const handleSave = async () => {
    if (!ready) return;
    setBusy(true);
    try {
      const result = await saveImage({ blob: card.blob, filename });
      if (result !== 'cancelled') track(EVENTS.SHARE_CARD, trackProps('saved'));
      if (result === 'photos') { haptic.success(); toast.success('写真に保存しました。'); }
      if (result === 'saved') { haptic.success(); toast.success('画像を保存しました。'); }
    } catch (e) {
      toast.error(toMessage(e, '保存できませんでした。'));
    } finally {
      setBusy(false);
    }
  };

  // 背景のメニュー（写真・紙・夜・表紙の色・透明。印は選んでいる行の ✓ だけ・ほかは同じ幅の空き＝DESIGN §5）。
  //   写真があるときは、いちばん上に「撮り直す」「アルバムから選ぶ」（シートの段を減らすため、文字ボタンの行からここへ・2026-10-10 ui-critic）。
  //   写真が無いときも同じメニュー（2026-11-26 点検「写真の有無で背景の選び方が 2 通り・見本の行が下の固定の欄に半分隠れた」）＝
  //   いちばん上は「写真を撮る」「アルバムから選ぶ」。
  const bgItems = [
    { label: photo ? '撮り直す' : '写真を撮る', icon: <Camera size="1.1em" aria-hidden="true" />, onClick: openCamera },
    { label: 'アルバムから選ぶ', icon: <ImagePlus size="1.1em" aria-hidden="true" />, onClick: openPicker },
    // 操作（撮る・選ぶ）と背景の選択を区切る（2026-10-10 ui-critic）。
    { separator: true },
    ...[
      ...(photo ? ['photo', 'film'] : []),
      ...BG_OPTIONS.filter((v) => v !== 'cover' || coverAllowed),
    ].map((v) => ({
      // メニューは幅があるので、透明は用途まで（前の見本の長押しの名前と同じ）。
      label: v === 'sticker' ? '透明（ステッカー用）' : STYLE_LABELS[v],
      icon: effStyle === v ? <Check size="1.1em" aria-hidden="true" /> : <span style={{ width: '1.1em' }} aria-hidden="true" />,
      onClick: () => setStyle(v),
    })),
  ];

  const aspect = `${dims.w} / ${dims.h}`;
  // 数字の重ね方（一文が無い）・記録で一文を隠した（表示する項目）ときは「一文を選ぶ」を出さない（替えても画像が変わらない）。
  // 2026-10-17 オーナー「一文を選択できるように」: 1 つずつ次へ送る「別の一文」をやめ、押すと候補の一覧（QuotePickerSheet）。
  // 画像に入れる一文の行: 'pick'＝いまの一文と「変える」／'empty'＝メモが無い（理由を 1 行）／null＝出さない
  //   （大きな数字・表示する項目で一文を隠した記録・数字だけの今月）。
  const quoteRowMode = variant === 'stats' || (variant === 'record' && hidden.includes('quote'))
    ? null
    : candidates.length > 0 ? 'pick' : (memosLoading ? null : 'empty');
  const thumbAspect = effStyle === 'sticker' ? 1 : FORMATS[format].w / FORMATS[format].h;
  const thumbW = Math.round(THUMB_H * thumbAspect);
  const subjectName = period === 'year' ? (since != null ? `${sinceLabel}の読書` : `${now.getFullYear()}年の読書`) : period === 'month' ? `${now.getMonth() + 1}月の読書` : `『${subjectBook?.title || ''}』`;

  const footer = (
    <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)' }}>
      <button
        type="button"
        onClick={handleSave}
        disabled={!ready}
        // 文字の端をシートの余白 16 に揃える（btnLink の左右 4 を負の余白で打ち消す）。
        style={{ ...btnLink, marginLeft: 'calc(-1 * var(--space-1))', color: ready ? 'var(--accent)' : 'var(--text-3)', opacity: 1, cursor: ready ? 'pointer' : 'default', flexShrink: 0 }}
      >
        画像を保存
      </button>
      <button type="button" onClick={handleShare} disabled={!ready} aria-busy={busy || !ready} style={{ ...(ready ? btnPrimary : btnPrimaryOff), flex: 1 }}>
        共有する
      </button>
    </div>
  );

  // 形（投稿 4:5／ストーリー 9:16）は、いつも「編集」の行の右に横並び（見本の行は見本だけで等分の幅・
  //   2026-10-11 リリース前の採点。以前は見本が 2 つ以上のとき見本の行の右に縦に 2 つ）。透明（形が無い）のときは出さない。
  //   透明のときも場所は残す（見えなくするだけ＝透明を選んだ瞬間にシートの並びが跳ねていた・2026-11-26 点検）。
  const formatInEditRow = true;
  const formatHidden = effStyle === 'sticker';
  // 編集の行は文字ボタンの左右 4 を負の余白で打ち消している＝面の切り替えは 4 戻して、折り返したときも左の 16 にそろえる（2026-11-26 ui-critic）。
  const formatSwitch = (
    <div role="radiogroup" aria-label="画像の形" aria-hidden={formatHidden || undefined} inert={formatHidden ? '' : undefined} style={{ ...segTrack, ...(formatInEditRow ? { flexDirection: 'row', marginLeft: 'var(--space-1)' } : null), flexShrink: 0, visibility: formatHidden ? 'hidden' : 'visible' }}>
      <SegThumb activeKey={format} activeSelector='[role="radio"][aria-checked="true"]' variant="face-strong" />
      {FORMAT_OPTIONS.map((o) => (
        <button key={o.v} type="button" role="radio" aria-checked={format === o.v} aria-label={o.aria} onClick={() => setFormat(o.v)} style={{ ...segBtn(format === o.v), padding: '0 var(--space-2)' }}>
          {o.label}
        </button>
      ))}
    </div>
  );

  // 「どの本？」の行は、選んでいる本が最初の画面に入るなら先頭（今月）から見せる（シートを開いたときに選んでいる本まで送られ、
  //   「今月」が左の外に出ていた・2026-10-21 点検）。入らないときだけ選んでいる本まで送る。
  const subjectRowRef = useRef(null);
  useEffect(() => {
    const row = subjectRowRef.current;
    if (!row) return undefined;
    const id = requestAnimationFrame(() => {
      const on = row.querySelector('[aria-checked="true"]');
      if (!on) { row.scrollLeft = 0; return; }
      const fits = on.offsetLeft + on.offsetWidth <= row.clientWidth;
      row.scrollLeft = fits ? 0 : Math.max(0, on.offsetLeft - 16);
    });
    return () => cancelAnimationFrame(id);
  }, [showSwitcher, choices.length]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <BottomSheet title="写真で共有" onClose={onClose} footer={footer} dismissLabel="キャンセル">
      <input ref={fileRef} type="file" accept="image/*" onChange={onPhotoPicked} style={{ display: 'none' }} aria-hidden="true" tabIndex={-1} />
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" onChange={onPhotoPicked} style={{ display: 'none' }} aria-hidden="true" tabIndex={-1} />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
        {/* どの本？（ホームから開いたとき・今月 →（12 月だけ）今年 → 読書中 → 読了） */}
        {showSwitcher && (
          <div
            ref={subjectRowRef}
            role="radiogroup"
            aria-label="どの本を共有するか"
            style={{ position: 'relative', display: 'flex', gap: 'var(--space-2)', overflowX: 'auto', scrollSnapType: 'x proximity', margin: 'calc(-1 * var(--space-1)) calc(-1 * var(--space-4))', padding: 'var(--space-1) 0 var(--space-1) var(--space-4)', scrollPaddingLeft: 'var(--space-4)', scrollbarWidth: 'none', WebkitOverflowScrolling: 'touch', WebkitMaskImage: SUBJECT_ROW_MASK, maskImage: SUBJECT_ROW_MASK }}
          >
            {choices.map((c) => {
              const on = c.kind === 'book' ? (!isPeriod && subjectBook?.id === c.bookId) : period === c.kind;
              return (
                <button
                  key={c.kind === 'book' ? c.bookId : c.kind}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-label={c.kind === 'year' ? (since != null ? `${sinceLabel}（はじめてからの読書）` : `今年（${now.getFullYear()}年の読書）`) : undefined}
                  onClick={() => { setSubject(c.kind === 'book' ? { kind: 'book', bookId: c.bookId } : c.kind === 'year' && since != null ? { kind: 'year', since } : { kind: c.kind }); haptic.light(); }}
                  style={c.kind !== 'book' ? { ...subjectChip(on), paddingLeft: 'var(--space-3)' } : subjectChip(on)}
                >
                  {c.kind === 'month'
                    ? <><CalendarDays size="1.1em" aria-hidden="true" />今月</>
                    : c.kind === 'year'
                    ? <><CalendarRange size="1.1em" aria-hidden="true" />{since != null ? sinceLabel : '今年'}</>
                    : <><MiniCover book={c.book} width={24} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{c.book.title}</span></>}
                </button>
              );
            })}
            {/* 横に送ったときの右の終わりにも 16 の余白（右の内側余白は横に送る箱で効かないことがある・2026-10-11 ui-critic）。 */}
            <span aria-hidden="true" style={{ flex: '0 0 var(--space-2)' }} />
          </div>
        )}

        {/* プレビュー＝外に出る画像そのもの。押すと大きな画像の編集画面（写真を動かす・言葉・表示する項目）。
            左右に振ると隣の重ね方（記録 → 数字 → 一文）。縦の動きはシートのスクロール・下へ振って閉じるに渡す（pan-y）。 */}
        {/* 形の切り替えが「編集」の行にあるとき（52 の高さ）は、プレビューとの間を 12 に（4 だと詰まって見えた・2026-10-11 ui-critic）。 */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: formatInEditRow ? 'var(--space-4)' : 'var(--space-1)' }}>
          <button
            type="button"
            onClick={onPreviewClick}
            onPointerDown={onPreviewPointerDown}
            onPointerUp={onPreviewPointerUp}
            onPointerCancel={() => { swipeRef.current = null; }}
            aria-label={`${subjectName}の画像（${VARIANT_LABELS[variant]}・${STYLE_LABELS[effStyle]}${effStyle === 'sticker' ? '' : `・${FORMAT_OPTIONS.find((o) => o.v === format)?.aria}`}）を大きくして編集`}
            aria-disabled={status !== 'ready' || undefined}
            style={{
              display: status === 'error' ? 'none' : 'block',
              position: 'relative', height: PREVIEW_H, aspectRatio: aspect, maxWidth: '100%',
              padding: 0, border: 'none', font: 'inherit',
              borderRadius: 'var(--radius)', overflow: 'hidden', boxShadow: 'inset 0 0 0 1px var(--separator)',
              background: effStyle === 'sticker' ? checker(16) : 'var(--fill)',
              cursor: status === 'ready' ? 'zoom-in' : 'default',
              touchAction: variants.length > 1 ? 'pan-y' : 'auto',
            }}
          >
            <canvas
              ref={canvasRef}
              aria-hidden="true"
              style={{ display: 'block', width: '100%', height: '100%', visibility: status === 'ready' ? 'visible' : 'hidden' }}
            />
            {status === 'loading' && (
              <span style={{ position: 'absolute', inset: 0, display: 'block' }} aria-busy="true" aria-label="画像を作っています">
                <SkeletonBlock width="100%" height="100%" radius="var(--radius)" />
              </span>
            )}
          </button>
          {/* 失敗の案内はプレビューと同じ高さの場所に出す（地を変えて描き直せたときに、下の部品が上下に動かない）。 */}
          {status === 'error' && (
            // 下の整える欄との間は、見本があるときと同じ 24（2026-11-18 ui-critic）。
            <div style={{ alignSelf: 'stretch', minHeight: PREVIEW_H, display: 'grid', marginBottom: formatInEditRow ? 'var(--space-2)' : 0 }}>
              {yearError ? (
                // 今年のメモを読めなかった（数字の欠けた 1 枚は作らない・「もう一度」で読み直す）。
                <ErrorMessage
                  className="error-message--fill"
                  title="今年のメモを読み込めませんでした"
                  description="つながりを確かめて、もう一度お試しください。"
                  actions={[{ label: 'もう一度', onClick: () => { setStatus('loading'); yearM.reload(); } }]}
                />
              ) : (
                <ErrorMessage
                  className="error-message--fill"
                  title="画像を作れませんでした"
                  // 次にすることは、写真があるときだけ背景を変える道も（紙・夜は写真を使わない＝作れることが多い・2026-10-11）。
                  description={photo ? '背景を「紙」か「夜」に変えるか、もう一度お試しください。' : 'もう一度お試しください。'}
                  actions={[{ label: 'もう一度', onClick: () => { setStatus('loading'); setRetry((n) => n + 1); } }]}
                />
              )}
            </div>
          )}
          {/* 画像に入れる一文（2026-11-15 オーナー「ここら辺の操作がわかりにくい・いろんなパターンを想定してわかりやすく」）。
              前は小さな「一文を選ぶ」の文字ボタンだけで、メモが 1 件の本では出ず、長いメモは丸ごとしか使えなかった。
              今は、いま重ねている一文をそのまま見せる行（押すと一覧＝QuotePickerSheet・長いメモは 1 文ずつ選べる）。
              ・一文が入らない重ね方（大きな数字）・表示する項目で一文を隠した記録では出さない
              ・メモが無い本は「この本のメモがまだありません」と、一文が入る理由を 1 行で */}
          {quoteRowMode && status !== 'error' && (
            quoteRowMode === 'empty' ? (
              <p style={{ alignSelf: 'stretch', margin: 0, color: 'var(--text-2)', fontSize: 'var(--text-sub)', lineHeight: 1.6 }}>
                {isPeriod ? 'この期間のメモがまだありません。' : 'この本のメモがまだありません。'}
              </p>
            ) : (
              <button
                type="button"
                disabled={status !== 'ready'}
                aria-haspopup="dialog"
                onClick={() => { setQuotePicker(true); haptic.light(); }}
                // 画像（本を選ぶ＋見本）と、整える欄（一文・編集・重ね方）の間は 24（まとまりの間・DESIGN §1・2026-11-18 ui-critic）。
                // 文字が大きいときは 2 段（一文を 3 行まで・「変える ›」は下の行・左のアイコンは出さない＝一文の列を広く・2026-11-18 文字最大の点検）。
                style={{ ...quoteRowBtn(status === 'ready'), marginTop: formatInEditRow ? 'var(--space-2)' : 0, ...(largeText ? { flexWrap: 'wrap', rowGap: 'var(--space-1)' } : null) }}
              >
                {!largeText && <TextQuote size="1.2em" aria-hidden="true" style={{ color: 'var(--text-2)', flexShrink: 0, alignSelf: 'center' }} />}
                <span style={{ minWidth: 0, flex: 1, display: 'grid', gap: 'var(--space-1)' }}>
                  <span style={{ color: 'var(--text-2)', fontSize: 'var(--text-meta)' }}>
                    {quotePart && chosenMemo ? '画像に入れる一文（メモの一部）' : '画像に入れる一文'}
                  </span>
                  <span style={quoteRowText(!chosen || status !== 'ready', largeText ? 3 : showSwitcher ? 1 : 2)}>{chosen ? String(chosen.text || '').trim() : '一文を入れていません'}</span>
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', color: status === 'ready' ? 'var(--accent)' : 'var(--text-3)', fontSize: 'var(--text-sub)', fontWeight: 600, flexShrink: 0, alignSelf: 'center', ...(largeText ? { flexBasis: '100%', whiteSpace: 'nowrap' } : null) }}>
                  {chosen ? '変える' : '入れる'}
                  <ChevronRight size="1.1em" aria-hidden="true" />
                </span>
              </button>
            )
          )}
          {/* 一文を選ぶ（候補の一覧から・記録では入れないこともできる）と「編集」（大きな画像で直す）。
              描けなかった間も場所は残して見えなくする（描き直せたときに下の部品が上下に動かない・見えない間は押せず読み上げない）。 */}
          {/* 同じ行の右に形（投稿 4:5／ストーリー 9:16）。重ね方の見本に名前の幅を空けるため、見本の行から移した（2026-10-08）。 */}
          <div
            // 文字ボタンの行と、形・背景の行の 2 段（どちらも左揃え・2026-10-11 リリース前の採点 3 回目）。
            //   描けなかった間は文字ボタンの行だけ隠す（形と背景は見せる＝背景を変えて作り直せる・2026-10-11 4 回目）。
            style={{ alignSelf: 'stretch', display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 'var(--space-2)' }}
          >
            {/* 「編集」と、形・「背景：写真 ▾」は 1 つの行に（2 段だと重ね方の見本が下の固定の欄に隠れ、最初の画面で選べなかった・2026-11-18 ui-critic）。
                幅が足りないとき（文字を大きくした端末）だけ、形と背景が次の行へ折り返す。文字ボタンの左右 4 は負の余白で打ち消す。 */}
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 'var(--space-3)', rowGap: 'var(--space-1)', marginLeft: 'calc(-1 * var(--space-1))' }}>
            <button
              type="button"
              disabled={status !== 'ready'}
              onClick={() => openEditor(false)}
              aria-hidden={status === 'error' || undefined}
              style={{ ...btnLink, alignItems: 'center', gap: 'var(--space-2)', color: status === 'ready' ? 'var(--accent)' : 'var(--text-3)', opacity: 1, cursor: status === 'ready' ? 'pointer' : 'default', display: status === 'error' ? 'none' : 'inline-flex' }}
            >
              <SlidersHorizontal size="1.1em" aria-hidden="true" />
              編集
            </button>
            {/* ✍️ 言葉を入れる（「編集」の中だけだと見つからなかった・2026-12-17 オーナー承認）。押すと編集の画面を言葉の欄から開く。
                もう言葉があるときは「言葉を直す」。 */}
            {status !== 'error' && (
              <button
                type="button"
                disabled={status !== 'ready'}
                onClick={() => openEditor(true)}
                style={{ ...btnLink, alignItems: 'center', gap: 'var(--space-2)', color: status === 'ready' ? 'var(--accent)' : 'var(--text-3)', opacity: 1, cursor: status === 'ready' ? 'pointer' : 'default', display: 'inline-flex' }}
              >
                <Type size="1.1em" aria-hidden="true" />
                {/* 上の「画像に入れる一文」（メモから選ぶ）と見分けるため「自分の」を付ける（2026-12-17 ui-critic） */}
                {phrase ? '自分の言葉を直す' : '自分の言葉を入れる'}
              </button>
            )}
            {/* 「編集」を出さない（画像を作れなかった）ときは左に寄せる（右に浮いて左が大きく空いた・2026-11-18 ui-critic）。 */}
            {(
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 'var(--space-3)', rowGap: 'var(--space-1)', marginLeft: status === 'error' ? 'var(--space-1)' : 'auto' }}>
            {formatInEditRow && formatSwitch}
            {(
              // 背景（写真・フィルム・紙…）と、撮る・アルバムから選ぶは「背景：◯ ▾」のメニュー 1 つに（2026-10-10・写真が無いときも 2026-11-26）。
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={!!bgMenu}
                onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setBgMenu({ x: r.right - 8, y: r.top - 8 }); }}
                // 控えめな文字ボタン（栗色は「一文を選ぶ」「編集」と主ボタンに残す・2026-10-10 ui-critic）。
                // 幅はいちばん長い名前（「背景：表紙の色」「背景：フィルム」＝約 6.5 字＝「：」は約物の詰めで半分＋▾）でそろえ、右に寄せる＝背景を替えても
                //   左の「投稿｜ストーリー」が横に動かない（2026-11-26 ui-critic）。
                style={{ ...btnLinkQuiet, display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', gap: 'var(--space-1)', whiteSpace: 'nowrap', minWidth: 'calc(6.5em + 1.1em + var(--space-3))', marginRight: 'calc(-1 * var(--space-1))' }}
              >
                {`背景：${STYLE_LABELS[effStyle]}`}
                <ChevronDown size="1.1em" aria-hidden="true" />
              </button>
            )}
            </div>
            )}
            </div>
            {bgMenu && <ContextMenu x={bgMenu.x} y={bgMenu.y} onClose={() => setBgMenu(null)} items={bgItems} />}
          </div>
        </div>

        {/* 重ね方（記録／数字／一文の見本・プレビューを左右に振っても切り替わる）と形（投稿 4:5／ストーリー 9:16）。
            見本 3 つと形の切り替えが 390 幅の 1 行に入るよう、見本の間は 4。 */}
        {/* 今年のメモを読めなかった間は、見本（空になる）を見せない（場所は残す＝読み直せたときに下が動かない）。 */}
        {/* 重ね方の見本（名前は 2 行ぶんの高さでそろえる）と、同じ行の右に形（投稿 4:5／ストーリー 9:16・縦に 2 つ）。
            シートの段を 1 つ減らす（2026-10-10 ui-critic）。透明（形が無い）のときは形を出さない。 */}
        {variants.length > 1 && (
        <div aria-hidden={yearError || undefined} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 'var(--space-2)', marginTop: 'calc(-1 * var(--space-1))', visibility: yearError ? 'hidden' : 'visible' }}>
            {/* 列の幅は名前の字の大きさで決める（文字が大きいときは 3 列＋次の行・形の切り替えは下の行へ回る＝名前が重ならない）。 */}
            {variants.length > 1 && (
            // 列は見本の数で決めた等分（名前の太さ・メニューの開け閉めで幅が動かない・2026-10-10 ui-critic）。
            //   文字が大きいときは、見本だけを 1 行に並べて横に送る（名前は読み上げだけ・形と背景が画面に残る）。
            <div
              role="radiogroup"
              aria-label="見せ方"
              className={largeText ? 'lvg-no-scrollbar' : undefined}
              style={largeText
                ? { flex: '1 1 100%', minWidth: 0, display: 'flex', gap: 'var(--space-2)', overflowX: 'auto', margin: '0 calc(-1 * var(--space-4))', padding: '0 var(--space-4)', WebkitOverflowScrolling: 'touch' }
                : { flex: '1 1 100%', minWidth: 0, fontSize: 'var(--text-meta)', display: 'grid', gridTemplateColumns: `repeat(${variants.length}, minmax(0, 1fr))`, gap: 'var(--space-1)', margin: '0 0 0 calc(-1 * var(--space-1))' }}
            >
              {variants.map((v) => {
                const on = v === variant;
                return (
                  <button key={v} type="button" role="radio" aria-checked={on} aria-label={VARIANT_LABELS[v]} onClick={() => { if (v !== variant) chooseVariant(v); }} style={{ ...thumbBtn, minWidth: 0, paddingLeft: largeText ? 'var(--space-1)' : 0, paddingRight: largeText ? 'var(--space-1)' : 0, flexShrink: 0 }}>
                    <canvas
                      ref={(el) => { thumbRefs.current[v] = el; }}
                      width={thumbW * 2}
                      height={THUMB_H * 2}
                      aria-hidden="true"
                      style={{ display: 'block', width: thumbW, height: THUMB_H, borderRadius: 'var(--radius)', background: effStyle === 'sticker' ? checker(8) : 'var(--fill)', boxShadow: ring(on) }}
                    />
                    {/* 名前はいつも 2 行（VARIANT_LINES）。選んだときの太字の幅を先に取っておく（見えない太字の写しを重ねる）。 */}
                    {!largeText && (
                      <span aria-hidden="true" style={{ ...swatchLabel(on), minHeight: '2.4em', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
                        {(VARIANT_LINES[v] || [VARIANT_LABELS[v]]).map((ln) => (
                          <span key={ln} style={{ display: 'grid', whiteSpace: 'nowrap' }}>
                            <span style={{ gridArea: '1 / 1' }}>{ln}</span>
                            <span style={{ gridArea: '1 / 1', fontWeight: 600, visibility: 'hidden' }}>{ln}</span>
                          </span>
                        ))}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            )}
            {/* 文字が大きいときは、選んでいる見せ方の名前を見本の下に 1 行で（見本の名前は出していないので・2026-10-10 ui-critic）。 */}
            {largeText && variants.length > 1 && (
              <div aria-hidden="true" style={{ flex: '1 1 100%', minWidth: 0, fontSize: 'var(--text-meta)', fontWeight: 600, color: 'var(--text-2)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {VARIANT_LABELS[variant]}
              </div>
            )}
            {/* 形の切り替え。文字が大きいときは「一文を選ぶ／編集」の行の右へ移す（最初の画面で見えるように）。 */}
            {effStyle !== 'sticker' && !formatInEditRow && formatSwitch}
        </div>
        )}

        {/* 背景は「編集」の行の右の「背景：◯ ▾」のメニュー 1 つ（写真の有無で同じ・2026-11-26）。 */}
      </div>
      {editorOpen && (
        <ShareEditor
          getOpts={getEditorOpts}
          drawKey={drawKey}
          ready={ready0 && !!drawKey}
          format={format}
          ground={drawStyle}
          canPan={canPan}
          photo={photo}
          view={view}
          onView={setView}
          items={items}
          hidden={hidden}
          onToggleItem={toggleItem}
          phrase={phrase}
          onPhrase={setPhrase}
          startWithPhrase={editorPhraseStart}
          onPhraseFocused={() => { keyboardReleaseRef.current?.(); keyboardReleaseRef.current = null; }}
          onRestore={restoreFromEditor}
          onClose={() => {
            // 中身の無い言葉は捨てる（入れかけでやめた）。
            if (phrase && !phraseDisplayText(phrase)) setPhrase(null);
            setEditorOpen(false);
          }}
        />
      )}
      {quotePicker && (
        <QuotePickerSheet
          candidates={candidates}
          selected={qi}
          selectedPart={quotePart && chosenMemo && quotePart.id === chosenMemo.id ? quotePart.text : null}
          allowNone={variant === 'record'}
          bookTitleOf={isPeriod ? (m) => ((books || []).find((b) => b.id === m.bookId)?.title || '') : null}
          onSelect={(i, part) => { setQuoteIndex(i); setQuotePart(i >= 0 && part ? { id: candidates[i]?.id, text: part } : null); haptic.light(); }}
          onClose={() => setQuotePicker(false)}
        />
      )}
    </BottomSheet>
  );
}
