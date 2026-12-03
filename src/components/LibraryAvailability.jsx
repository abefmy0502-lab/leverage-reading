// 📚 図書館で借りる（読みたいの本の詳細・2026-12-01・lib/library.js）。
//   選んだ図書館（3 つまで）にこの本があるか・借りられるかを 1 行ずつ。図書館のページ（予約）へのリンクつき。
//   まだ図書館を選んでいなければ「図書館にあるか調べる」の 1 つだけ。サーバーにカーリルの鍵が無い・ISBN の無い本は出さない。
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Library } from 'lucide-react';
import { SkeletonBlock } from './Skeleton';
import LibraryPickerSheet from './LibraryPickerSheet';
import { btnGhost, btnLink, btnLinkQuiet, groupTitle } from '../styles/ui';
import {
  libraryConfigured, readLibraries, saveLibraries, checkLibraries, summarizeSystem, shortLibraryName,
  LIBRARIES_CHANGED_EVENT, CALIL_URL, TIMEOUT_LABEL,
} from '../lib/library';
import { track } from '../lib/analytics';

const cleanIsbn = (raw) => {
  const d = String(raw || '').replace(/[-\s]/g, '').toUpperCase();
  return /^(97[89]\d{10}|\d{9}[\dX])$/.test(d) ? d : '';
};
// 調べた答えは開いている間 10 分覚える（本の詳細を行き来するたびにカーリルへ聞き直さない）
const memo = new Map();
const MEMO_MS = 10 * 60 * 1000;

const TONE_COLOR = { ok: 'var(--success)', inside: 'var(--text)', wait: 'var(--text)', closed: 'var(--text-2)', none: 'var(--text-2)', error: 'var(--text-2)', running: 'var(--text-2)' };
const metaText = { fontSize: 'var(--text-meta)', color: 'var(--text-2)', margin: 0 };
// データの出どころ（カーリル）の表示。押せる高さ 44・本文の色（出どころは操作ではないので栗色にしない）。シートと共通。
export function CalilCredit({ style }) {
  return (
    <a href={CALIL_URL} target="_blank" rel="noopener noreferrer" aria-label="図書館の情報：カーリル（外部リンク）"
      style={{ ...metaText, display: 'inline-flex', alignItems: 'center', minHeight: 'var(--tap-min)', textDecoration: 'none', ...style }}>
      図書館の情報：<span style={{ textDecoration: 'underline' }}>カーリル</span>
    </a>
  );
}

