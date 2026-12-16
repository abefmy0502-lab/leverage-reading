// 無料プランとプランの違い（有料プランの画面の比べる表・2026-12-01 に Paywall.jsx から分けた）。
//   決まった文だけで、データを待たない＝部品を読む間の形（lazyParts.jsx の PaywallFallback）でも本物をそのまま描く（高さが跳ねない・ui-critic）。
import { withPhraseBreaks } from './TightBubble';
import { groupTitle, card } from '../styles/ui';
import { FREE_TOKENS, FREE_FIRST_MONTH_TOKENS, PAID_TOKENS, CONSULT_ANSWERS_NOTE, FREE_OCR_PER_MONTH, answerCountLabel, groupDigits } from '../lib/tokenAmounts';
import { TOKEN_COSTS } from '../lib/tokens';
import { trialFirstPhrase } from '../lib/trialNudge';
import { noBreak } from '../lib/foundingOffer';

const chunk = { display: 'inline-block', maxWidth: '100%' };
const metaText = { fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.6, margin: 0 };

// 無料プランとプランの違い（2 行・DESIGN §0-6: 説明の文は置かない）。量（トークン）を強く、中身は補足で。
// 「無料」だけの見出しにしない（7 日間無料と取り違えないよう「無料プラン（ずっと無料）」・GLOSSARY）。
const PLAN_COMPARE = [
  // 量の横に「AI の答えなら何回か」を添える（トークンの数だけでは、どれだけ使えるか分からないため・2026-09-29）。
  // 単位は「AI の答え」（1 回 約 10 トークン・2026-10-09）。相談 1 つが何回の答えかは、下の目安の行で 1 回だけ言う。
  // 無料プランは、はじめの月（アカウントを作った月）だけ 60 トークン＝AI の答え 約 6 回。
  // 写真から書き起こしは無料プランでも毎月 10 回（トークンとは別・2026-10-02）。
  // 無料プランの AI は 相談・この本で学べること・写真から書き起こし（2026-10-11 リリース前点検で並べた）。
  // 払うのは「AI の答えの回数」（会話で行動まで届く量）なので回数を主に、トークンは脇（2026-10-21 ui-critic・GLOSSARY「量の目安は AI の答え 約 N 回」）。
  // 機能名は語の途中で折り返さない（「写真から書き起こし」が割れないよう、名前ごとに nowrap で並べる）。
  // 量の数え方は「AI の答え 約 N 回」だけ（GLOSSARY・2026-10-21 に「相談 約 30 件」を足したが、数え方が 2 つになるのでやめた）。
  { name: 'プラン', amount: `AI の答え ${answerCountLabel(PAID_TOKENS)}`, scope: `毎月 ${groupDigits(PAID_TOKENS)} トークン`, lead: '無料プランの AI に加えて：', items: ['読書計画シート', 'メモの凝縮・まとめ', '写真から書き起こし（毎月 10 回を超えても）'] },
  // 払う人が見たい「プランの量」を先に（無料プランの量が先に見えて、プランの量が下の欄で切れていた・2026-11-28 ui-critic）。
  { name: '無料プラン（ずっと無料）', amount: `AI の答え ${answerCountLabel(FREE_TOKENS)}`, amountNote: `（はじめの 2 か月は${noBreak(answerCountLabel(FREE_FIRST_MONTH_TOKENS))}）`, lead: 'AI：', items: ['相談', 'AI 選書', 'この本で学べること', `写真から書き起こし（毎月 ${FREE_OCR_PER_MONTH} 回）`], more: ['メモ', '記録', '振り返り', '写真で共有'] },
];
// トークンの目安（1 行）。
// 相談 1 つが何回の答えかの補足（CONSULT_ANSWERS_NOTE）は、この目安の行で 1 回だけ（2026-10-09）。
export const TOKEN_EXAMPLE = `AI\u00a0の答え 1\u00a0回 約\u00a0${TOKEN_COSTS.consult}\u00a0トークン・AI\u00a0選書 約\u00a0${TOKEN_COSTS.advisor}\u00a0トークン`;
// 無料の写真から書き起こしを使い切って開いたとき（free_ocr_used）は、プランで書き起こすといくつ使うかを先に（上限なしとは言わない）。
export const TOKEN_EXAMPLE_OCR = `写真から書き起こし 1\u00a0回 約\u00a0${TOKEN_COSTS.photoToText}\u00a0トークン・AI\u00a0の答え 1\u00a0回 約\u00a0${TOKEN_COSTS.consult}\u00a0トークン`;

