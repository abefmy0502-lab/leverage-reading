// 📖 読んだところの進み具合の細い棒（2026-11-30 オーナー「読書の進み具合のバーはつけるようにしたい」）。
//   色はトークンだけ（溝 --separator・塗り --text-2＝付随情報の強さ。栗色にすると主ボタンより目立つ・2026-11-30 ui-critic）・高さ 4・端は丸（円は角丸の例外）。
//   長さは決めておき（maxWidth）、狭いときだけ縮める＝行どうしで比べられる。0％ は溝だけ（数と棒をずらさない）。
//   数は横の文字が言うので、棒は飾りとして読み上げない。進み具合が分からない本（総ページの無いページの記録）は何も出さない。
import { progressRatio } from '../lib/readingProgress';

export default function ReadingProgressBar({ progress, maxWidth = 240, style }) {
  const r = progressRatio(progress);
  if (r == null) return null;
  const pct = r > 0 ? Math.max(2, Math.round(r * 100)) : 0;
  return (
    <span
      aria-hidden="true"
      data-progress-bar=""
      style={{ display: 'block', width: maxWidth, maxWidth: '100%', height: 4, borderRadius: 999, background: 'var(--separator)', overflow: 'hidden', ...style }}
    >
      <span style={{ display: 'block', height: '100%', width: `${pct}%`, borderRadius: 999, background: 'var(--text-2)', transition: 'width var(--duration-base) var(--ease-out)' }} />
    </span>
  );
}
