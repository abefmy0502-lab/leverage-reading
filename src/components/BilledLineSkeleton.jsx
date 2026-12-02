// 下に固定の欄の請求額の行を読み込む間の骨組み（有料プランの画面の価格の読み込み中と、部品を読む間＝lazyParts.jsx の PaywallFallback で共有）。
//   本物（Paywall.jsx の billedLineParts の行）と同じ字・同じ塊・同じ大きさを透明にして、行ごとに .skeleton の地を敷く
//   ＝文字を最大にして 2〜3 行に折り返しても、読み終えて欄の高さが変わらない（2026-12-02 ui-critic）。
import { Fragment } from 'react';
import { billedLineParts, gluedBilledParts } from '../lib/planOffers';

const chunk = { display: 'inline-block', maxWidth: '100%', wordBreak: 'keep-all', overflowWrap: 'anywhere' };
const bar = { color: 'transparent', boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' };

export default function BilledLineSkeleton({ shape, fontSize = 'var(--text-body)', margin = '0 0 var(--space-3)' }) {
  return (
    <p aria-hidden="true" style={{ fontSize: 'var(--text-sub)', lineHeight: 1.5, margin }}>
      <span style={{ display: 'block', fontSize, fontWeight: 600 }}>
        {gluedBilledParts(billedLineParts(shape)).map((part) => (
          <Fragment key={part}>
            <span style={chunk}><span className="skeleton" style={bar}>{part.trimEnd()}</span></span>
            {part !== part.trimEnd() ? ' ' : null}
          </Fragment>
        ))}
      </span>
    </p>
  );
}
