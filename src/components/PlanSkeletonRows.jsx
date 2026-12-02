// プランの選択肢の骨組みの中身（有料プランの画面の価格の読み込み中と、部品を読む間＝lazyParts.jsx の PaywallFallback で共有・2026-12-01 ui-critic）。
//   行の箱（名前 15×1.3 → 4 → 金額 17×1.5 → 補足 13×1.5 × notes 行）の中に、文字の大きさの棒。
import { SkeletonBlock } from './Skeleton';

const row = { display: 'flex', alignItems: 'center' };
const NOTE_WIDTHS = ['50%', '60%', '45%'];

export default function PlanSkeletonRows({ notes = 0 }) {
  return (
    <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      <span style={{ ...row, height: 'calc(var(--text-sub) * 1.3)' }}><SkeletonBlock width="40%" height="var(--text-sub)" /></span>
      <span style={{ ...row, height: 'calc(var(--text-body) * 1.5)', marginTop: 'var(--space-1)' }}><SkeletonBlock width="60%" height="var(--text-body)" /></span>
      {Array.from({ length: notes }, (_, i) => (
        <span key={i} style={{ ...row, height: 'calc(var(--text-meta) * 1.5)' }}><SkeletonBlock width={NOTE_WIDTHS[i % NOTE_WIDTHS.length]} height="var(--text-meta)" /></span>
      ))}
    </span>
  );
}
