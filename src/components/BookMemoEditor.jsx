import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useAppDataCache } from '../state/AppDataCache';
import { toMessage, toSaveMessage, OFFLINE_SAVE_MESSAGE } from '../lib/errors';
import { LIMITS, validateImageFile } from '../lib/limits';
import PhotoToTextButton from './PhotoToTextButton';
import { condenseMemo } from '../lib/ai';
import { ensureAiConsent } from '../lib/aiConsent';
import { usePaywall } from '../state/PaywallContext';
import { useToast } from './Toast';
import { useConfirm } from './ConfirmDialog';
import { btnPrimary as uiBtnPrimary, btnPrimaryOff as uiBtnPrimaryOff, btnGhost as uiBtnGhost, btnGhostOff as uiBtnGhostOff, input as uiInput } from '../styles/ui';
import { ensureHttps } from '../lib/url';
import { Sparkles, Undo2, ImagePlus, X, Plus } from 'lucide-react';
import { Chip } from './formPrimitives';
import { withPhraseBreaks } from './TightBubble';
import { useBlockEdgeSwipe } from '../hooks/useEdgeSwipeBack';
import { useBackLayer } from '../hooks/useHistoryBack';
import MemoLinks from './MemoLinks';
import { useMemoLinkFinder } from '../hooks/useMemoLinkFinder';
import { requestOpenMemo } from '../lib/openMemo';
import { isLargeText } from '../lib/largeText';
import PhotoLightbox from './PhotoLightbox';
import { pushEscape } from '../lib/escapeStack';
import { selectAllSoon } from '../lib/selectAllSoon';

// Use 100dvh so iOS Safari URL bar resizes don't break full-screen editor.
// Older browsers without dvh support gracefully ignore the property.
// 100dvh respects iOS Safari's dynamic URL bar; modern targets all support it.
// We also bind height to visualViewport via JS below for on-screen-keyboard fitting.
// 見た目は DESIGN.md のトークンのみ（QuickMemoSheet と同じ部品・同じ値）。
const overlay = {
  position: 'fixed',
  left: 0,
  right: 0,
  top: 0,
  bottom: 0,
  height: '100dvh',
  zIndex: 300,
  background: 'var(--bg)',
  display: 'flex',
  flexDirection: 'column',
  fontFamily: 'var(--font-ui)',
  color: 'var(--text)',
  paddingTop: 'env(safe-area-inset-top, 0px)',
};

const headerBar = {
  display: 'grid',
  gridTemplateColumns: 'max-content minmax(0, 1fr) max-content',
  alignItems: 'center',
  gap: 'var(--space-3)',
  padding: 'var(--space-1) var(--space-4)',
  borderBottom: '1px solid var(--separator)',
  background: 'var(--surface)',
  flexShrink: 0,
};

// 閉じるは「キャンセル」（メモを書くシート＝QuickMemoSheet と同じ言葉・DESIGN §5「シート・モーダルの『キャンセル』」:
// --text-2・17/400。決定は下の「保存」なので、取り消しは脇役・2026-09-29）。
const backBtn = {
  display: 'inline-flex',
  alignItems: 'center',
  minHeight: 'var(--tap-min)',
  minWidth: 'var(--tap-min)',
  padding: 0,
  background: 'none',
  border: 'none',
  color: 'var(--text-2)',
  // 押し込まれた画面の「‹ 戻り先」と同じ上限（文字最大で題の場所を食わない・DESIGN §5）。
  fontSize: 'min(var(--text-body), var(--text-bar-max))',
  fontWeight: 400,
  fontFamily: 'inherit',
  flexShrink: 0,
  whiteSpace: 'nowrap',
};

const body = {
  flex: 1,
  overflowY: 'auto',
  padding: 'var(--space-4) var(--space-4) var(--space-6)',
  display: 'flex',
  flexDirection: 'column',
  gap: 'var(--space-6)',
};

const footer = {
  display: 'flex',
  gap: 'var(--space-3)',
  padding: 'var(--space-3) var(--space-4) calc(var(--space-3) + var(--safe-bottom-kb))',
  borderTop: '1px solid var(--separator)',
  background: 'var(--surface)',
  flexShrink: 0,
};

const inp = { ...uiInput };

// メモは「読む文章」（DESIGN §2: 明朝 18・行間 1.6）。QuickMemoSheet と同じ。
const ta = {
  ...inp,
  resize: 'none', // Web のサイズ変更つまみは iOS の作法にない（メモを書くシートと同じ・2026-10-04）
  minHeight: 'calc(var(--space-20) * 2 + var(--space-10))', // 200（メモを書くシートの入力欄と同じ考え・トークンで）
  fontFamily: 'var(--font-read)',
  fontSize: 'var(--text-read)',
  lineHeight: 1.6,
};

