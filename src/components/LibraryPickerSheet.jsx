// 📚 よく使う図書館を選ぶシート（2026-12-01・lib/library.js）。
//   都道府県を選ぶ → その都道府県の公共の図書館（市区町村ごと・カーリルの一覧）から 3 つまで。
//   選んだ図書館は端末とアカウントに覚え、読みたいの本の詳細で「図書館で借りる」に使う。
import { useEffect, useMemo, useState } from 'react';
import { Check, X } from 'lucide-react';
import BottomSheet from './BottomSheet';
import ErrorMessage from './ErrorMessage';
import { SkeletonBlock } from './Skeleton';
import { withPhraseBreaks } from './TightBubble';
import { btnPrimary, btnPrimaryOff, btnGhost, input, groupTitle } from '../styles/ui';
import { fetchLibrarySystems, LIBRARIES_MAX, shortLibraryName } from '../lib/library';
import { CalilCredit } from './LibraryAvailability';

const PREFS = ['北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県',
  '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県', '三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県',
  '鳥取県', '島根県', '岡山県', '広島県', '山口県', '徳島県', '香川県', '愛媛県', '高知県', '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県'];

const label = { ...groupTitle, display: 'block', marginBottom: 'var(--space-2)' };
const row = (on) => ({
  display: 'flex', alignItems: 'center', gap: 'var(--space-3)', width: '100%', minHeight: 'var(--tap-min)',
  padding: 'var(--space-2) var(--space-3)', boxSizing: 'border-box', textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit',
  background: on ? 'var(--accent-soft)' : 'transparent', border: 'none', borderBottom: '1px solid var(--separator)', color: 'var(--text)',
});
const metaText = { fontSize: 'var(--text-meta)', color: 'var(--text-2)', margin: 0 };

export default function LibraryPickerSheet({ initial = [], onSave, onClose }) {
  const [picked, setPicked] = useState(initial);
  const [pref, setPref] = useState(initial[0]?.pref || '');
  const [systems, setSystems] = useState(null); // null＝読み込み中か未選択
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!pref) { setSystems(null); return undefined; }
    const ctrl = new AbortController();
    setSystems(null);
    setError('');
    fetchLibrarySystems(pref, { signal: ctrl.signal })
      .then((list) => setSystems(list))
      .catch((e) => { if (e?.name !== 'AbortError') setError('図書館の一覧を読み込めませんでした。'); });
    return () => ctrl.abort();
  }, [pref, retry]);

  const shown = useMemo(() => {
    const f = filter.normalize('NFKC').trim();
    return (systems || []).filter((s) => !f || s.name.includes(f) || s.city.includes(f));
  }, [systems, filter]);

  const isOn = (id) => picked.some((p) => p.systemid === id);
  const full = picked.length >= LIBRARIES_MAX;
  const toggle = (s) => {
    if (isOn(s.systemid)) setPicked((cur) => cur.filter((p) => p.systemid !== s.systemid));
    else if (!full) setPicked((cur) => [...cur, { systemid: s.systemid, name: s.name, pref }]);
  };
  const changed = JSON.stringify(picked.map((p) => p.systemid)) !== JSON.stringify(initial.map((p) => p.systemid));
  const save = async () => {
    if (saving) return;
    setSaving(true);
    try { await onSave?.(picked); } finally { setSaving(false); }
  };

  return (
    <BottomSheet
      title="よく使う図書館"
      onClose={onClose}
      dismissLabel="キャンセル"
      subheader={<p style={metaText}>{`3 つまで選べます（${picked.length}/${LIBRARIES_MAX}）`}</p>}
      footer={(
        // 選び直していないときは押せない灰色にせず、枠の「閉じる」（壊れて見えない・2026-12-01 ui-critic）
        !changed && !saving ? (
          <button type="button" onClick={onClose} style={btnGhost}>閉じる</button>
        ) : (
          <button type="button" onClick={save} disabled={saving} style={saving ? btnPrimaryOff : btnPrimary}>
            {picked.length ? 'この図書館で調べる' : '保存'}
          </button>
        )
      )}
    >
      {picked.length > 0 && (
        <div style={{ marginBottom: 'var(--space-6)' }}>
          <p style={label}>選んだ図書館</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            {picked.map((p) => (
              <button
                key={p.systemid} type="button" onClick={() => setPicked((cur) => cur.filter((x) => x.systemid !== p.systemid))}
                aria-label={`${shortLibraryName(p.name, p.pref)}を外す`}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--space-1)', minHeight: 'var(--tap-min)', padding: '0 var(--space-3)', borderRadius: 'var(--radius)', border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', fontSize: 'var(--text-sub)', fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}
              >
                {shortLibraryName(p.name, p.pref)}<X size="1em" aria-hidden="true" style={{ color: 'var(--text-3)' }} />
              </button>
            ))}
          </div>
        </div>
      )}

      <label htmlFor="lib-pref" style={label}>都道府県</label>
      <select id="lib-pref" value={pref} onChange={(e) => { setPref(e.target.value); setFilter(''); }} style={{ ...input, marginBottom: 'var(--space-4)' }}>
        <option value="">選んでください</option>
        {PREFS.map((p) => <option key={p} value={p}>{p}</option>)}
      </select>

      {pref && (
        <>
          <label htmlFor="lib-filter" style={label}>市区町村で絞る</label>
          <input
            id="lib-filter" type="search" value={filter} maxLength={20} placeholder="例：世田谷"
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur(); }}
            style={{ ...input, marginBottom: 'var(--space-3)' }}
          />
          {error ? (
            <ErrorMessage title={error} message="通信の状態を確かめて、もう一度お試しください。" actions={[{ label: 'もう一度', onClick: () => setRetry((n) => n + 1) }]} />
          ) : systems === null ? (
            <div aria-busy="true" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', padding: 'var(--space-2) 0' }}>
              {[0, 1, 2, 3].map((i) => <SkeletonBlock key={i} height={44} />)}
            </div>
          ) : shown.length ? (
            <div role="group" aria-label={`${pref}の図書館`} style={{ borderTop: '1px solid var(--separator)' }}>
              {shown.map((s) => {
                const on = isOn(s.systemid);
                const off = !on && full;
                return (
                  <button key={s.systemid} type="button" role="checkbox" aria-checked={on} aria-disabled={off || undefined} onClick={() => toggle(s)} style={{ ...row(on), ...(off ? { color: 'var(--text-3)', cursor: 'default' } : null) }}>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: 'block', fontSize: 'var(--text-body)', fontWeight: on ? 600 : 400, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{shortLibraryName(s.name, pref, { suffix: false })}</span>
                      <span style={metaText}>{`${s.libs} 館`}</span>
                    </span>
                    {on && <Check size="1.2em" aria-hidden="true" style={{ color: 'var(--accent)', flexShrink: 0 }} />}
                  </button>
                );
              })}
            </div>
          ) : (
            <p style={{ ...metaText, padding: 'var(--space-3) 0' }}>{withPhraseBreaks(filter ? `「${filter}」に合う図書館がありません。` : 'この都道府県の図書館が見つかりませんでした。')}</p>
          )}
        </>
      )}

      <CalilCredit style={{ marginTop: 'var(--space-4)' }} />
    </BottomSheet>
  );
}
