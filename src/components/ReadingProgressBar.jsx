// 📖 読んだところの進み具合の細い棒（2026-11-30 オーナー「読書の進み具合のバーはつけるようにしたい」）。
//   色はトークンだけ（溝 --fill・塗り --accent）・高さ 4・端は丸（円は角丸の例外）。数は横の文字が言うので、棒は飾りとして読み上げない。
//   進み具合が分からない本（総ページの無いページの記録）は何も出さない。
import { progressRatio } from '../lib/readingProgress';

export default function ReadingProgressBar({ progress, maxWidth = 240, style }) {
  const r = progressRatio(progress);
  if (r == null) return null;
  return (
    <span
      aria-hidden="true"
      data-progress-bar=""
      style={{ display: 'block', width: '100%', maxWidth, height: 4, borderRadius: 999, background: 'var(--fill)', overflow: 'hidden', ...style }}
    >
      <span style={{ display: 'block', height: '100%', width: `${Math.max(2, Math.round(r * 100))}%`, borderRadius: 999, background: 'var(--accent)', transition: 'width var(--duration-base) var(--ease-out)' }} />
    </span>
  );
}