const btnPrimary = { ...uiBtnPrimary, width: 'auto', flex: 1 };
const btnPrimaryOff = { ...uiBtnPrimaryOff, width: 'auto', flex: 1 };

const btnGhost = { ...uiBtnGhost, width: 'auto', flex: 1 };
const btnGhostOff = { ...uiBtnGhostOff, width: 'auto', flex: 1 };

// 行の中の副ボタン（DESIGN §5 btnRow: 高さ 44・15・600・文字は本文色）。
const btnRow = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 'var(--space-1)',
  minHeight: 'var(--tap-min)',
  padding: 'var(--space-2) var(--space-3)',
  borderRadius: 'var(--radius)',
  border: '1px solid var(--border)',
  background: 'transparent',
  color: 'var(--text)',
  fontSize: 'var(--text-sub)',
  fontWeight: 600,
  fontFamily: 'inherit',
  cursor: 'pointer',
};

// 文字ボタン（DESIGN §5「文字」: --accent・押せる範囲は高さ 44）。
const btnTextSm = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 'var(--space-1)',
  minHeight: 'var(--tap-min)',
  padding: 'var(--space-2) 0',
  border: 'none',
  background: 'transparent',
  color: 'var(--accent)',
  fontSize: 'var(--text-sub)',
  fontWeight: 600,
  fontFamily: 'inherit',
  cursor: 'pointer',
};

const fieldLabel = {
  fontSize: 'var(--text-caption)',
  color: 'var(--text-2)',
  fontWeight: 600,
  display: 'block',
  marginBottom: 'var(--space-2)',
};

// 選ぶためのチップ（44）の並び。行の間・チップ同士の間は 8、チップ→入力欄は 12（formPrimitives の TagInput と同じ）。
const tagChipRow = { display: 'flex', flexWrap: 'wrap', rowGap: 'var(--space-2)', columnGap: 'var(--space-2)', marginBottom: 'var(--space-3)' };

function blockEnter(e) {
  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
    e.preventDefault();
  }
}

