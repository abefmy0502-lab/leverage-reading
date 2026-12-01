// 一部だけ失敗の 1 行（DESIGN §5・2026-12-01 ui-critic で 3 か所の形を 1 つに）。
//   主役の中身は出したまま、読めなかった所だけを 13/--text-2 の文で言い、右に文字の「もう一度」。
//   文（13）と「もう一度」（15）は字の下端（ベースライン）でそろえる。行の高さは押せる高さ 44。読み上げは role="status"。
//   文の終わりに「。」は付けない（1 行の見出しのような短い文）。
import { btnLink } from '../styles/ui';

export default function PartialError({ text, onRetry, style }) {
  return (
    <p role="status" style={{ margin: 0, minHeight: 'var(--tap-min)', display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 'var(--space-2)', fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, ...style }}>
      <span style={{ wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{text}</span>
      {onRetry && <button type="button" onClick={onRetry} style={{ ...btnLink, minHeight: 'var(--tap-min)' }}>もう一度</button>}
    </p>
  );
}
