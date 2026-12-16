// 📚 本のステータス別フォーム（Phase エディタ）— App.jsx から抽出（#9 分割）。
//
// want(読みたい) → before(積読/投資設計) → reading(読書中) → done(読了) の 4 段階、
// それぞれの編集 UI。App.jsx の詳細/編集ビューから呼ばれる。共通プリミティブ
// （Field / TagInput / Stars / スタイル定数等）は ./formPrimitives に集約済み。
// ドメイン処理（保存・AI 実行・行動追加）は props 経由で App.jsx が渡す。
//
// ⚠️ 挙動は抽出前と不変。識別子名・props も不変（App.jsx 側の呼び出しはそのまま）。

import { useState, useRef, useEffect, useId, useLayoutEffect } from 'react';
import { autoGrowTextarea } from '../hooks/useComposerHeight';
import { todayLocal, fmtDateJa } from '../lib/dates';
import { ensureHttps } from '../lib/url';
import { toMessage } from '../lib/errors';
import {
  Search as IcSearch, Map as IcMap, ImagePlus as IcImagePlus,
  Target as IcTarget, ChevronDown as IcChevron, X as IcX,
} from 'lucide-react';
import { btnPrimary, btnPrimaryOff, btnGhost, btnGhostOff, btnText, btnLink, groupTitle, fieldNote } from '../styles/ui';
import { MiniCover } from './BookCards';
import DateInput from './DateInput';
import { LIMITS } from '../lib/limits';
import { useBookCover } from '../hooks/useBookCover';
import { useToast } from './Toast';
import MarkdownSections, { hasVisibleSections } from './MarkdownSections';
import { BookFieldsInput } from './BookFields';
import { fieldsOf, withFields } from '../lib/bookFields';
import {
  Field, SectionHeader, Stars, TagInput, Chip,
  inp, ta,
} from './formPrimitives';

/* ========== Phase Screens ========== */

// 🏷 分野とフォルダ（2026-10-11・lib/bookFields.js）。
//   分野＝決まった一覧から（アプリが自動で選び、本人が直せる・3 つまで）。form.tags に入る（分野でない前の版のタグは残す）。
//   フォルダ＝本人が自由に作る分け方（自動で入れない・すすめない）。入力欄の例は、まだフォルダが 1 つも無い人だけ（候補のチップと重ねない）。
//   form.fieldsTouched: 本人が分野を選んだ（保存のあと自動で付け直さない）/ form.fieldsAuto: アプリが選んだまま。
//   form.fieldsPending / fieldsFailed: サーバーが本の分野を見立てている間／見立てられなかった（検索で選んだ本・App.jsx）。
//   quietFail: 自動で選べなかったことを言わない（写真の道で本を追加するとき＝ページを撮るのが目的・2026-10-10 第 9 回 総点検）。
// ✏️ 書名・著者を直す（読みたい以外の編集・ふだんは畳む）。前は読みたいの本でしか直せず、手で入れた誤字や
//   違う版を選んだ本を、読み始めたあとに直せなかった（2026-11-25 点検）。保存は下の「保存」で一緒に（書名は必須）。
function TitleAuthorFold({ form, setForm }) {
  const titleId = useId();
  const authorId = useId();
  const empty = !String(form.title || '').trim();
  return (
    <details open={empty || undefined} style={{ ...softBox, padding: '0 var(--space-4)', marginTop: 'var(--space-6)', marginBottom: 'var(--space-6)' }}>
      <summary style={foldSummary}>
        書名・著者を直す
        <IcChevron size={20} aria-hidden="true" className="fold-chevron" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
      </summary>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', paddingBottom: 'var(--space-4)' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          <label htmlFor={titleId} style={groupTitle}>書名<span style={fieldNote}>（必須）</span></label>
          <input id={titleId} value={form.title || ''} onChange={(e) => setForm({ ...form, title: e.target.value })} aria-invalid={empty || undefined} style={empty ? { ...inp, border: '1px solid var(--error)' } : inp} maxLength={LIMITS.bookTitle} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
          <label htmlFor={authorId} style={groupTitle}>著者<span style={fieldNote}>（任意）</span></label>
          <input id={authorId} value={form.author || ''} onChange={(e) => setForm({ ...form, author: e.target.value })} style={inp} maxLength={LIMITS.bookAuthor} />
        </div>
      </div>
    </details>
  );
}

function FieldsAndFolders({ form, setForm, allFolders, quietFail = false }) {
  return (
    <>
      <BookFieldsInput
        fields={fieldsOf(form)}
        auto={!!form.fieldsAuto && !form.fieldsTouched}
        autoFrom={form.fieldsAutoStage === 'info' ? 'info' : 'title'}
        pending={!!form.fieldsPending && !form.fieldsTouched}
        failed={!quietFail && !!form.fieldsFailed && !form.fieldsTouched}
        onChange={(next) => setForm((f) => ({ ...f, tags: withFields(f.tags, next), fieldsTouched: true, fieldsAuto: false }))}
      />
      <Field label="フォルダ">
        <TagInput tags={form.collections || []} onChange={(c) => setForm((f) => ({ ...f, collections: c }))} allTags={allFolders} placeholder={(allFolders || []).length ? 'フォルダを追加' : '例：会社の課題図書'} aria-label="フォルダを追加" />
      </Field>
    </>
  );
}