// bookId / books: 本と本がつながる（ほかの本で似たことを書いたメモ・2026-10-01）に使う。無ければ出さない。
//   保存済みのメモを開いたとき＝いちばん下に「つながるメモ」、「保存して次へ」のあと＝いちばん上に 1 行（次に保存するまで）。
export default function BookMemoEditor({
  bookTitle,
  bookId = null,
  books = [],
  initial,
  defaultPageNumber = '',
  defaultText = '',
  defaultTags = [],
  // メモを書くシートから「全画面で書く」で書いた文を受け取ったとき（その文は未保存の書きかけ）。
  handedOver = false,
  allTags = [],
  onClose,
  onCreate,
  onUpdate,
}) {
  // 開いている間は左端スワイプで画面を戻さない（書きかけが確認なしに消えないように）
  useBlockEdgeSwipe(true);
  // ブラウザ / Android の「戻る」もこの画面だけを閉じる（書きかけがあれば「キャンセル」と同じ確認・2026-09-30）。
  // overBlock: 自分の useBlockEdgeSwipe があっても「戻る」をこの画面に渡す（QuickMemoSheet と同じ）。
  const requestCloseRef = useRef(null);
  useBackLayer(true, () => requestCloseRef.current?.(), { overBlock: true });
  const isEdit = Boolean(initial?.id);
  // 文字の大きさの設定が大きいとき（ルートの文字 22px 以上・ShareSheet / ImportSheet と同じ目安）。
  const [largeText] = useState(() => {
    try { return parseFloat(getComputedStyle(document.documentElement).fontSize) >= 22; } catch { return false; }
  });
  const [pageNumber, setPageNumber] = useState(
    initial?.pageNumber != null ? String(initial.pageNumber) : (defaultPageNumber !== '' ? String(defaultPageNumber) : '')
  );
  // 🖼 写真を大きく見る（2026-10-18）
  const [photoZoom, setPhotoZoom] = useState(false);
  const [text, setText] = useState(initial?.text || defaultText || '');
  // ✨ 凝縮（本田流レバレッジメモ化）— 元テキストを保持して「↩ 元に戻す」可能に。
  const [condensing, setCondensing] = useState(false);
  const [condensedFrom, setCondensedFrom] = useState(null);
  // 「保存して次へ」のあとの初期値（ページは前＋1・タグは空）。これと違うときだけ「書きかけ」とみなす（2026-11-25 点検）。
  const [nextBase, setNextBase] = useState(null);
  const toast = useToast();
  const confirmDialog = useConfirm();
  // 凝縮はプランの機能（フリーミアム）。無料プランなら有料プランの画面を開く（書きかけは残る）。
  const { requirePlan } = usePaywall();

  const handleCondense = async () => {
    if (condensing) return;
    if (!requirePlan('凝縮')) return;
    const src = text.trim();
    if (src.replace(/\s/g, '').length < 60) {
      toast.info('凝縮するには、もう少し長いメモが必要です。');
      return;
    }
    // 🤝 はじめて AI に送るときの同意（lib/aiConsent.js）。やめたら何も変えない。
    if (!(await ensureAiConsent('condense'))) return;
    setCondensing(true);
    try {
      const out = await condenseMemo({ text: src });
      if (out && out.trim() && out.trim() !== src) {
        setCondensedFrom(text); // 元に戻せるよう保持
        setText(out.trim());
        toast.success('凝縮しました。');
      } else {
        toast.error('凝縮できませんでした。少し時間をおいて、もう一度お試しください。');
      }
    } catch (e) {
      // 例外（429/通信断/API エラー）を握り潰すとスピナーが止まるだけで無反応に
      // 見え、連打を誘発する。必ず失敗を伝える（トークンの上限は案内・プランの案内は画面が開くので重ねない）。
      if (e?.notice) { if (!/^この AI 機能は/.test(e.message)) toast.info(e.message); }
      else toast.error(toMessage(e, '凝縮できませんでした。少し時間をおいて、もう一度お試しください。'));
    } finally {
      setCondensing(false);
    }
  };

  const undoCondense = () => {
    if (condensedFrom == null) return;
    setText(condensedFrom);
    setCondensedFrom(null);
  };
  const [tags, setTags] = useState(initial?.tags || defaultTags || []);
  const [tagInput, setTagInput] = useState('');
  const [photoFile, setPhotoFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [existingPhotoPath, setExistingPhotoPath] = useState(initial?.photoPath || null);
  const [removePhotoFlag, setRemovePhotoFlag] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savingHidden, setSavingHidden] = useState(false);
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  // 「保存して次へ」のあと少しのあいだ、ボタンの文字を「保存しました」にする。
  //   続けて書くときは下の知らせ（トースト）を出さない＝入力欄（タグ）に重ならない・2026-09-29。
  const [justSaved, setJustSaved] = useState(false);
  const justSavedTimerRef = useRef(null);
  useEffect(() => () => clearTimeout(justSavedTimerRef.current), []);
  const [errorMsg, setErrorMsg] = useState('');
  // 🔗 「保存して次へ」で保存したメモ（{ id, text }）。つながるメモを 1 行で出す（× で閉じる・次に保存したら入れ替わる）。
  const [lastSaved, setLastSaved] = useState(null);
  const { find: findLinks } = useMemoLinkFinder({ books, enabled: !!bookId && (isEdit || !!lastSaved) });
  const editLinks = useMemo(
    () => (bookId && isEdit && initial?.text ? findLinks({ text: initial.text, bookId, memoId: initial.id }) : []),
    [bookId, isEdit, initial, findLinks],
  );
  const savedLinks = useMemo(
    () => (bookId && lastSaved ? findLinks({ text: lastSaved.text, bookId, memoId: lastSaved.id }) : []),
    [bookId, lastSaved, findLinks],
  );
  const fileInputRef = useRef(null);
  const overlayRef = useRef(null);
  // ♿ 全画面エディタも Tab を内部に閉じ込める（背景の本詳細へ抜けない）。
  const trapRef = useFocusTrap(true);
  const bodyRef = useRef(null);

  // 新規メモは本文へ自動フォーカス（毎日の「ひとこと書く」を1タップ短縮）。
  // 編集時はフォーカスを奪わない（ページ/タグの微調整を邪魔しない）。QuickMemoSheet と同じ流儀。
  useEffect(() => {
    if (isEdit) return undefined;
    const t = setTimeout(() => bodyRef.current?.focus(), 80);
    return () => clearTimeout(t);
  }, [isEdit]);

  // Keyboard push-up: clamp the editor's height to visualViewport so the
  // bottom action bar stays visible when the on-screen keyboard appears.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const apply = () => {
      if (!overlayRef.current) return;
      overlayRef.current.style.height = `${vv.height}px`;
      // iOS Safari はフォーカス時にページが自動スクロールすると offsetTop > 0
      // になる。overlay は top:0 固定なので、translateY で可視ビューポートの
      // 先頭にピン留めしないと下部の保存バーがキーボード裏に潜る
      // （QuickMemoSheet と同じ追従思想。Capacitor resize:native では 0 で無害）。
      overlayRef.current.style.transform = vv.offsetTop ? `translateY(${vv.offsetTop}px)` : '';
    };
    apply();
    vv.addEventListener('resize', apply);
    vv.addEventListener('scroll', apply);
    return () => {
      vv.removeEventListener('resize', apply);
      vv.removeEventListener('scroll', apply);
    };
  }, []);

  // Generate preview URL from selected file
  useEffect(() => {
    if (!photoFile) {
      setPreviewUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(photoFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [photoFile]);

  // For edit mode: load signed URL of existing photo (via cache)
  const cache = useAppDataCache();
  const [existingPhotoUrl, setExistingPhotoUrl] = useState(() =>
    existingPhotoPath ? cache.getCachedPhotoUrl(existingPhotoPath) : null
  );
  useEffect(() => {
    let cancelled = false;
    if (!existingPhotoPath || removePhotoFlag) {
      setExistingPhotoUrl(null);
      return undefined;
    }
    const cached = cache.getCachedPhotoUrl(existingPhotoPath);
    if (cached) {
      setExistingPhotoUrl(cached);
      return undefined;
    }
    cache.fetchPhotoUrl(existingPhotoPath).then((url) => {
      if (!cancelled) setExistingPhotoUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [existingPhotoPath, removePhotoFlag, cache]);

  const addTag = (raw) => {
    const t = (raw || tagInput).trim();
    if (!t) return;
    if (!tags.includes(t)) setTags([...tags, t]);
    setTagInput('');
  };

  const removeTag = (i) => setTags(tags.filter((_, j) => j !== i));

  const resetForNext = (lastPage) => {
    setText('');
    // 前のメモの「元に戻す」（凝縮の前の文）を残さない（新しいメモで押すと前の文が入っていた・2026-11-25 点検）。
    setCondensedFrom(null);
    setNextBase({ page: Number.isFinite(lastPage) ? String(lastPage + 1) : '' });
    setTags([]);
    setTagInput('');
    setPhotoFile(null);
    setPreviewUrl(null);
    setExistingPhotoPath(null);
    setRemovePhotoFlag(false);
    setErrorMsg('');
    if (Number.isFinite(lastPage)) {
      setPageNumber(String(lastPage + 1));
    } else {
      setPageNumber('');
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
    // 続けて書けるように本文へカーソルを戻す（画面は動かさない・2026-11-26）。
    setTimeout(() => {
      try { bodyRef.current?.focus({ preventScroll: true }); } catch { /* ignore */ }
    }, 0);
  };

  const buildPayload = () => {
    const parsed = parseInt(pageNumber, 10);
    // 入力欄に打ちかけて未確定（Enter/＋を押す前）のタグも保存に含める＝取りこぼし防止。
    const pendingTag = tagInput.trim();
    const finalTags = pendingTag && !tags.includes(pendingTag) ? [...tags, pendingTag] : tags;
    return {
      pageNumber: Number.isFinite(parsed) ? Math.min(Math.max(parsed, 0), 99999) : null,
      text: text.trim(),
      photoFile: photoFile || null,
      tags: finalTags,
      removePhotoFlag,
    };
  };

  // 本文か写真があるときだけ「保存」を押せる（validate と同じ条件）。
  const canSave = Boolean(text.trim() || photoFile || existingPhotoPath);

  const validate = (payload) => {
    if (!payload.text && !payload.photoFile && !existingPhotoPath) {
      return '本文を入力するか、写真を添えてください。';
    }
    return null;
  };

  const save = async (continueAfter) => {
    if (busy) return;
    const payload = buildPayload();
    const v = validate(payload);
    if (v) {
      setErrorMsg(v);
      return;
    }
    // つながっていないときは画面を下げずに、その場で理由を出す（下げてから戻っていた・2026-11-26）。
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorMsg(OFFLINE_SAVE_MESSAGE);
      return;
    }
    setBusy(true);
    setErrorMsg('');
    // ⚡ 閉じる保存は、終わりを待たずに画面を下げる（メモを書くシートと同じ・2026-11-21）。保存できなかったら書いた文のまま戻す。
    const closeAfter = !(continueAfter && !isEdit);
    if (closeAfter) {
      try { document.activeElement?.blur?.(); } catch { /* ignore */ }
      setSavingHidden(true);
    }
    try {
      if (isEdit) {
        await onUpdate(initial.id, payload);
      } else {
        const created = await onCreate({
          pageNumber: payload.pageNumber,
          text: payload.text,
          photoFile: payload.photoFile,
          tags: payload.tags,
        }, { quiet: !!continueAfter });
        if (continueAfter) setLastSaved({ id: created?.id ?? null, text: payload.text });
      }
      if (continueAfter && !isEdit) {
        resetForNext(payload.pageNumber);
        setJustSaved(true);
        clearTimeout(justSavedTimerRef.current);
        justSavedTimerRef.current = setTimeout(() => setJustSaved(false), 1800);
      } else {
        onClose?.();
      }
    } catch (e) {
      console.error('memo save error', e);
      if (closeAfter && !mountedRef.current) {
        // 画面はもう無い: 書いた文をなくさないように、コピーできる知らせを出す。
        toast.show({
          type: 'error',
          message: 'メモを保存できませんでした。',
          duration: 15000,
          action: payload.text ? {
            label: '書いた文をコピー',
            onClick: () => { try { navigator.clipboard?.writeText(payload.text); } catch { /* ignore */ } },
          } : undefined,
        });
        return;
      }
      setSavingHidden(false);
      setErrorMsg(toSaveMessage(e, 'メモを保存できませんでした。'));
      // 書いていた欄へカーソルを戻す（画面は動かさない・2026-11-26）。
      setTimeout(() => {
        try { bodyRef.current?.focus({ preventScroll: true }); } catch { /* ignore */ }
      }, 0);
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };

  const onFile = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const err = validateImageFile(f);
    if (err) {
      setErrorMsg(err);
      // Reset the input so the user can pick again
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setErrorMsg('');
    setPhotoFile(f);
    setRemovePhotoFlag(false);
    setExistingPhotoPath(null);
  };

  const clearPhoto = () => {
    setPhotoFile(null);
    setPreviewUrl(null);
    // 「元写真を削除→新写真を選択→やっぱり削除」の順だと existingPhotoPath は
    // 既に null（onFile がクリア済み）でフラグが立たず、保存後に元写真が復活する。
    // このセッションの初期状態で写真を持っていたなら、プレビューを空にした時点で
    // 常に削除フラグを立てる（再度 onFile されれば false に戻るので置換は壊れない）。
    if (existingPhotoPath || initial?.photoPath) setRemovePhotoFlag(true);
    setExistingPhotoPath(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const suggestions = (allTags || []).filter((t) => !tags.includes(t));

  const shownPreview = previewUrl || existingPhotoUrl;

  // 文脈のある alt（事実ベース）: 本タイトル + ページ番号を補う
  const previewAlt = (() => {
    const parts = ['メモに添付する写真のプレビュー'];
    if (bookTitle) parts.push(`『${bookTitle}』`);
    if (pageNumber !== '' && pageNumber != null) parts.push(`p.${pageNumber}`);
    return parts.join(' ');
  })();

  // 閉じる（「キャンセル」・「戻る」で共通）。書きかけがあれば確かめる。閉じたら true、留まったら false。
  const requestClose = async () => {
    if (busy) return false;
    // 下書きを打ち込んだ状態の「戻る」は無確認で捨てない（本文・写真・
    // タグのいずれかが初期値から変わっている時だけ確認を挟む）。
    // ページ番号・写真を外したことも変更に数える（2026-09-29）。
    const initialPage = initial?.pageNumber != null ? String(initial.pageNumber) : (defaultPageNumber !== '' ? String(defaultPageNumber) : '');
    // シートから受け取った文は、まだどこにも保存されていない書きかけ（初期値と同じでも捨てる前に確かめる・2026-11-22 点検）。
    const dirty = nextBase ? (
      !!text.trim() || !!photoFile || String(pageNumber ?? '').trim() !== nextBase.page || tags.length > 0
    ) : (
      (handedOver && !isEdit && !!text.trim())
      || text !== (initial?.text || defaultText || '')
      || !!photoFile
      || removePhotoFlag
      || String(pageNumber ?? '').trim() !== initialPage.trim()
      || JSON.stringify(tags) !== JSON.stringify(initial?.tags || defaultTags || [])
    );
    if (dirty) {
      // 保存済みのメモを直しているときは、捨てても元のメモは残る（「書いたことを消す」だと
      // メモごと消えるように読める・2026-09-29）。
      const ok = await confirmDialog(isEdit ? {
        title: '保存していない変更があります',
        message: 'メモは元のまま残ります',
        confirmLabel: '変更を破棄',
        cancelLabel: '編集を続ける',
        danger: true,
      } : {
        // 新しいメモの書きかけ（本文はボタンの「破棄する」と同じ言葉で・2026-11-23）。
        title: '書きかけのメモがあります',
        message: '破棄すると、元に戻せません。',
        confirmLabel: '破棄する',
        cancelLabel: '編集を続ける',
        danger: true,
      });
      if (!ok) {
        // 「編集を続ける」: 本文にカーソルを戻す（確認の画面が閉じてフォーカスを返し終えてから）。
        setTimeout(() => {
          try { bodyRef.current?.focus({ preventScroll: true }); } catch { /* ignore */ }
        }, 0);
        return false;
      }
    }
    onClose?.();
    return true;
  };
  requestCloseRef.current = requestClose;
  // ⎋ Esc で閉じる（「キャンセル」と同じ確かめ方・メモを書くシートと同じ・2026-11-26）。保存中・凝縮中は閉じない。
  //   いちばん上の層だけが Esc を受ける積み重ね（lib/escapeStack）に入る。ガードは押したときの最新の状態で見る。
  const escGuardRef = useRef({ busy: false, condensing: false });
  escGuardRef.current = { busy, condensing };
  useEffect(() => pushEscape((e) => {
    if (e?.isComposing || escGuardRef.current.busy || escGuardRef.current.condensing) return;
    requestCloseRef.current?.();
  }), []);
  // つながるメモを押したら、書く画面を閉じて（書きかけがあれば確かめて）その本のそのメモを開く。
  const openLinked = async (book, memoId) => {
    if (!book?.id) return;
    if (await requestClose()) requestOpenMemo(book.id, memoId);
  };

  // body 直下へ portal で描く。本の詳細の .detail-enter は入場アニメの transform が残るため、
  // その中に置くと position: fixed が画面ではなく親基準になり、z-index も親の重なりに閉じ込め
  // られて、下のタブバーと「メモを書く」ボタンが保存ボタンの上に重なっていた。
  return createPortal(
    <div ref={(el) => { overlayRef.current = el; trapRef.current = el; }} style={savingHidden ? { ...overlay, visibility: 'hidden' } : overlay} aria-hidden={savingHidden ? 'true' : undefined} role="dialog" aria-modal="true" aria-label={isEdit ? 'メモを編集' : 'メモを書く'}>
      {/* 押し込まれた画面の上の行（DESIGN §5）: 左に「キャンセル」・中央に題（その下に書名）・右は左と同じ幅の空き
          （見えない「キャンセル」を置いて幅をそろえる＝文字の大きさが変わっても題が真ん中に来る・2026-10-11）。 */}
      {/* 文字が大きいときも題は中央（「キャンセル」も --text-bar-max で止まるので、左右の空きで題が縮みすぎない・2026-10-11 第 3 回の採点）。 */}
      <div style={largeText ? { ...headerBar, padding: 'var(--space-2) var(--space-4)' } : headerBar}>
        <button
          type="button"
          onClick={() => { requestClose(); }}
          // 保存中は押せない（薄くせず、文字の色だけ --text-3・DESIGN §5「押せないボタン」）。
          style={{ ...backBtn, cursor: busy ? 'default' : 'pointer', color: busy ? 'var(--text-3)' : backBtn.color }}
          aria-disabled={busy}
        >
          キャンセル
        </button>
        <div style={{ minWidth: 0, textAlign: 'center' }}>
          {/* 上の行の組み方はメモを書くシート・読む前のシートと共通（BottomSheet の eyebrow）: 小さな 1 行＝書名
              （13/--text-2・文字最大でも --text-bar-max まで＝題より大きくならない）、題＝操作の名前（17/600）。 */}
          {bookTitle && (
            // 題も --text-bar-max で止まるので、書名は 13:17 の比のまま止める（文字最大で書名が題と同じ大きさにならない）。
            <p style={{ fontSize: 'min(var(--text-meta), calc(var(--text-bar-max) * 13 / 17))', color: 'var(--text-2)', margin: 0, lineHeight: 1.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {`『${bookTitle}』`}
            </p>
          )}
          <p style={{ fontSize: 'min(var(--text-body), var(--text-bar-max))', color: 'var(--text)', fontWeight: 600, margin: 0, lineHeight: 1.3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {isEdit ? 'メモを編集' : 'メモを書く'}
          </p>
        </div>
        <span aria-hidden="true" style={{ ...backBtn, visibility: 'hidden', justifySelf: 'end' }}>キャンセル</span>
      </div>

      <div style={body}>
        {/* 🔗 「保存して次へ」のあと: いま保存したメモと似たことを、ほかの本でも書いていたら 1 行だけ（書き続けるのを邪魔しない） */}
        {!isEdit && savedLinks.length > 0 && (
          <MemoLinks variant="compact" links={savedLinks} onOpen={openLinked} onDismiss={() => setLastSaved(null)} />
        )}
        <div>
          <label htmlFor="memo-body" style={fieldLabel}>メモ本文</label>
          <textarea
            id="memo-body"
            ref={bodyRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            // 文字が大きいときは 1 行に収まる短い例（メモを書くシートと同じ・2026-10-11）。
            placeholder={isLargeText() ? '心が動いた一行' : '心が動いた一行を書き留める'}
            style={ta}
            maxLength={LIMITS.memoText}
          />
          {/* 上限まで入ったら（貼り付け・写真から書き起こした文が切れたときも）短く知らせる（2026-11-26）。 */}
          {text.length >= LIMITS.memoText && (
            <p role="status" style={{ margin: 'var(--space-1) 0 0', fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5 }}>
              {LIMITS.memoText.toLocaleString('ja-JP')} 字までです。
            </p>
          )}
          <div style={{ marginTop: 'var(--space-2)', display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3) var(--space-2)', alignItems: 'flex-start' }}>
            {/* 書き起こすボタンと、その下の「今月の残り N 回」（無料プラン）を 1 つにまとめる。
                ボタンと残りの行の間は 8・ほかのボタン（凝縮）との間は 12＝近さでどのボタンの行か分かる。 */}
            <div style={{ display: 'grid', rowGap: 'var(--space-2)', justifyItems: 'start' }}>
              <PhotoToTextButton
                onText={(t) =>
                  setText((prev) => (prev ? `${prev}\n${t}` : t).slice(0, LIMITS.memoText))
                }
              />
            </div>
            {/* ✨ 3行に凝縮 — 長文/OCR を本田流レバレッジメモ化。十分な長さの時だけ出す。 */}
            {text.trim().replace(/\s/g, '').length >= 60 && (
              <button
                type="button"
                onClick={handleCondense}
                disabled={condensing}
                aria-label="メモを凝縮する"
                // 凝縮中は薄くせず、枠と文字の色＋文言で示す（DESIGN §5「押せないボタン」・メモを書くシートと同じ）。
                style={condensing ? { ...btnRow, border: '1px solid var(--separator)', color: 'var(--text-3)', cursor: 'default' } : btnRow}
              >
                <Sparkles size={16} aria-hidden="true" />
                {condensing ? '凝縮中…' : '凝縮'}
              </button>
            )}
            {condensedFrom != null && (
              <button
                type="button"
                onClick={undoCondense}
                aria-label="凝縮を元に戻す"
                style={{ ...btnTextSm, padding: 'var(--space-2) var(--space-1)' }}
              >
                <Undo2 size={16} aria-hidden="true" />
                元に戻す
              </button>
            )}
          </div>
        </div>

        <div>
          <label htmlFor="memo-page" style={fieldLabel}>ページ番号</label>
          <input
            id="memo-page"
            type="number"
            inputMode="numeric"
            min={0}
            max={99999}
            value={pageNumber}
            onChange={(e) => setPageNumber(e.target.value)}
            // 押したら全体を選ぶ（打てばそのまま置き換わる・メモを書くシートと同じ・2026-12-16）
            onFocus={selectAllSoon}
            onKeyDown={blockEnter}
            placeholder="78"
            // 5 桁と左右の内側が収まる幅（文字の大きさに合わせて広がる・直書きの 140 をやめた）。
            style={{ ...inp, width: 'calc(7em + var(--space-8))', maxWidth: '100%' }}
          />
        </div>

        <div>
          {/* 「写真から書き起こす」（本文に文字を入れる）と区別して、写真そのものをメモに残すのは「写真を添える」。 */}
          <label style={fieldLabel}>写真を添える</label>
          {!shownPreview && (
            <>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                style={btnRow}
              >
                <ImagePlus size="1.2em" aria-hidden="true" style={{ flexShrink: 0 }} />
                {/* 何が起きるかをボタンの言葉で（上の「写真から書き起こす」＝本文に文字を入れる、と見分ける・2026-11-26 全体の UX 監査） */}
                写真をメモに残す
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={onFile}
                style={{ display: 'none' }}
              />
            </>
          )}
          {shownPreview && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', alignItems: 'flex-start' }}>
              {/* 押すと大きく見る（2026-10-18 オーナー・PhotoLightbox） */}
              <button
                type="button"
                onClick={() => setPhotoZoom(true)}
                aria-label="写真を拡大表示"
                style={{ display: 'block', maxWidth: '100%', padding: 0, background: 'none', border: 'none', cursor: 'zoom-in' }}
              >
                <img
                  src={ensureHttps(shownPreview)}
                  alt={previewAlt}
                  style={{
                    maxWidth: '100%',
                    maxHeight: 280,
                    borderRadius: 'var(--radius)',
                    border: '1px solid var(--separator)',
                    display: 'block',
                  }}
                />
              </button>
              {photoZoom && <PhotoLightbox src={shownPreview} alt={previewAlt} onClose={() => setPhotoZoom(false)} />}
              <button
                type="button"
                onClick={clearPhoto}
                style={{ ...btnTextSm, color: 'var(--error)' }}
              >
                <X size={16} aria-hidden="true" />写真を削除
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={onFile}
                style={{ display: 'none' }}
              />
            </div>
          )}
        </div>

        <div>
          <label htmlFor="memo-tag" style={fieldLabel}>タグ</label>
          {/* 本の追加・編集画面のタグ（formPrimitives の TagInput）と同じ形（DESIGN §5「選ぶためのチップ」44・2026-10-04）:
              付けたもの＝選択中のチップ（--accent-soft・押すと外す）、候補＝「＋ タグ」のチップ（押すと付ける）。
              打ちかけのタグを保存に含めるため、入力欄の状態はこの画面で持つ（TagInput は使わない）。 */}
          {tags.length > 0 && (
            <div style={tagChipRow}>
              {tags.map((t, i) => (
                <Chip key={`${t}-${i}`} size="select" active onClick={() => removeTag(i)} aria-label={`「${t}」を削除`}>
                  {t}
                  <X size="0.95em" aria-hidden="true" style={{ flexShrink: 0 }} />
                </Chip>
              ))}
            </div>
          )}
          {suggestions.length > 0 && (
            <div style={tagChipRow}>
              {suggestions.map((t) => (
                <Chip key={t} size="select" onClick={() => addTag(t)} aria-label={`「${t}」を追加`}>
                  <Plus size="0.95em" aria-hidden="true" style={{ flexShrink: 0 }} />
                  {t}
                </Chip>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
            <input
              id="memo-tag"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              placeholder="タグを追加"
              style={{ ...inp, flex: 1, minWidth: 0, width: 'auto' }}
              maxLength={LIMITS.tag}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  addTag();
                }
              }}
            />
            <button
              type="button"
              onClick={() => addTag()}
              disabled={!tagInput.trim()}
              style={{ ...(tagInput.trim() ? btnGhost : btnGhostOff), flex: 'none', padding: '0 var(--space-4)' }}
            >
              追加
            </button>
          </div>
        </div>


        {/* 🔗 保存済みのメモを開いたとき: いちばん下に「つながるメモ」（ほかの本で似たことを書いたメモ・見つかったときだけ） */}
        {isEdit && editLinks.length > 0 && <MemoLinks links={editLinks} onOpen={openLinked} />}
      </div>

      {/* 文字が大きいときは 2 つのボタンを縦に積む（決める「保存」を上・確かめるダイアログと同じきまり＝
          横に並べると「保存して／次へ」と割れる・2026-10-11 点検）。横に並べたときのボタンの中は文字最大で 1 行に 4〜5 字ほど
          なので、ここでは 6 字の「保存して次へ」も積む。 */}
      {/* 保存できなかった理由は、押した「保存」のすぐ上に出す（本文の下だと画面の外で、押しても何も起きないように見えた・
          オフラインは「つながってから、もう一度保存してください」＝toSaveMessage・2026-10-11 第 2 回の採点）。 */}
      {errorMsg && (
        <p role="alert" style={{ color: 'var(--error)', fontSize: 'var(--text-meta)', lineHeight: 1.5, margin: 0, padding: 'var(--space-3) var(--space-4) 0', background: 'var(--surface)', borderTop: '1px solid var(--separator)', flexShrink: 0, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks(errorMsg)}</p>
      )}
      <div style={{ ...(largeText && !isEdit ? { ...footer, flexDirection: 'column-reverse', gap: 'var(--space-2)' } : footer), ...(errorMsg ? { borderTop: 'none' } : null) }}>
        {!isEdit && (
          <button
            type="button"
            onClick={() => save(true)}
            disabled={busy || !canSave}
            style={busy || !canSave ? btnGhostOff : btnGhost}
          >
            <span aria-live="polite">{busy ? '保存中…' : justSaved ? '保存しました' : '保存して次へ'}</span>
          </button>
        )}
        {/* 本文も写真も無いうちは押せない（押してから叱らない・DESIGN §5「押せないボタン」）。 */}
        <button
          type="button"
          onClick={() => save(false)}
          disabled={busy || !canSave}
          style={busy || !canSave ? btnPrimaryOff : btnPrimary}
        >
          {busy ? '保存中…' : '保存'}
        </button>
      </div>
    </div>,
    document.body,
  );
}
