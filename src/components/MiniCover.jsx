// 📕 小さな表紙（2026-11-21・フォローの本棚・本・プロフィールの好きな本で同じ形）。
//   表紙が無いときはアプリの代用表紙と同じ色（書名から決まる・lib/coverPalette.js）に白い書名を文節で折り返して置く。
import { paletteFor } from '../lib/coverPalette';
import { withPhraseBreaks, longestPhraseLength } from './TightBubble';

// height を渡すと縦横比 2/3 の代わりにその高さ（推薦カードの 52×74 など）。small は細い表紙（48 以上）にも 12 の字で書名を載せる（2026-12-02 ui-critic）。
export default function MiniCover({ title = '', cover = '', width = 72, height, showTitle = true, small = false }) {
  const box = {
    width, ...(height ? { height } : { aspectRatio: '2 / 3' }), borderRadius: 'var(--radius-cover)', objectFit: 'cover', flexShrink: 0, display: 'block',
    border: '1px solid var(--separator)',
  };
  if (cover) return <img src={cover} alt="" style={box} loading="lazy" decoding="async" />;
  const [a, b] = paletteFor(title);
  // 1 文節が表紙の幅（左右 8 の空きを引く・13 の字）に入らないときは、文節で守らずに折り返す。
  //   keep-all のまま overflow-wrap で割ると小さい「ャ」が行頭に来るので、ふつうの折り返し＋strict にする。
  const tooLong = typeof width === 'number' && longestPhraseLength(title, { scriptBreaks: true }) * (small ? 12 : 13) > width - (small ? 8 : 16);
  return (
    <span
      aria-hidden="true"
      style={{
        ...box, display: 'flex', alignItems: small ? 'flex-start' : 'flex-end', padding: small ? 'var(--space-1)' : 'var(--space-2)', borderColor: 'transparent',
        background: `linear-gradient(160deg, ${a}, ${b})`, color: 'var(--on-cover)', fontSize: small ? 'min(var(--text-caption), var(--text-cover-max))' : 'var(--text-meta)', fontWeight: 600,
        // 文節で折り返し、それでも入らない長い 1 語だけ最後の手段で割る（横に切らない）。
        lineHeight: 1.4, overflow: 'hidden', wordBreak: tooLong ? 'normal' : 'keep-all', overflowWrap: 'anywhere', lineBreak: 'strict',
      }}
    >
      {/* 細い表紙（56 より細い）には書名を載せない（読めない大きさになる）。 */}
      {/* 細い表紙（small）で 1 語が表紙の幅に入らない書名は載せない（「プロ／フェッ／ショナ…」と語の途中で割れる・書名はカードの右に全部出ている・2026-12-02 ui-critic） */}
      {showTitle && !(small && tooLong) && (typeof width !== 'number' || width >= (small ? 48 : 56)) ? (() => {
        const text = tooLong ? title : withPhraseBreaks(title, { scriptBreaks: true });
        // 細い表紙は上にそろえて 3 行まで・頭から見せて末尾を …（下にそろえると、文字が大きいとき頭が切れて末尾だけ残る・2026-12-02 ui-critic）
        return small ? <span style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{text}</span> : text;
      })() : null}
    </span>
  );
}