// 積読・読書中・読了の編集画面で共通の小道具（DESIGN のトークンだけ）。
// 面・枠・見出しは本の詳細の畳む見出し（App.jsx の detailsStyle / summaryStyle）と同じ。
// ラベルに飾りのアイコンは付けない（DESIGN §3-2・見出しは文字だけ）。
const softBox = {
  background: 'var(--surface)',
  border: '1px solid var(--separator)',
  borderRadius: 'var(--radius)',
  padding: 'var(--space-3) var(--space-4)',
  marginBottom: 'var(--space-6)',
  lineHeight: 'var(--leading-base)',
};
// 畳む見出し（details の summary）。押せると分かるよう右端にシェブロンを置く。
const foldSummary = {
  minHeight: 48,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 'var(--space-2)',
  listStyle: 'none',
  cursor: 'pointer',
  fontSize: 'var(--text-body)',
  fontWeight: 600,
  color: 'var(--text)',
};
// 空の日付欄は付随情報の色（未入力と分かる）。
const dateInp = (value) => ({ ...inp, color: value ? 'var(--text)' : 'var(--text-3)' });

// Phase 1: 読みたい → just register
// 本を追加するときのフォーム（検索結果を選んだ後・手動入力の両方）。既存の「読みたい」本の編集でも使う。
// DESIGN: 主ボタンは「保存」1 つ・説明の補足文なし・チップは 32/44・表紙は本の形（角丸 4）。

// 本の状態の選択肢。定義は GLOSSARY（読みたい=気になる本 / 積読=手元にあって、これから読む本）。
// 画面には説明文を出さず、title（長押し・ホバー）にだけ定義を持たせる。
const ADD_STATUSES = [
  { v: 'want', label: '読みたい', def: '気になる本' },
  { v: 'before', label: '積読', def: '手元にあって、これから読む本' },
  { v: 'reading', label: '読書中', def: 'いま読んでいる本' },
  { v: 'done', label: '読了', def: '読み終えた本' },
];
const COVER_W = 60;
const COVER_H = Math.round(COVER_W * 1.42); // MiniCover と同じ縦横比
const COVER_RADIUS = 4; // DESIGN §4 の例外: 本の表紙は本の形として角丸 4