export default function LibraryAvailability({ book, user, style }) {
  const isbn = cleanIsbn(book?.isbn);
  const [configured, setConfigured] = useState(null);
  const [libs, setLibs] = useState(() => readLibraries(user));
  const [results, setResults] = useState(null); // systems の答え（頼んだ順）
  const [failed, setFailed] = useState(false);
  const [finished, setFinished] = useState(false); // 聞き直しを終えた（調べ終わらなかった図書館は「調べきれませんでした」）
  const [picking, setPicking] = useState(false);
  const [retry, setRetry] = useState(0);
  const uid = user?.id;
  const userRef = useRef(user);
  userRef.current = user;

  useEffect(() => { let alive = true; libraryConfigured().then((ok) => { if (alive) setConfigured(ok); }); return () => { alive = false; }; }, []);
  useEffect(() => {
    setLibs(readLibraries(userRef.current));
    const on = () => setLibs(readLibraries(userRef.current));
    window.addEventListener(LIBRARIES_CHANGED_EVENT, on);
    return () => window.removeEventListener(LIBRARIES_CHANGED_EVENT, on);
  }, [uid]);

  const ids = libs.map((l) => l.systemid).join(',');
  useEffect(() => {
    if (!configured || !isbn || !ids) { setResults(null); return undefined; }
    const key = `${isbn}|${ids}`;
    const hit = memo.get(key);
    if (hit && Date.now() - hit.at < MEMO_MS && retry === 0) { setResults(hit.systems); setFailed(false); setFinished(true); return undefined; }
    const ctrl = new AbortController();
    setResults(null);
    setFailed(false);
    setFinished(false);
    checkLibraries({ isbn, systems: libs }, { signal: ctrl.signal, onUpdate: (s) => setResults(s) })
      .then((s) => { memo.set(key, { at: Date.now(), systems: s }); setResults(s); setFinished(true); })
      .catch((e) => { if (e?.name !== 'AbortError') setFailed(true); });
    return () => ctrl.abort();
    // libs は ids が変わったときだけ（同じ図書館の並びで聞き直さない）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, isbn, ids, retry]);

  if (!configured || !isbn) return null;

  const onSave = async (list) => {
    await saveLibraries(userRef.current, list);
    track('library_pick', { count: list.length });
    setPicking(false);
  };
  // シートは画面のいちばん外に出す（本の詳細の中に置くと、詳細の動きの重なりに閉じ込められて下のタブの下に入り、
  // 「この図書館で調べる」が隠れて押せなかった・2026-12-03 オーナー「選択した後どうすればいい？」）
  const sheet = picking && createPortal(<LibraryPickerSheet initial={libs} onSave={onSave} onClose={() => setPicking(false)} />, document.body);

  if (!libs.length) {
    return (
      <div style={style}>
        <button type="button" onClick={() => { track('library_open', { from: 'empty' }); setPicking(true); }} style={{ ...btnGhost, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 'var(--space-2)' }}>
          <Library size="1.1em" aria-hidden="true" style={{ color: 'var(--text-2)' }} />
          図書館にあるか調べる
        </button>
        {sheet}
      </div>
    );
  }

  const needRetry = failed || (finished && !!results?.some((x) => x.status !== 'ok'));
  const allNone = finished && !failed && !!results?.length && results.every((x) => x.status === 'ok' && summarizeSystem(x).tone === 'none');
  return (
    <section aria-label="図書館で借りる" style={style}>
      <h3 style={{ ...groupTitle, marginBottom: 'var(--space-2)' }}>図書館で借りる</h3>
      <div style={{ borderTop: '1px solid var(--separator)' }}>
        {libs.map((l, i) => {
          const r = results?.find((x) => x.systemid === l.systemid);
          let sum = failed ? summarizeSystem({ status: 'error' }) : r ? summarizeSystem(r) : null;
          // 決まった回数まで聞き直しても調べ終わらなかった図書館
          if (finished && (!sum || sum.tone === 'running')) sum = { tone: 'error', label: TIMEOUT_LABEL, libs: [] };
          const label = sum?.label;
          // サーバーでも絞っているが、端末でも https/http だけ（javascript: などを href に入れない）
          const safeUrl = /^https?:\/\//i.test(String(r?.reserveUrl || '')) ? r.reserveUrl : '';
          const link = safeUrl && ['ok', 'wait', 'inside'].includes(sum?.tone) ? safeUrl : '';
          return (
            <div key={l.systemid} style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-3)', minHeight: 'var(--tap-min)', padding: 'var(--space-2) 0', borderBottom: '1px solid var(--separator)' }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ fontSize: 'var(--text-sub)', color: 'var(--text-2)', margin: 0, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{shortLibraryName(l.name, l.pref)}</p>
                {sum && sum.tone !== 'running' ? (
                  <p style={{ fontSize: 'var(--text-body)', fontWeight: sum.tone === 'ok' ? 600 : 400, color: TONE_COLOR[sum.tone], margin: 0, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
                    {label}
                  </p>
                ) : (
                  <SkeletonBlock width={`${8 + (i % 2) * 3}em`} height="1.2em" style={{ marginTop: 'var(--space-1)' }} />
                )}
                {sum?.libs?.length > 0 && <p style={{ ...metaText, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{sum.libs.join('・')}</p>}
              </div>
              {link && (
                <a href={link} target="_blank" rel="noopener noreferrer" onClick={() => track('library_reserve', {})}
                  aria-label={`${shortLibraryName(l.name, l.pref)}のページで予約する（外部リンク）`}
                  style={{ ...btnLink, display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', textDecoration: 'none', whiteSpace: 'nowrap', flexShrink: 0, marginRight: 'calc(-1 * var(--space-1))' }}>
                  予約<ExternalLink size="1em" aria-hidden="true" />
                </a>
              )}
            </div>
          );
        })}
      </div>
      {/* 下の行: つながらない・調べきれなかったときは「もう一度」が次の一歩（栗色・先頭）。どの図書館にも無いときは「図書館を変える」が次の一歩。 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 'var(--space-2)', minHeight: 'var(--tap-min)' }}>
        <div style={{ display: 'flex', gap: 'var(--space-3)', marginLeft: 'calc(-1 * var(--space-1))' }}>
          {needRetry && <button type="button" onClick={() => setRetry((n) => n + 1)} style={btnLink}>もう一度</button>}
          <button type="button" onClick={() => { track('library_open', { from: 'change' }); setPicking(true); }} style={!needRetry && allNone ? btnLink : btnLinkQuiet}>図書館を変える</button>
        </div>
        <CalilCredit />
      </div>
      {sheet}
    </section>
  );
}