// onlyPlan: 無料のトークンを使い切ったあと（本人の本の表紙を出すとき）はプランの行だけ（主ボタンを近くに）。
// trial: この人が使える無料期間（「7 日間無料」）。あればプランの行の名前に「（最初の 7 日間は無料）」。
//   選んだプランに無料期間があるときは下に固定の欄（「最初の 7 日間は無料」＋主ボタン）が言うので渡さない（繰り返さない）。
//   月額だけに無料期間があるときも渡さない（プランの行で月額にだけ出す・年額に無料期間があるように読ませない）。
// guest: 登録せずに始めた人（はじめの 2 か月の多い量は、アカウントを作ってから・2026-11-19）。
export default function PlanCompare({ onlyPlan = false, trial = '', example = TOKEN_EXAMPLE, guest = false }) {
  const rows = onlyPlan ? PLAN_COMPARE.filter((r) => r.name === 'プラン') : PLAN_COMPARE;
  return (
    <section aria-label={onlyPlan ? 'プランでできること' : '無料プランとプランの違い'} style={{ ...card, padding: 0, marginTop: 'var(--space-6)' }}>
      {rows.map((row, i) => (
        <div key={row.name} style={{ padding: 'var(--space-3) var(--space-4)', borderTop: i === 0 ? 'none' : '1px solid var(--separator)' }}>
          {/* 名前とかっこの中は別の塊（大きな文字で「無料プラン（ずっと／無料）」とかっこの中で割れない・2026-10-03 ui-critic） */}
          <p style={{ ...groupTitle, margin: 0 }}>
            <span style={chunk}>{row.name.split('（')[0]}</span>
            {row.name.includes('（') && <span style={chunk}>（{row.name.split('（')[1]}</span>}
            {row.name === 'プラン' && trial && <span style={chunk}>（{trialFirstPhrase(trial)}）</span>}
          </p>
          <p style={{ margin: 'var(--space-1) 0 0', fontSize: 'var(--text-body)', fontWeight: 600, color: 'var(--text)', lineHeight: 1.5 }}>
            <span style={{ whiteSpace: 'nowrap' }}>{row.amount}</span>
            {/* はじめの 2 か月の量（130 トークン）と食い違わないよう、かっこで添える（細く・別の塊で折り返す・2026-11-18 ui-critic） */}
            {row.amountNote && <span style={{ ...chunk, fontSize: 'var(--text-sub)', fontWeight: 400, color: 'var(--text-2)' }}>{guest ? withPhraseBreaks(`（アカウントを作ると、始めた月と翌月は${noBreak(answerCountLabel(FREE_FIRST_MONTH_TOKENS))}）`) : row.amountNote}</span>}
          </p>
          {/* 量の目安は、かっこで続けず次の行に（かっこが重なって読みにくかった・2026-10-16 ui-critic）。 */}
          {row.scope && <p style={{ margin: 0, fontSize: 'var(--text-sub)', color: 'var(--text-2)', lineHeight: 1.5, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks(row.scope)}</p>}
          <p style={{ ...metaText, marginTop: 'var(--space-1)' }}>
            {row.lead && <span style={{ whiteSpace: 'nowrap' }}>{row.lead}</span>}
            {row.items
              // かっこの添え書き（「（毎月 10 回）」）は名前と別の塊に（文字が大きいときは かっこの前で折り返す・2026-11-23）。
              ? row.items.map((f, j) => {
                const k = f.indexOf('（');
                const tail = j < row.items.length - 1 ? '・' : '';
                return k > 0
                  ? <span key={f}><span style={{ whiteSpace: 'nowrap' }}>{f.slice(0, k)}</span><wbr /><span style={{ whiteSpace: 'nowrap' }}>{f.slice(k)}{tail}</span></span>
                  : <span key={f} style={{ whiteSpace: 'nowrap' }}>{f}{tail}</span>;
              })
              : row.text}
          </p>
          {/* AI ではない機能は別の行に（「AI：…・メモ・記録」と並べると全部 AI に読めた・2026-10-12 ui-critic） */}
          {row.more && (
            <p style={{ ...metaText, marginTop: 0 }}>
              {row.more.map((f, j) => <span key={f}>{j > 0 && '・'}<span style={{ whiteSpace: 'nowrap' }}>{f}</span></span>)}
            </p>
          )}
        </div>
      ))}
      <p style={{ ...metaText, padding: 'var(--space-2) var(--space-4) var(--space-3)', borderTop: '1px solid var(--separator)' }}>
        {/* 文節の切れ目でだけ折り返す（以前の nowrap のまとまりは、文字を大きくした端末で右へはみ出していた・2026-10-10）。 */}
        <span style={{ wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{withPhraseBreaks(example)}</span>
        {/* 相談 1 つが何回の答えか（この画面ではここで 1 回だけ・2026-10-09）。 */}
        <span style={{ display: 'block', wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
          {withPhraseBreaks(`${CONSULT_ANSWERS_NOTE.replace(/。$/, '')}。`)}
        </span>
      </p>
    </section>
  );
}