// forPhoto: 初回ガイドの「本のページを撮る」から本を追加しているとき（2026-10-10 第 9 回 総点検）。
//   分野・フォルダは「分野・フォルダ」の 1 行に畳み（押すと開く）、自動で選べなかった知らせは出さない（目的はページを撮ること）。
export function WantPhase({ form, setForm, onSave, saving = false, onSearchOpen, allFolders, forPhoto = false }) {
  const [fieldsOpen, setFieldsOpen] = useState(!forPhoto);
  const fileInputRef = useRef(null);
  const { uploadCover } = useBookCover();
  const toast = useToast();
  const [uploading, setUploading] = useState(false);
  // 状態のチップが自動で入れた読書開始日か（自分で入れた日付・もともとの日付は、読みたい／積読へ戻しても消さない）。
  const autoStartRef = useRef(false);

  const onPickCover = async (e) => {
    const file = e.target.files?.[0];
    if (e.target) e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      // uploadCover の中で validateImageFile（10MB / JPEG・PNG・WebP）を通す。
      const url = await uploadCover(file);
      if (url) setForm({ ...form, cover: url });
    } catch (err) {
      toast.error(toMessage(err, '表紙の写真を保存できませんでした。もう一度お試しください。'));
    } finally {
      setUploading(false);
    }
  };

  const pickCover = () => fileInputRef.current?.click();
  const clearCover = () => setForm({ ...form, cover: '' });
  // 表紙の画像が本当に読めたときだけ「外す」を出す（読めない URL だと自動で作った表紙が出るので、
  // その下に「外す」があると外すものが無いのに文字だけ見える・2026-09-27）。
  const [coverOk, setCoverOk] = useState(false);
  useEffect(() => {
    setCoverOk(false);
    if (!form.cover) return undefined;
    let alive = true;
    const img = new Image();
    img.onload = () => { if (alive) setCoverOk((img.naturalWidth || 0) > 1 && (img.naturalHeight || 0) > 1); };
    img.onerror = () => { if (alive) setCoverOk(false); };
    img.src = ensureHttps(form.cover);
    return () => { alive = false; };
  }, [form.cover]);
  const canSave = !!form.title.trim();
  // 書名が空で「保存」を押したとき: ボタンは薄くせず（白文字が読めなくなる）、書名の欄へ戻して 1 行で知らせる。
  const titleRef = useRef(null);
  const [titleMissing, setTitleMissing] = useState(false);
  const titleErrId = useId();
  const titleInputId = useId();
  const authorInputId = useId();
  // 「手動で入力する」で開いた（書名がまだ空の）ときは、書名の欄から書き始められるようにする（1 タップ減らす・2026-10-04）。
  useEffect(() => {
    if (form.addedVia === 'manual' && !String(form.title || '').trim()) {
      const t = setTimeout(() => { try { titleRef.current?.focus({ preventScroll: true }); } catch { /* ignore */ } }, 80);
      return () => clearTimeout(t);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.id]);
  const handleSaveClick = () => {
    if (!canSave) {
      setTitleMissing(true);
      try { titleRef.current?.focus(); } catch { /* ignore */ }
      return;
    }
    onSave();
  };

  return (
    <div>
      {/* 検索から来たとき（戻るが「‹ 検索」）は同じ操作を 2 か所に出さない。 */}
      {onSearchOpen && (
      <button type="button" onClick={onSearchOpen} style={{ ...btnGhost, marginBottom: 'var(--space-6)' }}>
        <IcSearch size={20} aria-hidden="true" />
        書名・著者・ISBN で探す
      </button>
      )}

      {/* 表紙は書名の欄の上端にそろえる（「書名を入れてください」が出て右の欄が伸びても、表紙が上下に動かない・2026-09-29）。 */}
      <div style={{ display: 'flex', gap: 'var(--space-3)', alignItems: 'flex-start', marginBottom: 'var(--space-6)' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0, width: COVER_W }}>
          {form.cover ? (
            <>
              <button
                type="button"
                onClick={pickCover}
                disabled={uploading}
                aria-label="表紙写真を変更"
                style={{ display: 'block', padding: 0, border: 'none', background: 'none', borderRadius: COVER_RADIUS, cursor: 'pointer', opacity: uploading ? 0.5 : 1 }}
              >
                <MiniCover book={{ id: form.id || 'new', title: form.title, cover: form.cover }} width={COVER_W} radius={COVER_RADIUS} />
              </button>
              {coverOk && (
                <button
                  type="button"
                  onClick={clearCover}
                  disabled={uploading}
                  aria-label="表紙を外す"
                  // 本を追加の画面で赤い「削除」だと本そのものを消すように読めた。フォームから表紙を外すだけ
                  // （保存するまで本は変わらない）なので、ふつうの文字ボタン（DESIGN §5・--accent）で「外す」（2026-10-04）。
                  // 「外す」だけでは何を外すか分からなかった（2026-12-16 使用感の点検）→「表紙を外す」（表紙の幅 60 に 2 行で）。
                  style={{ ...btnLink, width: COVER_W, padding: 0, lineHeight: 1.4, textAlign: 'center', justifyContent: 'center', wordBreak: 'keep-all' }}
                >
                  表紙<wbr />を<wbr />外す
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={pickCover}
              disabled={uploading}
              aria-label="表紙写真をアップロード"
              aria-busy={uploading || undefined}
              style={{
                width: COVER_W, height: COVER_H, borderRadius: COVER_RADIUS,
                border: '1px solid var(--border)', background: 'var(--fill)', color: 'var(--text-2)',
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 'var(--space-1)',
                padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 'var(--text-caption)', fontWeight: 600,
              }}
            >
              {uploading ? '…' : (<><IcImagePlus size={20} aria-hidden="true" />表紙</>)}
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            /* capture を意図的に外す: iOS の標準アクションシート (写真を撮る /
               フォトライブラリ / ファイルを選択) を出すため。capture を指定
               するとカメラに直行してしまい、スクショや既存写真からの選択が
               できなくなる。 */
            onChange={onPickCover}
            style={{ display: 'none' }}
          />
        </div>
        {/* 欄の名前は placeholder だけにせず、欄の上に常に出す（書き始めると消えて何の欄か分からなくなる・
            DESIGN §5 入力欄: 見出し 12/600 ＋「（必須）」「（任意）」13/400/--text-2・2026-09-29）。 */}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            <label htmlFor={titleInputId} style={groupTitle}>書名<span style={fieldNote}>（必須）</span></label>
            <input id={titleInputId} aria-label="書名（必須）" ref={titleRef} value={form.title} onChange={(e) => { setTitleMissing(false); setForm({ ...form, title: e.target.value }); }} aria-invalid={titleMissing || undefined} aria-describedby={titleMissing ? titleErrId : undefined} style={titleMissing ? { ...inp, border: '1px solid var(--error)' } : inp} maxLength={LIMITS.bookTitle} />
            {titleMissing && <p id={titleErrId} role="alert" style={{ margin: 0, fontSize: 'var(--text-meta)', color: 'var(--error)' }}>書名を入力してください</p>}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
            <label htmlFor={authorInputId} style={groupTitle}>著者<span style={fieldNote}>（任意）</span></label>
            <input id={authorInputId} aria-label="著者（任意）" value={form.author || ""} onChange={(e) => setForm({ ...form, author: e.target.value })} style={inp} maxLength={LIMITS.bookAuthor} />
          </div>
        </div>
      </div>


      {/* 📖 既読クイック追加: 「もう読んだ／読んでいる」本は、読みたい→読書前→
          読書中 の遷移や投資目的ゲートを経ずに、ここで状態を選んで直接
          読書中/読了で保存 → 保存後すぐ本詳細のメモ欄が開く（メモだけ残したい
          人の入口摩擦を無くす）。保存ボタンの文言（保存してメモを書く）がそれを伝える。 */}
      <Field label="この本の状態">
        {/* DESIGN §5「選ぶためのチップ」: 見た目も 44・15px。負の余白は使わない（見出し→チップ 8・チップ→保存 24）。
            390pt 幅でも 4 つが 1 行に収まるよう、横一列の等分チップは左右の余白を 8 にする。 */}
        {/* 文字を大きくしたときは 4 つが 1 行に入らず文字がはみ出していたので、入らなければ折り返す（2 列に・2026-12-16 使用感の点検）。
            1 つの幅の下限は「読みたい」の 4 字＋左右の余白（ふだんの文字の大きさでは 390 幅で 4 つが 1 行のまま）。 */}
        <div role="radiogroup" aria-label="この本の状態" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(calc(4 * var(--text-sub) + var(--space-4)), 1fr))', columnGap: 'var(--space-2)', rowGap: 'var(--space-2)' }}>
          {ADD_STATUSES.map((s) => {
            const active = (form.status || 'want') === s.v;
            return (
              <Chip
                key={s.v}
                size="select"
                stretch
                active={active}
                role="radio"
                aria-checked={active}
                title={s.def}
                onClick={() => {
                  const today = todayLocal();
                  // 日付は選んだ状態から決め直す（読了→読書中に戻したら読了日を消す・読みたい／積読に戻したら
                  // チップが入れた開始日を消す）。
                  const started = s.v === 'reading' || s.v === 'done';
                  // 更新関数の外で決める（StrictMode で更新関数が 2 回呼ばれても印がずれないように）。
                  let startDate = form.startDate;
                  if (started && !form.startDate) { startDate = today; autoStartRef.current = true; }
                  else if (!started && autoStartRef.current) { startDate = ''; autoStartRef.current = false; }
                  setForm((f) => ({
                    ...f,
                    status: s.v,
                    startDate,
                    doneDate: s.v === 'done' ? (f.doneDate || today) : '',
                  }));
                }}
              >
                {s.label}
              </Chip>
            );
          })}
        </div>
        {/* 読了を選んだら、読み終えた日が何になるかを 1 行で（今日で入る・あとで本の編集から変えられる・2026-09-29）。 */}
        {form.status === 'done' && (
          <p style={{ margin: 'var(--space-2) 0 0', fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5 }}>
            読み終えた日：{!form.doneDate || form.doneDate === todayLocal() ? '今日' : fmtDateJa(form.doneDate)}（あとで変えられます）
          </p>
        )}
      </Field>

      {/* 押した瞬間から「保存中…」（薄くしない・文言だけ変える＝DESIGN §5 押せないボタン）。 */}
      <button type="button" onClick={handleSaveClick} aria-busy={saving || undefined} style={btnPrimary}>
        {saving ? '保存中…' : (form.status === 'reading' || form.status === 'done') ? (forPhoto ? '保存してページを撮る' : '保存してメモを書く') : '保存'}
      </button>

      {/* 分野・フォルダは任意なので、主ボタンより下に（最初の画面で「保存」が見えるように）。 */}
      <div style={{ marginTop: fieldsOpen ? 'var(--space-8)' : 'var(--space-4)' }}>
      {fieldsOpen ? (
        <FieldsAndFolders form={form} setForm={setForm} allFolders={allFolders} quietFail={forPhoto} />
      ) : (
        // 畳んだ 1 行（本の詳細の畳む見出しと同じ形・右にシェブロン）。押すと欄を開く。
        <button
          type="button"
          onClick={() => setFieldsOpen(true)}
          aria-expanded="false"
          // 本文の大きさ・400・--text-2（任意の欄なので、主ボタンや見出しより目立たせない・2026-10-11 ui-critic）。
          style={{ ...foldSummary, width: '100%', padding: 0, background: 'none', border: 'none', fontFamily: 'inherit', textAlign: 'left', fontSize: 'var(--text-body)', fontWeight: 400, color: 'var(--text-2)' }}
        >
          分野・フォルダ
          <IcChevron size="1.1em" aria-hidden="true" style={{ flexShrink: 0, color: 'var(--text-3)' }} />
        </button>
      )}
      </div>
    </div>
  );
}

// Phase 2: 読書前（投資設計）
export function BeforePhase({
  form,
  setForm,
  onSave,
  aiLoading,
  onRunStrategy,
  onRunStrategyEdit,
  onUndoStrategy,
  hasStrategyHistory,
  onAddRelatedBook,
  addingTitles,
  savedAsBefore = true, // 編集を始めたときにすでに積読だったか（そのときだけ保存で読書中に進む）
  briefSlot = null, // 📖 この本で学べること（App.jsx が BookBrief variant="fold" を渡す・得たいことの欄の上・2026-10-08）
  allFolders, // 🗂 フォルダの候補（ほかの状態の編集と同じ分野・フォルダの欄を下に・2026-10-11）
}) {
  const [editInstruction, setEditInstruction] = useState('');
  const submitEdit = () => {
    const v = editInstruction.trim();
    if (!v) return;
    // 直して保存できたときだけ欄を空にする（プランの案内・同意をやめた・失敗では書いた言葉を残す）。
    Promise.resolve(onRunStrategyEdit?.(v)).then((ok) => { if (ok) setEditInstruction(''); });
  };

  const planReady = !!form.investPurpose?.trim();

  // 開いたとき「得たいこと」が空なら、そこから書けるようにする（必須の欄・2026-09-29）。
  // 画面を開いたときの親の処理（前の画面の入力を外す・先頭へ戻す）が済んでから当てる。
  const purposeRef = useRef(null);
  useEffect(() => {
    if ((form.investPurpose || '').trim()) return undefined;
    const t = setTimeout(() => {
      try { purposeRef.current?.focus({ preventScroll: true }); } catch { /* ignore */ }
    }, 150);
    return () => clearTimeout(t);
    // 開いたときの 1 回だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 仮説の欄は中身の高さまで伸ばす（「この本で学べること」の仮説の例を足すと 3 行を超え、欄の中で 1 行目が欠けていた・2026-10-08 ui-critic）。
  const hypothesisRef = useRef(null);
  useLayoutEffect(() => {
    autoGrowTextarea(hypothesisRef.current); // 枠の上下 1px ずつ足す・本物の欄を縮めずに測る（iPhone で打つたびにずれない）
  }, [form.hypothesis]);

  // 読書計画シートを作りはじめたら、下に出る形（スケルトン）を 1 回だけ画面に入れる
  // （ボタンが画面の下の方にあると、押しても何も起きていないように見えるため・2026-09-29）。
  // すでに全部見えているときは動かさない。上の余白は scrollMarginTop（上に固定の行があっても隠れない）。
  const planSkeletonRef = useRef(null);
  const planScrolledRef = useRef(false);
  const showPlanSkeleton = aiLoading && !form.aiStrategy;
  useEffect(() => {
    if (!aiLoading) { planScrolledRef.current = false; return; }
    if (!showPlanSkeleton || planScrolledRef.current) return;
    const el = planSkeletonRef.current;
    if (!el) return;
    planScrolledRef.current = true;
    const r = el.getBoundingClientRect();
    const vh = window.innerHeight || document.documentElement.clientHeight;
    // 下に固定の「保存」の行があるので、その分（約 1/4 画面）を見えない所として扱う。
    if (r.top >= 0 && r.bottom <= vh * 0.75) return;
    let reduce = false;
    try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { /* ignore */ }
    try { el.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' }); } catch { /* ignore */ }
  }, [aiLoading, showPlanSkeleton]);

  return (
    <div>
      <Field label="読書開始日">
        <DateInput value={form.startDate || ""} onChange={(e) => setForm({ ...form, startDate: e.target.value })} style={dateInp(form.startDate)} aria-label="読書開始日" />
      </Field>

      {/* 📖 読む前に「この本で何を学べるか」をつかんでから、得たいこと・課題・仮説を書く（2026-10-08 オーナー）。 */}
      {briefSlot}

      {/* ⚠️ 得たいこと〜読書計画シートは AI にゲートしない。AI を使わない / 月次上限 /
          オフラインのユーザーも、得たいことさえ書けば読書を開始できる（AI は任意の補助）。 */}

      <Field label={<>この本から得たいこと<span style={fieldNote}>（必須）</span></>}>
        <textarea
          aria-label="この本から得たいこと（必須）"
          ref={purposeRef}
          value={form.investPurpose || ""}
          onChange={(e) => setForm({ ...form, investPurpose: e.target.value })}
          placeholder="例：営業成績を半年で1.5倍にする／物語をゆっくり味わう"
          rows={3}
          style={ta}
          maxLength={LIMITS.memoText}
        />
      </Field>
      {/* 得たいことを書き換えたあとでも、AI 選書で入力した内容へ戻せる */}
      {form.sourceQuery && (form.investPurpose || '').trim() !== form.sourceQuery.trim() && (
        <button
          type="button"
          onClick={() => setForm({ ...form, investPurpose: form.sourceQuery })}
          // 属する「得たいこと」の欄の 8 下に付ける（Field の下の 24 を 8 まで打ち消す）。左の 4 も打ち消して文字の端を 16 に。
          // 行の箱（inline）だと行の高さのぶん浮くので、ブロックの flex にして幅は文字ぶんだけ（2026-09-29）。
          style={{ ...btnLink, display: 'flex', width: 'fit-content', margin: 'calc(var(--space-2) - var(--space-6)) 0 var(--space-3) calc(-1 * var(--space-1))' }}
        >
          AI 選書で入力した内容に戻す
        </button>
      )}

      <Field label="現在の課題">
        <textarea
          aria-label="現在の課題"
          value={form.currentChallenge || ""}
          onChange={(e) => setForm({ ...form, currentChallenge: e.target.value })}
          placeholder="例：初回商談で信頼構築に時間がかかる"
          rows={3}
          style={ta}
          maxLength={LIMITS.memoText}
        />
      </Field>

      <Field label="仮説">
        <textarea
          aria-label="仮説"
          ref={hypothesisRef}
          value={form.hypothesis || ""}
          onChange={(e) => setForm({ ...form, hypothesis: e.target.value })}
          placeholder="例：信頼を築く型を学べば、初回商談が短くなるのでは"
          rows={3}
          style={ta}
          maxLength={LIMITS.memoText}
        />
      </Field>

      {form.bookReason && (
        <div style={softBox}>
          <p style={groupTitle}>AI の選書理由</p>
          <p style={{ fontSize: 'var(--text-sub)', color: 'var(--text)', lineHeight: 'var(--leading-base)', margin: 'var(--space-1) 0 0', whiteSpace: 'pre-wrap' }}>
            {form.bookReason}
          </p>
        </div>
      )}

      <button
        type="button"
        onClick={onRunStrategy}
        disabled={!planReady || aiLoading}
        aria-busy={aiLoading || undefined}
        // 押せない（「得たいこと」が空・作成中）は薄くせず btnGhostOff（DESIGN §5）。作成中は文言でも示す。
        style={planReady && !aiLoading ? btnGhost : btnGhostOff}
      >
        <IcMap size={16} aria-hidden="true" />
        {aiLoading ? "作っています…" : (form.aiStrategy ? "読書計画シートを作り直す" : "読書計画シートを作る")}
      </button>
      {/* 作成中は点だけにしない（DESIGN §5）。ボタンの「作成中…」＋シートの形のスケルトン。 */}
      {showPlanSkeleton && (
        // 入れるときは「作成中…」のボタンも見えるよう、上にボタンの高さ＋余白ぶん空ける。
        <div ref={planSkeletonRef} className="ai-skeleton" aria-hidden="true" style={{ marginTop: 'var(--space-3)', scrollMarginTop: 'calc(var(--space-12) + var(--space-4))' }}>
          <div className="ai-skeleton-line" style={{ width: '90%' }} />
          <div className="ai-skeleton-line" style={{ width: '76%' }} />
          <div className="ai-skeleton-line" style={{ width: '58%' }} />
        </div>
      )}
      {form.aiStrategy && (
        <div style={{ marginTop: 'var(--space-6)' }}>
          <p style={{ ...groupTitle, margin: '0 0 var(--space-2)' }}>
            読書計画シート
            {aiLoading && <span className="streaming-cursor" aria-hidden="true" style={{ marginLeft: 'var(--space-1)' }} />}
          </p>
          {/* aiLoading 中（書いている途中・書誌で確かめている途中）は onAddRelatedBook を渡さず、
              関連書籍の節は見出しと骨組みだけ（pendingRelated・確かめる前の書名を小見出しで見せない・2026-10-04）。
              途中の不完全な 『title』 を押されてもデータが壊れない。 */}
          <MarkdownSections
            text={form.aiStrategy}
            onAddRelatedBook={aiLoading ? undefined : onAddRelatedBook}
            addingTitles={addingTitles}
            pendingRelated={aiLoading}
          />

          {/* 修正のお願い: 今のシート＋自由文の指示を AI に渡す。1 つ前は端末に残し、元に戻せる。 */}
          <div style={{ ...softBox, marginTop: 'var(--space-3)', marginBottom: 0 }}>
            <p style={{ ...groupTitle, margin: '0 0 var(--space-2)' }}>
              直したいところ
            </p>
            <textarea
              value={editInstruction}
              onChange={(e) => setEditInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === "Enter" && (e.shiftKey || e.metaKey || e.ctrlKey)) {
                  e.preventDefault();
                  submitEdit();
                }
              }}
              placeholder="例：もっと簡潔に / 営業視点を強化"
              rows={2}
              style={{ ...ta, minHeight: 64, maxHeight: 200 }}
              maxLength={LIMITS.memoText}
              aria-label="読書計画シートの修正指示"
              disabled={aiLoading}
            />
            <div style={{ display: "flex", gap: 'var(--space-2)', marginTop: 'var(--space-2)', flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={submitEdit}
                disabled={!editInstruction.trim() || aiLoading}
                aria-busy={aiLoading || undefined}
                // 押せないときは薄くせず btnGhostOff（DESIGN §5）。行の中の副ボタンなので 44・15。
                style={{ ...(editInstruction.trim() && !aiLoading ? btnGhost : btnGhostOff), width: 'auto', minHeight: 44, padding: '0 var(--space-4)', fontSize: 'var(--text-sub)' }}
              >
                {aiLoading ? "修正中…" : "修正する"}
              </button>
              {hasStrategyHistory && !aiLoading && (
                <button
                  type="button"
                  onClick={onUndoStrategy}
                  style={{ ...btnText, minHeight: 44, fontSize: 'var(--text-sub)' }}
                  aria-label="ひとつ前の読書計画シートに戻す"
                >
                  元に戻す
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 「AIで本を解析する」は 2026-09-27 に廃止（読書計画シートと役割が重なる・原価の節約）。
          以前に解析した本だけ、結果を畳んで残す（相談の材料＝著者の意図として使い続ける）。 */}
      {/* 本を挙げる節を外すと何も残らないときは、畳みごと出さない（2026-10-04） */}
      {hasVisibleSections(form.aiAnalysis, { hideRelatedBooks: true }) && (
        <details style={{ ...softBox, padding: '0 var(--space-4)', marginTop: 'var(--space-6)', marginBottom: 0 }}>
          <summary style={foldSummary}>
            以前の AI 解析を見る
            <IcChevron size={20} aria-hidden="true" className="fold-chevron" style={{ color: 'var(--text-3)', flexShrink: 0 }} />
          </summary>
          <div style={{ paddingBottom: 'var(--space-4)' }}>
            {/* 書誌で確かめていない以前の出力なので、本を挙げる節は出さない（「読みたいに追加」も・2026-10-04） */}
            <MarkdownSections text={form.aiAnalysis} hideRelatedBooks />
          </div>
        </details>
      )}

      {/* 🏷🗂 分野とフォルダ（ほかの状態の編集と同じ・2026-10-11 オーナー「この画面でもフォルダ分けできるように」） */}
      <div style={{ marginTop: 'var(--space-6)' }}>
        <TitleAuthorFold form={form} setForm={setForm} />
      <FieldsAndFolders form={form} setForm={setForm} allFolders={allFolders} />
      </div>

      {/* 保存は画面の下に固定（App.jsx の編集画面の footer・EditSaveBar）。
          得たいことが書けていれば保存と同時に読書中へ自動遷移する（handleSave と同じ条件・
          status='before' のみ）。読書計画シートは任意の補助で、遷移の条件には含めない。 */}
    </div>
  );
}

// 編集画面（積読・読書中・読了）の「保存」。画面の下に固定し、上に区切り線（iOS の作成画面の作法）。
// 本を追加する画面（WantPhase）は従来どおり本文中の主ボタン（タグ・フォルダより上）。
// disabled: 読書計画シートを作っている間など、保存するとシートが途中で切れるとき（押せない主ボタン＝薄くしない・2026-09-29）。
// onStart: 積読の読書計画の編集で得たいことがあるときだけ。状態を変えない「保存」（副）と「保存して読書を開始」（主）を
//   並べる（2026-10-09・以前は「保存して読書を開始」だけで、保存すると必ず読書中になった）。
//   文字を大きくして横に並ばないときは縦に積む（主ボタンを上に）。
// data-toast-above: 下に固定した欄より上に知らせを浮かべる（CLAUDE.md の知らせの決まり・2026-10-09）。
export function EditSaveBar({ onSave, onStart = null, label = '保存', saving = false, disabled = false }) {
  const [pressed, setPressed] = useState(null); // 'save' | 'start'（押した方だけ「保存中…」）
  const off = disabled || saving;
  const barStyle = { flexShrink: 0, borderTop: '1px solid var(--separator)', background: 'var(--bg)', padding: 'var(--space-3) var(--space-4) calc(var(--space-3) + env(safe-area-inset-bottom, 0px))' };
  if (!onStart) {
    return (
      <div data-toast-above="" style={barStyle}>
        <button type="button" onClick={onSave} disabled={disabled} aria-busy={saving || undefined} style={disabled ? btnPrimaryOff : btnPrimary}>{saving ? '保存中…' : label}</button>
      </div>
    );
  }
  return (
    <div data-toast-above="" style={{ ...barStyle, display: 'flex', flexWrap: 'wrap-reverse', gap: 'var(--space-3)' }}>
      <button
        type="button"
        onClick={() => { setPressed('save'); onSave(); }}
        disabled={off}
        aria-busy={(saving && pressed === 'save') || undefined}
        style={{ ...(off ? btnGhostOff : btnGhost), flex: '1 1 7em', width: 'auto' }}
      >
        {saving && pressed === 'save' ? '保存中…' : '保存'}
      </button>
      <button
        type="button"
        onClick={() => { setPressed('start'); onStart(); }}
        disabled={off}
        aria-busy={(saving && pressed === 'start') || undefined}
        style={{ ...(off ? btnPrimaryOff : btnPrimary), flex: '2 1 11em', width: 'auto' }}
      >
        {saving && pressed === 'start' ? '保存中…' : '保存して読み始める'}
      </button>
    </div>
  );
}

// Phase 3: 読書中（インプット）

export function ReadingPhase({ form, setForm, onSave, onSaveSummary, onMakeAction, allFolders }) {
  // 📖 読書進捗（ページ管理）は撤去（本田哲学=「作業量の可視化」は成果ではない／
  // 進捗を見て満足する病を生む）。totalPages は書誌メタとして裏で保持するのみで
  // UI には出さない。データ列は dormant（復活は容易・既存値は保持）。
  return (
    <div>
      {/* 2026-09-27: 編集画面は「本の情報・行動・タグ・フォルダ」だけ。メモ一覧・この本のまとめ・
          読書計画シートは本の詳細にあるので、ここに二重に置かない（SPEC §2）。
          並びは読了と同じ: 日付 → 行動 → タグ・フォルダ →（下に固定の）保存。 */}
      <Field label="読書開始日">
        <DateInput value={form.startDate || ""} onChange={(e) => setForm({ ...form, startDate: e.target.value })} style={dateInp(form.startDate)} aria-label="読書開始日" />
      </Field>

      <ActionsEditor form={form} setForm={setForm} title="この本から決めた行動" placeholder="例：明日の朝、学んだ手法を 1 つ試す" />

      <TitleAuthorFold form={form} setForm={setForm} />
      <FieldsAndFolders form={form} setForm={setForm} allFolders={allFolders} />
    </div>
  );
}

// Phase 4: 読了（投資回収）
// focusField: 'roiSummary' なら開いたときに「一番の収穫」の欄を画面の真ん中へ送ってカーソルを置く
//   （本の詳細の「一番の収穫を 1 行だけ残す」→「1 行を書く」から来たとき・欄が画面の下で見つからなかった・2026-11-23）。
export function DonePhase({ form, setForm, onSave, allFolders, focusField = null }) {
  const roiRef = useRef(null);
  useEffect(() => {
    if (focusField !== 'roiSummary') return undefined;
    const raf = requestAnimationFrame(() => {
      const el = roiRef.current;
      if (!el) return;
      let reduce = false;
      try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { /* noop */ }
      try { el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' }); } catch { /* ignore */ }
      try { el.focus({ preventScroll: true }); } catch { /* ignore */ }
    });
    return () => cancelAnimationFrame(raf);
  }, [focusField]);
  return (
    <div>
      <Field label="読了日">
        <DateInput value={form.doneDate || ""} onChange={(e) => setForm({ ...form, doneDate: e.target.value })} style={dateInp(form.doneDate)} aria-label="読了日" />
      </Field>

      <Field label="評価（読んでよかった度）">
        {/* 星の押せる範囲（44）の中央に星があるので、左へ寄せて星の左端を他の欄の左端（16）にそろえる。
            上下も押せる範囲の余りぶん詰め、見出し・次の欄との間を他の欄とそろえる。
            星は文字の大きさの設定に合わせて育つ（rem・本の詳細の★と同じ考え）。左の余りは「押せる幅 − 星」の半分（2026-11-23）。 */}
        <div style={{ margin: 'calc(-1 * var(--space-2)) 0 calc(-1 * var(--space-2)) min(0px, (calc(28rem / 17) - var(--tap-min)) / 2)' }}>
          <Stars r={form.rating} onChange={(r) => setForm({ ...form, rating: r })} size="calc(28rem / 17)" />
        </div>
      </Field>

      {/* 「この本の学びを分析」は 2026-09-27 に廃止（本詳細の「この本に相談する」と重なる）。
          以前に保存した分析は「以前の AI まとめ」に残り、編集できる。 */}
      {form.aiSummary?.trim() && (
        <Field label="以前の AI まとめ">
          <textarea value={form.aiSummary} onChange={(e) => setForm({ ...form, aiSummary: e.target.value })} rows={3} style={ta} maxLength={LIMITS.memoText} />
        </Field>
      )}

      <ActionsEditor form={form} setForm={setForm} title="この本から決めた行動" placeholder="例：営業会議で結論ファーストを実践" />

      <Field label="一番の収穫">
        <textarea
          ref={roiRef}
          value={form.roiSummary || ""}
          onChange={(e) => setForm({ ...form, roiSummary: e.target.value })}
          placeholder="1 行で（例：意思決定が速くなる思考法を獲得）"
          rows={2}
          style={ta}
          maxLength={LIMITS.memoText}
        />
      </Field>

      <TitleAuthorFold form={form} setForm={setForm} />
      <FieldsAndFolders form={form} setForm={setForm} allFolders={allFolders} />
    </div>
  );
}

// 🎯 行動の編集欄（読書中・読了で共通）。期限だけをここで決め、優先度・繰り返しは
// 「振り返り」→「行動」の編集に集約する（1 画面 1 アクション）。
function ActionsEditor({ form, setForm, title, placeholder }) {
  const actions = form.actions || [];
  const addAction = () => setForm({ ...form, actions: [...actions, { text: "", deadline: "", done: false }] });
  const updateAction = (i, key, val) => {
    const a = [...actions];
    a[i] = { ...a[i], [key]: val };
    setForm({ ...form, actions: a });
  };
  const removeAction = (i) => setForm({ ...form, actions: actions.filter((_, j) => j !== i) });
  return (
    <section style={{ marginBottom: 'var(--space-6)' }}>
      <SectionHeader icon={<IcTarget size={16} aria-hidden="true" />} title={title} />
      <div style={{ display: "flex", flexDirection: "column", gap: 'var(--space-3)' }}>
        {actions.map((a, i) => (
          // カードは DESIGN §5 のカード（--surface＋枠）。--fill だと暗い画面で中の入力欄がカードより暗くなる。
          <div key={i} style={{ background: "var(--surface)", border: "1px solid var(--separator)", borderRadius: "var(--radius)", padding: "var(--space-4)", display: 'flex', gap: 'var(--space-1)', alignItems: 'flex-start' }}>
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 'var(--space-2)' }}>
              {/* 長い行動も全文見えるように 2 行の入力欄（1 行の欄だと途中で切れて見えなかった）。 */}
              <textarea rows={2} value={a.text} onChange={(e) => updateAction(i, "text", e.target.value)} placeholder={i === 0 ? placeholder : `行動 ${i + 1}`} style={{ ...ta, minHeight: 48 }} maxLength={LIMITS.actionText} aria-label={`行動 ${i + 1}`} />
              <label style={{ ...groupTitle, display: 'flex', flexDirection: 'column', gap: 'var(--space-1)' }}>
                期限
                <DateInput value={a.deadline || ""} onChange={(e) => updateAction(i, "deadline", e.target.value)} style={{ ...dateInp(a.deadline), fontWeight: 400, letterSpacing: 'normal' }} aria-label={`行動 ${i + 1} の期限`} />
              </label>
            </div>
            <button type="button" onClick={() => removeAction(i)} aria-label={`行動 ${i + 1} を削除`} style={{ background: "none", border: "none", color: 'var(--error)', cursor: "pointer", minWidth: 44, minHeight: 48, padding: 0, marginRight: 'calc(-1 * var(--space-4))', display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              {/* 押せる範囲 44 のまま、負の余白で × をカードの右の余白に寄せる（2026-09-29・2026-10-01 に内側の余白を上下左右 16 にそろえて -16）。 */}
              <IcX size={18} aria-hidden="true" />
            </button>
          </div>
        ))}
        <button type="button" onClick={addAction} style={btnGhost}>＋ 行動を追加</button>
      </div>
    </section>
  );
}
