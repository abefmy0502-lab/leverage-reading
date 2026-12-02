// 💳 Paywall — 有料プランの画面（フリーミアム・2026-09-27〜）。
//
// 契約が無くてもアプリは使える（無料プラン: メモ・記録・シェア・相談 毎月 30 トークン・はじめの月は 60）。この画面は
// アプリの上に重ねて開く（App の PaywallGate・いつでも × / 「あとで」で閉じられる）:
//   reason 'free_used' … 無料のトークンを使い切った（本人の本の表紙を並べる）
//   reason 'feature'   … プランで使える AI 機能を押した（feature＝機能の名前）
//   reason 'free_ocr_used' … 今月の無料の写真から書き起こし（毎月 10 回）を使い切った（2026-10-02・② プランの機能を押した扱い）
//   reason 'grown'     … 自分のメモが 10 件たまった（相談の「相談相手が育ってきました」・本人の本の表紙を並べる）
//   reason 'first_answer' … はじめての相談の答えのあとの 1 行「この相談相手と、7 日間無料でもっと話す」（2026-10-08・実験・
//                       lib/firstAnswerTrial.js。本人の本の表紙を並べる。7 日間無料が月額だけのときは月額を選んで開く）
//   reason null        … 設定の「プランを見る」
// 7 日間無料（プランの無料期間）をすすめるのは、この 4 つ（① free_used ／ ② feature・free_ocr_used ／ ③ grown ／ ④ first_answer）と設定からだけ
// （lib/trialNudge.js）。「無料プラン（ずっと無料）」と「7 日間無料」を取り違えない書き方にする。
// 無料とプランの違いは 2 行の比較（トークンの量と、プランで増える機能）だけで見せる。
//
// 設計方針（DESIGN.md / brand-messaging.md 準拠）:
//   - 静か・誠実・控えめ（Apple メモ級）。煽らない・断定しない。絵文字は使わない（lucide の線アイコン）。
//   - 見出しは LP と同じポジショニング「読んだ本が、あなたの相談相手になる」（2026-10-02）。
//   - 塗りの主ボタンは 1 つ（選んだプランで始める）。プランは選択式（年額が既定）。
//   - 価格の実数はストア（iap.js の getStoreLabels）/ env ラベル（billing.js の PLAN_LABELS）が真実。
//   - 解約自由・データ保持の安心コピーは規約文の中に 1 回だけ。
//
// App Store 審査ガイドライン 3.1.2（自動更新サブスク）の必須開示（ネイティブ版）:
//   プラン名・期間・価格（プランの行）/ 自動更新の条件（ボタン直下の文）/
//   購入を復元 / 利用規約・プライバシーポリシーへのリンク（文の下の 1 行）。
//
// 🌱 創業メンバー価格（2026-10-02・公開から 30 日間）: ストアが年額の初回特典に「先払い・1 年・¥9,800」を返すと、
//   年額の行は「1 年目 ¥9,800」＋「2 年目から ¥12,800」になり、年額には 7 日間無料を出さない（App Store の初回特典は
//   1 つの商品に 1 つ）。月額は 7 日間無料のまま。金額の真実はストア（lib/planOffers.js）。「創業メンバー価格」という
//   呼び名は、ストアに初回価格があり、かつ期間中（VITE_FOUNDING_OFFER・lib/foundingOffer.js）のときだけ。
//   特典（開発者への直接の窓口・機能への投票）の 1 行は期間中ならいつも（月額・年額・7 日間無料で始めた人も創業メンバー）。
//   env が on でもストアに初回価格が無ければ（対象外の人・未設定）初回価格の無い価格だけ。逆にストアにあって env が off なら、
//   値段は出して呼び名と特典は出さない。
//
// 🧪 表示プレビュー（開発専用）: お試しモードの ?demo=paywall&native=1 でネイティブ版の
//   見た目をブラウザで撮れる（showNative）。demoScenario は本番では常に null。
//   &founding=on（ストアの初回価格＋期間中）/ store（ストアの初回価格だけ）/ env（期間中だけ）で創業メンバー価格を確かめる。
//   プレビュー中は実際の購入・復元（RevenueCat）を一切呼ばない（isNative のときだけ呼ぶ）。

import { recentConsultAsk } from '../lib/lastConsultAsk';
import { Fragment, useEffect, useRef, useState, lazy, Suspense } from 'react';
import { Check, X } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { isGuestUser } from '../lib/guestAuth';
import { useToast } from './Toast';
import { withPhraseBreaks } from './TightBubble';
import { PLAN_LABELS } from '../lib/billing';
import {
  isNative,
  APP_PLAN_LABELS,
  getStoreLabels,
  purchasePlan,
  restorePurchases,
} from '../lib/iap';
import { toMessage } from '../lib/errors';
import { storeLinkFor, isAppStoreLive } from '../lib/appStore';
import { exportMemosAsMarkdown } from '../lib/exportData';
import { track, EVENTS, memoCountBucket } from '../lib/analytics';
import { lastHomeMemoCount } from '../lib/firstDay';
import { demoScenario, isDemo, supabase, isSupabaseConfigured } from '../lib/supabase';
import { MiniCover } from './BookCards';
import { btnPrimary, btnPrimaryOff, btnLink, groupTitle, card } from '../styles/ui';
import ErrorMessage from './ErrorMessage';
import { SkeletonBlock } from './Skeleton';
import { TERMS_URL, PRIVACY_URL, SCT_URL } from '../lib/legalLinks';
import { FREE_TOKENS, FREE_FIRST_MONTH_TOKENS, PAID_TOKENS, TRIAL_TOKENS, TOKEN_COSTS, CONSULT_ANSWERS_NOTE, answerCountLabel, monthDayLabelJa } from '../lib/tokens';
import { FREE_OCR_PER_MONTH } from '../lib/tokenAmounts';
import { nextResetLabelJa } from '../lib/freeTrial';
import { normalizeTrialLabel, trialFirstPhrase } from '../lib/trialNudge';
import { introOfferOf, introPriceLabel, billedLineParts, planCtaLabel, trialPlanOf, renewalSentence, webRenewalSentence, withTax } from '../lib/planOffers';
import { readFoundingOffer, devFoundingParam, noBreak, FOUNDING_NAME, FOUNDING_PRICE_YEN, FOUNDING_PRICE_TEXT } from '../lib/foundingOffer';
import Phrases from '../pages/LpPhrases';

// 未契約でもアカウントを削除できるように（App Store 審査 5.1.1(v)）。設定の削除欄をそのまま使う。
const AccountSettings = lazy(() => import('./AccountSettings'));

// 価格のラベル（billing.js / iap.js・VITE_PRICE_*_LABEL・ストアの値）を 2 行に分ける。
//   「年額 ¥12,800（税込・月あたり約¥1,066）」→ 1 行目「年額 ¥12,800（税込）」／2 行目「月あたり 約 ¥1,066」
//   「年額 ¥12,800（月あたり ¥1,066）」（ストア）→ 1 行目「年額 ¥12,800」／2 行目「月あたり ¥1,066」
// 括弧書きを途中で折り返すと書体によって行頭がずれるため、月あたりの額は別の行（--text-meta）にする。
// 分けられない形（括弧が無い・月あたりが無い）は、そのまま 1 行で出す。
function splitPriceLabel(text) {
  const s = String(text || '').trim();
  const m = s.match(/^(.*?)[（(]([^）)]*)[）)]\s*$/);
  if (!m) return { main: s, perMonth: '' };
  const parts = m[2].split(/[・、]/).map((x) => x.trim()).filter(Boolean);
  const perIdx = parts.findIndex((x) => x.startsWith('月あたり'));
  if (perIdx < 0) return { main: s, perMonth: '' };
  const rest = parts.filter((_, i) => i !== perIdx);
  const perMonth = parts[perIdx]
    .replace(/^月あたり\s*/, '月あたり ')
    .replace(/約\s*(?=[¥￥\d])/, '約 ');
  const head = m[1].trim();
  return { main: rest.length ? `${head}（${rest.join('・')}）` : head, perMonth };
}

function PriceText({ text }) {
  const { main, perMonth } = splitPriceLabel(text);
  return (
    <>
      {/* 円の金額には「（税込）」（ストアの値には付いていないので、月額・年額・1 年目の行をそろえる・2026-10-02） */}
      <span style={{ display: 'block' }}>{priceText(withTax(main))}</span>
      {perMonth && (
        <span style={planNote}>{perMonth}</span>
      )}
    </>
  );
}

// 開発専用のネイティブ表示プレビュー（本番は demoScenario=null で常に false）。
function readNativePreview() {
  if (!['paywall', 'free', 'freeused', 'freegrown', 'fewmemos'].includes(demoScenario) || typeof window === 'undefined') return { on: false, trial: '', price: '', storeIntro: false, buy: '' };
  const sp = new URLSearchParams(window.location.search);
  // &price=loading / fail で、ストア価格の読み込み中・失敗の表示を確かめられる。
  // 無料プランの人が開く 3 つ（①無料のトークンを使い切った＝freeused ②プランの機能を押した＝free
  // ③メモが 10 件たまった＝freegrown）は、GLOSSARY どおり 7 日間無料をすすめる場面なので、
  // 「7 日間無料を使える人」を既定にする（本番はストアの無料期間と本人の資格で決まる・2026-09-29 に ①② も）。
  // fewmemos（初日の人）は ④ はじめての相談の答えのあと（&trialab=on・lib/firstAnswerTrial.js）の確認用。
  // &trial=off で使えない人（年額／月額で始める）。paywall（契約なしの一般のプレビュー）は従来どおり無し。
  const t = sp.get('trial');
  const trial = t === 'off' ? '' : normalizeTrialLabel(t || (demoScenario === 'paywall' ? '' : '7日間無料'));
  // &founding=on|store: ストアが年額に「先払い・1 年・¥9,800」の初回特典を返したときの表示。
  const storeIntro = ['on', 'store'].includes(devFoundingParam());
  // &buy=fail: 購入の手続きが失敗したときの知らせ（2026-10-11）。
  return { on: sp.get('native') === '1', trial, price: sp.get('price') || '', storeIntro, buy: sp.get('buy') || '' };
}
const preview = readNativePreview();
// プレビューの年額の初回価格（ストアの introPrice と同じ形から作る）。
const PREVIEW_ANNUAL_INTRO = introPriceLabel(
  introOfferOf({ introPrice: { price: FOUNDING_PRICE_YEN, priceString: FOUNDING_PRICE_TEXT, periodUnit: 'YEAR', periodNumberOfUnits: 1, cycles: 1 } }),
  '¥12,800',
);
// 見た目の分岐だけに使う。購入・復元の実行可否は必ず isNative で判定する。
const showNative = isNative || preview.on;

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
  { name: 'プラン', amount: `AI の答え ${answerCountLabel(PAID_TOKENS)}`, scope: `毎月 ${PAID_TOKENS.toLocaleString()} トークン`, lead: '無料プランの AI に加えて：', items: ['読書計画シート', 'メモの凝縮・まとめ', '写真から書き起こし（毎月 10 回を超えても）'] },
  // 払う人が見たい「プランの量」を先に（無料プランの量が先に見えて、プランの量が下の欄で切れていた・2026-11-28 ui-critic）。
  { name: '無料プラン（ずっと無料）', amount: `AI の答え ${answerCountLabel(FREE_TOKENS)}`, amountNote: `（はじめの 2 か月は${noBreak(answerCountLabel(FREE_FIRST_MONTH_TOKENS))}）`, lead: 'AI：', items: ['相談', 'AI 選書', 'この本で学べること', `写真から書き起こし（毎月 ${FREE_OCR_PER_MONTH} 回）`], more: ['メモ', '記録', '振り返り', '写真で共有'] },
];
// 7 日間無料で使えるトークン（期間まるごと・2026-09-29 オーナー裁定で下の固定の欄に出す）。
// SPEC §1-3 の書き方「最初の 7 日間は無料（AI の答え 約 50 回）」（2026-11-26 にトークンの数を外した）。かっこの中は 1 かたまり
// （以前は「…無料・150 トークン・」と「・」で続けたので、行末に「・」が残って次の行へ割れていた・2026-10-04）。
//   数と単位の間は折り返さない空白（狭い画面でかっこの中を割るときも「・」の後だけ）。
// 文字が大きいときは「・」の後ろで割れるよう、そこにだけ幅のない空白（U+200B）を入れる（1 かたまりのまま画面からはみ出した・2026-10-10 ui-critic）。
// 割れてよいのは「・」の後ろだけ＝2 つの塊に分け、それぞれ折り返さない（keep-all だけでは暗い設定の撮影で「答／え」と割れた・2026-10-10 ui-critic）。
// 2026-11-26 全体の UX 監査: 初めての人に「150 トークン」は分かりにくいので、量は「AI の答え 約 N 回」だけに（トークンの数は上の比較の行で言う）。
const TRIAL_TOKENS_PARTS = [`（AI\u00a0の答え\u00a0${answerCountLabel(TRIAL_TOKENS).replace(/ /g, '\u00a0')}）`];
const TRIAL_TOKENS_NOTE = TRIAL_TOKENS_PARTS.join('');
// トークンの目安（1 行）。
// 相談 1 つが何回の答えかの補足（CONSULT_ANSWERS_NOTE）は、この目安の行で 1 回だけ（2026-10-09）。
const TOKEN_EXAMPLE = `AI\u00a0の答え 1\u00a0回 約\u00a0${TOKEN_COSTS.consult}\u00a0トークン・AI\u00a0選書 約\u00a0${TOKEN_COSTS.advisor}\u00a0トークン`;
// 無料の写真から書き起こしを使い切って開いたとき（free_ocr_used）は、プランで書き起こすといくつ使うかを先に（上限なしとは言わない）。
const TOKEN_EXAMPLE_OCR = `写真から書き起こし 1\u00a0回 約\u00a0${TOKEN_COSTS.photoToText}\u00a0トークン・AI\u00a0の答え 1\u00a0回 約\u00a0${TOKEN_COSTS.consult}\u00a0トークン`;

// onlyPlan: 無料のトークンを使い切ったあと（本人の本の表紙を出すとき）はプランの行だけ（主ボタンを近くに）。
// trial: この人が使える無料期間（「7 日間無料」）。あればプランの行の名前に「（最初の 7 日間は無料）」。
//   選んだプランに無料期間があるときは下に固定の欄（「最初の 7 日間は無料」＋主ボタン）が言うので渡さない（繰り返さない）。
//   月額だけに無料期間があるときも渡さない（プランの行で月額にだけ出す・年額に無料期間があるように読ませない）。
// guest: 登録せずに始めた人（はじめの 2 か月の多い量は、アカウントを作ってから・2026-11-19）。
function PlanCompare({ onlyPlan = false, trial = '', example = TOKEN_EXAMPLE, guest = false }) {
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

// 文字ボタン（DESIGN §5 の btnLink＝アクセント色・15/600・高さ 44）。規約・復元・書き出し・
// アカウント切替もすべて同じ見た目にし、脇役であることは並び順と区切り線で示す。
const linkStyle = { ...btnLink, textDecoration: 'none' };
// 請求額の行＋主ボタンの欄（DESIGN §5「下に固定の保存」と同じ形）。スクロールする <main> の中で下に固定し、
// 横は <main> の余白（--space-4）の分だけ外へ広げて画面の幅いっぱいに区切り線を引く。
// 下の安全域はこの欄が持つ（<main> の下の余白は 0。sticky は親の余白の内側で止まるため）。
// 下端は画面の外へ 8 だけ伸ばし、その分を内側の余白で戻す（bottom: 0 だと、下の中身の文字が欄の下端に数 px 覗いていた・
// 2026-10-08 ui-critic「下端で切れて見える 1 行」）。
const stickyFooter = {
  position: 'sticky',
  bottom: 'calc(-1 * var(--space-2))',
  zIndex: 1,
  marginTop: 'var(--space-4)',
  marginLeft: 'calc(-1 * var(--space-4))',
  marginRight: 'calc(-1 * var(--space-4))',
  padding: 'var(--space-3) var(--space-4) calc(var(--space-3) + var(--space-2) + env(safe-area-inset-bottom, 0px))',
  background: 'var(--bg)',
  borderTop: '1px solid var(--separator)',
};
// 大きな文字のとき（compactFooter）は、欄の上下の余白を 8 に（下端は画面の外へ 8 伸ばした分を内側で戻す）。
const stickyFooterCompact = {
  ...stickyFooter,
  padding: 'var(--space-2) var(--space-4) calc(var(--space-2) + var(--space-2) + env(safe-area-inset-bottom, 0px))',
};
// 大きな文字で下の欄が画面の 4 割を超えるとき（compactFooter）は、欄に請求額の行と主ボタンだけを残し、
// 文字の大きさを上限で止める（主ボタンがいつも全部見える・欄の中にスクロールを作らない・2026-10-02 ui-critic）。
const COMPACT_TEXT = 'min(var(--text-body), calc(var(--text-bar-max) + var(--space-1)))';
const COMPACT_RATIO = 0.4;
// 下に固定の欄の文の塊。ふだんは塊ごとに次の行へ送り（語の途中で割らない）、大きな文字で 1 行に入らないときだけ塊の中で折り返す
// （nowrap だと画面の外へはみ出していた・2026-10-02）。
const chunk = { display: 'inline-block', maxWidth: '100%' };
// 文節の切れ目（BudouX の <wbr>）でだけ折り返す注記（LP の .lp-wbr と同じ・iOS の Safari は auto-phrase が効かない）。
// 1 行より長い文節だけは中で折り返す（はみ出さない）。2026-10-03 ui-critic
const phraseText = { wordBreak: 'keep-all', overflowWrap: 'anywhere', lineBreak: 'strict' };
// 削除だけはエラー色（DESIGN §5）。ほかの文字ボタンとは行を分ける。
const dangerLinkStyle = { ...linkStyle, color: 'var(--error)' };
// 文字ボタンの並び（左端は文字の頭をほかの行とそろえる）。
const linkRow = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0 var(--space-4)', marginLeft: 'calc(-1 * var(--space-1))' };

const metaText = {
  fontSize: 'var(--text-meta)',
  color: 'var(--text-2)',
  lineHeight: 1.6,
  margin: 0,
};

// プラン名は脇役（15/400/--text-2）。いちばん強いのは実際に請求される金額（17/600・審査 3.1.2）。
const planName = { fontSize: 'var(--text-sub)', fontWeight: 400, color: 'var(--text-2)', lineHeight: 1.3 };
// 「おすすめ」は押せない表示なので面を付けない（DESIGN §5「表示用ラベル」）。
const recommendTag = { fontSize: 'var(--text-caption)', fontWeight: 600, color: 'var(--text-2)' };
// 金額（「¥9,800（税込）」）は 1 つの塊（文字最大で「（税／込）」と割れていた・2026-11-18）。ほかは文節で折り返す。
function priceText(text) {
  const parts = String(text || '').split(/([¥￥][\d,]+(?:（税込）)?)/).filter(Boolean);
  return parts.map((p, i) => (/^[¥￥]/.test(p)
    ? <span key={i} style={{ whiteSpace: 'nowrap' }}>{p}</span>
    : <Fragment key={i}>{withPhraseBreaks(p)}</Fragment>));
}
const billedAmount = { display: 'block', fontSize: 'var(--text-body)', fontWeight: 600, color: 'var(--text)', lineHeight: 1.5, marginTop: 'var(--space-1)', fontVariantNumeric: 'tabular-nums' };
// 補足の 2 行（月あたり・割引）は同じ大きさ・色にそろえる。
const planNote = { display: 'block', fontSize: 'var(--text-meta)', fontWeight: 400, color: 'var(--text-2)', lineHeight: 1.5 };

// placeholder: 価格の読み込み中。本物の行と同じ中身を見えなくして重ね、読み込み後に高さが跳ねないようにする。
// tag: 名前の横の小さな表示（年額の「おすすめ」／創業メンバー価格のあいだは「創業メンバー価格」）。
// trialNote: この行にだけ無料期間があるとき（「最初の 7 日間は無料」・ストアが片方にだけ返したとき）。
function PlanOption({ label, selected, onSelect, placeholder = false, tag = '', trialNote = '' }) {
  const Tag = placeholder ? 'div' : 'button';
  return (
    <Tag
      {...(placeholder
        ? { 'aria-hidden': true }
        : { type: 'button', role: 'radio', 'aria-checked': selected, onClick: onSelect })}
      style={{
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        gap: 'var(--space-3)',
        width: '100%',
        minHeight: 44,
        padding: 'var(--space-3) var(--space-4)',
        textAlign: 'left',
        // 選んだ方は面を塗らず、枠だけ 2px の栗色（塗った面は暗い設定で濁って見えた・2026-10-16 ui-critic）。
        background: 'var(--surface)',
        border: `1px solid ${selected ? 'var(--accent)' : 'var(--separator)'}`,
        boxShadow: selected ? 'inset 0 0 0 1px var(--accent)' : 'none',
        borderRadius: 'var(--radius)',
        color: 'var(--text)',
        fontFamily: 'inherit',
        cursor: placeholder ? 'default' : 'pointer',
      }}
    >
      {/* 選択の印（はじめの一歩の本選びの丸と同じ形: 選択中は塗りの丸＋チェック、未選択は 2px の輪）。 */}
      <span
        aria-hidden="true"
        style={{
          width: 24, height: 24, borderRadius: '50%', flexShrink: 0, boxSizing: 'border-box',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: selected ? 'var(--accent)' : 'transparent',
          border: selected ? 'none' : '2px solid var(--border)',
          visibility: placeholder ? 'hidden' : undefined,
        }}
      >
        {selected && <Check size={16} strokeWidth={3} color="var(--accent-ink)" />}
      </span>
      <span style={{ minWidth: 0, visibility: placeholder ? 'hidden' : undefined }}>
        <span style={{ ...planName, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
          {label.name}
          {/* 年額への後押し: 「おすすめ」（創業メンバー価格のあいだはその名前）。 */}
          {tag && <span style={recommendTag}>{tag}</span>}
        </span>
        {/* 実際に請求される金額をいちばん強く（審査 3.1.2）。割引は補足として弱く。
            有料の初回価格（創業メンバー価格）は「1 年目 ¥9,800」を強く、「2 年目から ¥12,800」を補足に。 */}
        {label.intro ? (
          <>
            <span style={billedAmount}>{priceText(withTax(label.intro.head))}</span>
            {label.intro.after && <span style={planNote}>{priceText(withTax(label.intro.after))}</span>}
          </>
        ) : (
          <span style={billedAmount}>
            <PriceText text={label.price} />
          </span>
        )}
        {label.save && <span style={planNote}>{label.save}</span>}
        {trialNote && <span style={planNote}>{trialNote}</span>}
      </span>
      {placeholder && (
        // 名前・価格・補足の 3 行の形（本物と同じ形・2026-12-01 ui-critic）。左の丸（選択の印）も置き、文字の左端を本物と同じに。
        <span aria-hidden="true" style={{ position: 'absolute', inset: 'var(--space-3) var(--space-4)', display: 'flex', alignItems: 'center', gap: 'var(--space-3)', overflow: 'hidden' }}>
          <SkeletonBlock width={24} height={24} radius="50%" style={{ flexShrink: 0 }} />
          {/* 行の箱（名前 15×1.3 → 4 → 金額 17×1.5 → 補足 13×1.5）に文字の大きさの棒＝部品を読む間の形（PaywallFallback）と同じ（2026-12-01 ui-critic） */}
          <PlanSkeletonRows extra={!!(label.intro?.after || label.save || trialNote || splitPriceLabel(label.price).perMonth)} />
        </span>
      )}
    </Tag>
  );
}

// プランの選択肢の骨組みの中身（lazyParts.jsx の PaywallFallback と同じ形）。
export function PlanSkeletonRows({ extra = false }) {
  const row = { display: 'flex', alignItems: 'center' };
  return (
    <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
      <span style={{ ...row, height: 'calc(var(--text-sub) * 1.3)' }}><SkeletonBlock width="40%" height="var(--text-sub)" /></span>
      <span style={{ ...row, height: 'calc(var(--text-body) * 1.5)', marginTop: 'var(--space-1)' }}><SkeletonBlock width="60%" height="var(--text-body)" /></span>
      {extra && <span style={{ ...row, height: 'calc(var(--text-meta) * 1.5)' }}><SkeletonBlock width="50%" height="var(--text-meta)" /></span>}
    </span>
  );
}

// reason: 'free_used'（今月の無料のトークンを使い切った）のときは、本人の本の表紙を並べる
//   （一般的な特長より、自分の本が強い）。'feature' のときは見出しで機能の名前を出す。
// onClose: アプリの上に重ねて開いたときに渡る。閉じるとアプリに戻る。
export default function Paywall({ onPurchased, reason = null, feature = '', onClose = null }) {
  const { signOut, user } = useAuth();
  const toast = useToast();
  const [myBooks, setMyBooks] = useState([]);
  // 🌱 さっきの相談（2026-10-20 オーナー「はじめての人が課金するような動線を徹底的に」）: はじめての相談の答えのあと・
  //   無料のトークンを使い切ったあとに開いたときは、いちばん新しい相談の問いを 1 行で添える（「その続き」を買う画面にする）。
  // null＝読んでいる途中（1 行ぶんの場所を取っておく＝あとから差し込んでプランが跳ねない）・''＝無い。
  const [lastAsk, setLastAsk] = useState(() => (['free_used', 'first_answer'].includes(reason) && isSupabaseConfigured ? null : ''));
  useEffect(() => {
    if (!['free_used', 'first_answer'].includes(reason) || !user?.id || !isSupabaseConfigured) return undefined;
    // メモが答えた相談（保存しない）をさっき聞いていれば、それを先に（前の相談の名前を出さない・2026-10-21 点検）。
    const recent = recentConsultAsk();
    if (recent) { setLastAsk(recent); return undefined; }
    let alive = true;
    (async () => {
      try {
        const { data } = await supabase.from('chat_messages').select('content').eq('user_id', user.id).eq('role', 'user')
          .order('created_at', { ascending: false }).limit(10);
        const q = (data || []).map((r) => String(r.content || '').replace(/\s+/g, ' ').trim()).find((t) => t.length >= 12 && !/^ここまでの話で|答え直して|考え直して|もっと聞いて/.test(t)) || '';
        // 問いの返事のチップ（「会議の前」など 10 字前後）や続きを頼む決まり文句ではなく、相談そのもの（12 字以上）を出す。
        if (alive) setLastAsk(q);
      } catch { if (alive) setLastAsk(''); }
    })();
    return () => { alive = false; };
  }, [reason, user?.id]);
  useEffect(() => {
    // どこから開いても（設定の「プランを見る」・機能を押した・写真から書き起こし）、メモのある本が 1 冊でもあれば
    //   「『…』などのメモを根拠に答える、あなただけの相談相手です」を添える（2026-11-23 点検・前は無料のトークンを
    //   使い切った・メモが育った・はじめての相談のあとだけ＝設定から開いた人には何を買うのかが抽象的だった）。
    if (!user?.id || !isSupabaseConfigured) return undefined;
    let alive = true;
    (async () => {
      try {
        // 並べるのはメモのある本だけ（カード式のメモか「この本のまとめ」がある本・2026-09-30）。
        //   「育ってきた相談相手」の中身＝メモを書いた本。読みたいだけの本の表紙は並べない。
        const [{ data: memoRows }, { data: bookRows }] = await Promise.all([
          supabase.from('book_memos').select('book_id').eq('user_id', user.id)
            .order('created_at', { ascending: false }).limit(500),
          supabase.from('books').select('id, title, author, cover, leverage_memo').eq('user_id', user.id)
            .order('updated_at', { ascending: false }).limit(200),
        ]);
        const withMemo = new Set((memoRows || []).map((r) => r.book_id).filter(Boolean));
        const picked = (bookRows || [])
          .filter((b) => withMemo.has(b.id) || String(b.leverage_memo || '').trim())
          .slice(0, 4)
          .map(({ leverage_memo: _lm, ...b }) => b);
        if (alive) setMyBooks(picked);
      } catch { /* 表紙が無くても画面は出す */ }
    })();
    return () => { alive = false; };
  }, [reason, user?.id]);
  const fromFree = reason === 'free_used';
  const fromFeature = reason === 'feature';
  const fromFreeOcr = reason === 'free_ocr_used';
  // メモが 10 件たまって開いたとき（相談の「相談相手が育ってきました」）も、本人の本の表紙を並べる。
  // はじめての相談の答えのあと（「この相談相手と、7 日間無料でもっと話す」）も同じ（話す相手＝メモを書いた本）。
  const fromGrown = reason === 'grown' || reason === 'first_answer';
  // 📊 課金転換率（CVR = purchase÷view）の分母。どこから開いたか（enum だけ）も添える。
  useEffect(() => { track(EVENTS.PAYWALL_VIEWED, { reason: reason || 'plan' }); }, [reason]);
  // 選んだプラン（年額が既定）。
  const [plan, setPlan] = useState('annual');
  // 購入手続き中のプラン（二度押し防止）。
  const [pending, setPending] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // 下に固定の欄が大きな文字で画面の 4 割を超えたら、欄を請求額の行と主ボタンだけにする（ResizeObserver で測る）。
  //   戻すのは根の文字の大きさが小さくなったときだけ（欄が縮んだことで行き来しないように）。
  const footerRef = useRef(null);
  const [compactFooter, setCompactFooter] = useState(false);
  const compactAtRef = useRef(0);
  useEffect(() => {
    const el = footerRef.current;
    if (!el || typeof window === 'undefined') return undefined;
    const rootSize = () => parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 16;
    const check = () => {
      if (!compactFooter) {
        if (el.offsetHeight > window.innerHeight * COMPACT_RATIO) {
          compactAtRef.current = rootSize();
          setCompactFooter(true);
        }
      } else if (rootSize() < compactAtRef.current) {
        setCompactFooter(false);
      }
    };
    check();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(check) : null;
    ro?.observe(el);
    ro?.observe(document.body);
    window.addEventListener('resize', check);
    return () => { ro?.disconnect(); window.removeEventListener('resize', check); };
  }, [compactFooter]);
  // 創業メンバー価格の期間か（LP と同じ env・開くたびに読む＝終わる日を過ぎたら出ない）。
  const [founding] = useState(() => readFoundingOffer());
  // Web のキーボードの Esc で閉じる（アプリの上に重ねて開いたときだけ・2026-09-30）。購入の手続き中・上に設定を
  // 📊 閉じた（買わずに戻った）ことを入口ごとに数える（2026-10-12・paywall_viewed との差が離脱）。
  const closePaywall = () => { track('paywall_closed', { reason: reason || 'none' }); onClose?.(); };
  // 開いている間・ほかのダイアログが上にあるときは閉じない（そちらが Esc を受ける）。
  useEffect(() => {
    if (!onClose) return undefined;
    const onKey = (e) => {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return;
      if (pending || settingsOpen) return;
      // 自分を包む入れ物（App.jsx の PaywallOverlay）と、後ろで inert になっているシートは数えない（2026-10-11）。
      const above = Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"], [role="alertdialog"]'))
        .some((el) => !el.hasAttribute('data-paywall-overlay') && !el.closest('[inert]'));
      if (above) return;
      closePaywall();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, pending, settingsOpen]);
  // 表示ラベル: ネイティブ=App 既定 → ストア価格で上書き / Web=billing.js（env で上書き可）。
  // 創業メンバー価格の期間中（2027-01-10 まで）は 7 日間無料を月額・年額とも付けない（2026-11-23 直し・GLOSSARY）。
  //   ストアの設定もそうなっているが、ストアが無料期間を返しても画面には出さない（約束しない側に倒す）。
  const dropTrial = (l) => (founding.active && l
    ? { ...l, monthly: l.monthly && { ...l.monthly, trial: '' }, annual: l.annual && { ...l.annual, trial: '' } }
    : l);
  const [labels, setLabels] = useState(() => dropTrial(
    showNative
      ? {
        monthly: { ...APP_PLAN_LABELS.monthly, trial: isNative ? '' : preview.trial },
        annual: (!isNative && preview.storeIntro)
          ? { ...APP_PLAN_LABELS.annual, trial: '', save: '', intro: PREVIEW_ANNUAL_INTRO }
          : { ...APP_PLAN_LABELS.annual, trial: isNative ? '' : preview.trial },
      }
      : PLAN_LABELS
  ));
  // ストア価格の読み込み: 'loading' | 'ready' | 'failed'（ネイティブだけ。プレビュー・Web は最初から ready）。
  const [priceState, setPriceState] = useState(
    isNative ? 'loading' : preview.price === 'fail' ? 'failed' : preview.price === 'loading' ? 'loading' : 'ready',
  );
  const [priceTry, setPriceTry] = useState(0);

  // ネイティブ時のみ、App Store のローカライズ価格と無料期間をストアから取得する。
  // 取れるまでコードに書いた ¥ は見せない（他国のストアで通貨・金額が食い違うため）。
  useEffect(() => {
    if (!isNative) return undefined;
    let alive = true;
    setPriceState('loading');
    getStoreLabels(user?.id)
      .then((l) => {
        if (!alive) return;
        if (l?.ok) { setLabels(dropTrial(l)); setPriceState('ready'); } else setPriceState('failed');
      })
      .catch(() => { if (alive) setPriceState('failed'); });
    return () => { alive = false; };
  }, [user?.id, priceTry]);

  const selected = labels[plan] || labels.annual;
  const trial = normalizeTrialLabel(selected.trial || '');
  // 両方のプランに無料期間があれば、比較のプランの行に「（最初の 7 日間は無料）」を出す。
  // 片方だけ（ストアがそう返したとき・創業メンバー価格の期間中はどちらにも無い）のときは、その行にだけ「最初の 7 日間は無料」を出す（年額に無料期間があるように読ませない）。
  const trialPlan = priceState === 'ready' ? trialPlanOf(labels) : '';
  // 「7 日間無料でもっと話す」から開いたのに、7 日間無料が月額だけなら月額を選んで開く
  //   （年額が選ばれていて「7 日間無料」が見当たらない、を作らない）。選び直しは 1 回だけ（あとは本人の選択のまま）。
  const pickedForTrialRef = useRef(false);
  useEffect(() => {
    // 無料のトークンを使い切って「7 日間無料で試す」から開いたときも同じ（2026-10-20）。
    if (!['first_answer', 'free_used'].includes(reason) || pickedForTrialRef.current || trialPlan !== 'monthly') return;
    pickedForTrialRef.current = true;
    setPlan('monthly');
  }, [reason, trialPlan]);
  // 並び: 「7 日間無料でもっと話す」から開き、7 日間無料が月額だけのときは月額を上に（選んだ行が最初の画面に入るように）。
  //   読み込み中は、創業メンバー価格の期間なら月額を上に（読み込み後に並びが入れ替わって跳ねないように）。
  //   読み込み中は年額を上に（創業メンバー価格の期間中は無料期間が無い＝年額が上・2026-11-23）。
  const monthlyFirst = ['first_answer', 'free_used'].includes(reason) && priceState === 'ready' && trialPlan === 'monthly';
  const planOrder = monthlyFirst ? ['monthly', 'annual'] : ['annual', 'monthly'];
  const anyTrial = trialPlan === 'both' ? normalizeTrialLabel(labels.annual?.trial || '') : '';
  const rowTrialNote = (id) => (trialPlan && trialPlan !== 'both' && labels[id]?.trial ? trialFirstPhrase(normalizeTrialLabel(labels[id].trial)) : '');
  // 創業メンバー価格と呼ぶのは、ストアが年額に有料の初回価格を返し、かつ期間中のときだけ（値段の真実はストア）。
  const foundingNamed = founding.active && !!labels.annual?.intro;
  // 年額の行の小さな表示。
  const annualTag = foundingNamed ? FOUNDING_NAME : 'おすすめ';

  // 契約できたときの知らせ。7 日間無料で始まったら「いつまで・何トークン」を言う（2026-09-29）。
  //   終わる日が分からないときは日付を省く。読める長さなので中央の ✓ を少し長めに出す。
  const showPurchasedToast = (trialEnd, startedTrial) => {
    if (!startedTrial) { toast.success(fromFeature ? `ご契約ありがとうございます。\n${feature || 'この機能'}を、もう一度押すと使えます` : 'ご契約ありがとうございます。'); return; }
    const until = trialEnd ? monthDayLabelJa(trialEnd) : '';
    // 中央の ✓ は幅が狭いので、いつまで・何トークンは 2 行目に（括弧を外して、「トーク／ン」のように
    // 語の途中で折り返さない長さにする・数と単位も離さない）。
    const tokens = `${TRIAL_TOKENS}\u00a0トークン`;
    const message = until
      ? `7 日間無料がはじまりました\n${until}まで・${tokens}`
      : `7 日間無料がはじまりました\n${tokens}`;
    // 機能を押して開いたとき（reason 'feature'）は、閉じるとその画面に戻るので、相談へ移さず「もう一度押せば使える」と知らせる
    //   （2026-10-20 オーナー「課金した人の満足度」・押した機能へそのまま戻る）。
    if (fromFeature) {
      toast.show({ type: 'success', message: `${message}\n${feature || 'この機能'}を、もう一度押すと使えます`, duration: 8000 });
      return;
    }
    // 次にすることを 1 つだけ（2026-10-10）: 「相談してみる」で相談を開く（Paywall はアプリの外側に重なるので合図で知らせる）。
    //   残りの日数を数え下げる表示はしない。
    toast.show({
      type: 'success',
      message,
      duration: 8000,
      action: {
        label: '相談してみる',
        onClick: () => {
          track('trial_next_consult');
          try { window.dispatchEvent(new CustomEvent('orime:open-consult')); } catch { /* ignore */ }
        },
      },
    });
  };

  const handleSubscribe = async () => {
    if (pending) return;
    if (!isNative && isDemo && preview.buy === 'fail') {
      toast.error('購入手続きを始められませんでした。少し時間をおいて、もう一度お試しください。');
      return;
    }
    if (!isNative && isDemo) {
      // お試しモード（開発専用）: 実際の購入は呼ばず、契約できたことにして先へ進める
      // （トークンの購入と同じ・「購入できません」の知らせが主ボタンに重なっていた・2026-09-29）。
      setPending(plan);
      try {
        const now = Date.now();
        const days = trial ? 7 : plan === 'monthly' ? 30 : 365;
        // 有料の初回価格（創業メンバー価格）で始めた＝period_type 'intro'（有料・無料期間ではない）。
        const periodType = trial ? 'trial' : selected.intro ? 'intro' : 'normal';
        const periodEnd = new Date(now + days * 86400000).toISOString();
        await supabase.from('subscriptions').upsert({
          user_id: user?.id, status: 'active', provider: 'demo',
          price_id: plan === 'monthly' ? 'orime_monthly' : 'orime_annual',
          period_type: periodType,
          current_period_end: periodEnd,
        }, { onConflict: 'user_id' });
        showPurchasedToast(trial ? periodEnd : null, !!trial);
        await onPurchased?.();
      } finally {
        setPending(null);
      }
      return;
    }
    if (!isNative) {
      // 表示プレビュー: 実際の購入は呼ばない。
      toast.info('プレビューでは購入できません。');
      return;
    }
    setPending(plan);
    // 📊 課金ファネルの計測（購入導線に入る直前・plan の enum だけ・PII なし）。
    // memos: ホームで最後に数えたメモの件数の区分（そのままの数は送らない・数えていなければ unknown・2026-10-10）。
    track(EVENTS.CHECKOUT_STARTED, { plan, memos: memoCountBucket(lastHomeMemoCount()), reason: reason || 'none' });
    try {
      // App Store の購入シート（RevenueCat）。
      const res = await purchasePlan(plan, user?.id);
      if (res?.cancelled) { setPending(null); return; }
      // 購入成功 → 端末ローカルの entitlement で即アンロック（webhook 反映を待たない）。
      // onPurchased=PaywallGate の refresh → useSubscription が RevenueCat の
      // ローカル権利を見て isActive=true → App が自動で Paywall を外す。
      // 無料期間で始まったか: ストアの答え（periodType）を優先し、取れなければ画面に出した無料期間で判断。
      // INTRO は有料の初回価格（創業メンバー価格）＝無料期間ではない（2026-10-02）。
      const startedTrial = res?.periodType ? /TRIAL/i.test(res.periodType) : !!trial;
      // trial: 7 日間無料で始めたか／reason: どの入口から開いた画面か（2026-10-12・入口ごとの転換を比べる）
      track(EVENTS.CHECKOUT_COMPLETED, { plan, trial: startedTrial, reason: reason || 'none' });
      showPurchasedToast(res?.expiresAt || null, startedTrial);
      await onPurchased?.();
      setPending(null);
    } catch (e) {
      toast.error(toMessage(e, '購入手続きを始められませんでした。少し時間をおいて、もう一度お試しください。'));
      setPending(null);
    }
  };

  // 購入の復元（Apple 必須要件）。
  const handleRestore = async () => {
    if (restoring) return;
    if (!isNative) {
      toast.info('プレビューでは復元できません。');
      return;
    }
    setRestoring(true);
    try {
      const ok = await restorePurchases(user?.id);
      if (ok) {
        // 端末ローカル権利が有効 → 即アンロック（restore は webhook が出ない場合がある）。
        toast.success('購入を復元しました。');
        await onPurchased?.();
      } else {
        toast.info('復元できる購入が見つかりませんでした。');
      }
    } catch (e) {
      toast.error(toMessage(e, '購入を復元できませんでした。'));
    } finally {
      setRestoring(false);
    }
  };

  // 「解約後もデータは残る」の約束を実効化する導線（未課金/解約後ユーザーの唯一の画面のため）。
  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const { memos, delivery } = await exportMemosAsMarkdown(user?.id);
      if (delivery !== 'cancelled') toast.success(`メモ ${memos} 件を書き出しました。`);
    } catch (e) {
      toast.error(toMessage(e, 'データを書き出せませんでした。'));
    } finally {
      setExporting(false);
    }
  };

  // 下に固定の欄の上の 1 行（無料期間の量／創業メンバー価格の呼び名と終わる日）と、ボタンの下の注記。
  //   ふだんは欄の中、大きな文字のとき（compactFooter）はスクロールする中身へ（同じ中身を 1 か所で作る）。
  // 無料期間は「最初の 7 日間は無料」＋「（150 トークン・AI の答え 約 15 回）」の 2 かたまり（SPEC §1-3・2026-10-04）。
  const leadLine = trial
    // かっこの中は 2 つの塊（それぞれ nowrap）＝折り返すのは「・」の後ろだけ。
    ? [
      <span key="first" style={chunk}>{trialFirstPhrase(trial)}</span>,
      <span key="note" style={chunk}>{TRIAL_TOKENS_PARTS.map((p) => <span key={p} style={{ whiteSpace: 'nowrap' }}>{p}</span>)}</span>,
    ]
    : (selected.intro && plan === 'annual' && foundingNamed)
      ? <span style={{ display: 'block' }}>{FOUNDING_NAME}（{noBreak(founding.endLabel)}まで）</span>
      : null;
  // 欄に置くのは無料期間の 1 行だけ。創業メンバー価格の 1 行と、大きな文字のときは、スクロールする中身へ（2026-10-04）。
  const leadInContent = !!leadLine && (compactFooter || !trial);
  // 無料期間: 期間中にやめれば払わない（2026-09-29）／先払いの初回価格: いつ・何の分を払うか（2026-10-02。1 行に収まる長さ＝「、」「まとめて」を省く・2026-10-04）。
  const noteBelow = trial
    // 文節で折り返す（2 つの大きな塊だと、文字が大きいときに行の半分が空いた・2026-10-10 ui-critic）。
    ? <span style={phraseText}><Phrases>{'無料期間が終わる 24 時間前までに解約すれば、料金はかかりません。'}</Phrases></span>
    : selected.intro?.upfront
      ? <span style={phraseText}><Phrases>{`${noBreak(selected.intro.priceString)} は始めるときに ${noBreak(selected.intro.span || '1 年')}分をお支払いします。`}</Phrases></span>
      : null;

  // 価格を読めるまでは、年額・月額に依らない中立の文（読み込めた瞬間に別のプランの文へ変わらないように・2026-10-08）
  const ctaLabel = pending
    ? '購入手続き中…'
    : priceState !== 'ready'
      // 創業メンバー価格の期間中は年額が既定と分かっているので、読み込む前から同じ言葉（読み終えて変わらない・2026-12-01 ui-critic）
      ? (founding.active ? '年額プランで始める' : 'プランを始める')
      : planCtaLabel({ ...selected, trial });

  return (
    <main
      aria-labelledby="paywall-title"
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
        WebkitOverflowScrolling: 'touch',
        // 下の余白は 0（下に固定の欄が <main> の下端に付くように）。代わりに中身の最後に余白を置く。
        padding: 'calc(var(--space-8) + env(safe-area-inset-top, 0px)) var(--space-4) 0',
        background: 'var(--bg)',
        color: 'var(--text)',
        fontFamily: 'var(--font-ui)',
      }}
    >
      <div style={{ maxWidth: '36em', margin: '0 auto', display: 'flex', flexDirection: 'column', paddingBottom: 'calc(var(--space-8) + env(safe-area-inset-bottom, 0px))' }}>
        {/* 見出し。無料のトークンを使い切ったあとは「自分の相談相手」、機能から開いたときは機能の名前 */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 'var(--space-2)', minHeight: 44 }}>
          {/* 見出しの上の「orime」は要らない小さなラベル（eyebrow）なのでやめた（2026-11-18 ui-critic）。閉じるは右に。 */}
          <span aria-hidden="true" />
          {onClose && (
            <button
              type="button"
              onClick={closePaywall}
              aria-label="閉じる"
              style={{ width: 44, height: 44, marginRight: 'calc(-1 * var(--space-3))', display: 'grid', placeItems: 'center', border: 'none', background: 'transparent', color: 'var(--text-2)', cursor: 'pointer', flexShrink: 0 }}
            >
              <X size={22} aria-hidden="true" />
            </button>
          )}
        </div>
        <h1
          id="paywall-title"
          // 文字を最大にしても、いちばん長い塊（「この相談相手と、」8 字）が 1 行に入る大きさまで（2026-10-10 ui-critic）。
          style={{ fontSize: 'min(var(--text-title), calc((100vw - 2 * var(--space-4)) / 8.4))', fontWeight: 700, lineHeight: 1.3, margin: 'var(--space-2) 0 0' }}
        >
          {/* 文節ごとの塊（LP の h1 と同じ）。<br> で決め打ちせず、入らないときは塊ごとに次の行へ
              （大きな文字で「読んだ本／が、」と割れていた・2026-10-02 ui-critic）。 */}
          {/* ③④（メモが 10 件・はじめての相談のあと）から開いたときも、押したカードの約束（「この相談相手と、…もっと話す」）とそろえる（2026-10-12） */}
          {(fromFree || fromGrown
            // 「この」だけの 1 行を作らない（文字を最大にすると「この／相談相手と、」と割れていた・2026-10-10 ui-critic）。
            ? ['この相談相手と、', 'もっと', '話しませんか']
            : fromFreeOcr
              ? ['写真から', '書き起こしを、', 'もっと', '使いませんか']
              : fromFeature
                ? [`${feature || 'この機能'}は、`, 'プランで', '使えます']
                // 大きな文字でも 1 つの塊が 1 行に入るよう、短い文節に分ける（「読んだ本／が、」と割れない）。
                : ['読んだ', '本が、', 'あなたの', '相談相手に', 'なる']
          ).map((phrase) => <span key={phrase} style={chunk}>{phrase}</span>)}
        </h1>
        {fromFreeOcr && (
          // 無料プランの今月の分（毎月 10 回）を使い切ったことと、戻る日（日本時間の来月 1 日）。
          <p style={{ ...metaText, fontSize: 'var(--text-sub)', marginTop: 'var(--space-2)' }}>
            <span style={{ whiteSpace: 'nowrap' }}>今月の {FREE_OCR_PER_MONTH} 回を使い切りました。</span>
            <span style={{ whiteSpace: 'nowrap' }}>{nextResetLabelJa()}に戻ります。</span>
          </p>
        )}

        {myBooks.length > 0 && (
          <>
            <div aria-hidden="true" style={{ display: 'flex', gap: 'var(--space-3)', marginTop: 'var(--space-6)' }}>
              {myBooks.map((b) => <MiniCover key={b.id} book={b} width={60} />)}
            </div>
            {/* 表紙の下の「『…』などのメモを根拠に答える、あなただけの相談相手です。」は題の言い直しなのでやめた（2026-11-28 提出前の点検・DESIGN 原則 7） */}
            {/* さっきの相談（問いは 1 行・長ければ … ）。「その続き」を、ここで買えると分かるように。 */}
            {/* 問いは 22 字で切るので、ふつうは 2 行（骨組みも 2 行ぶん＝読み終わって跳ねない） */}
            {lastAsk === null && (
              <span aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 'calc(var(--text-sub) * 0.5)', minHeight: 'calc(var(--text-sub) * 1.5 * 2)', marginTop: 'var(--space-2)' }}>
                <SkeletonBlock width="100%" height="var(--text-sub)" radius="var(--radius)" />
                <SkeletonBlock width="60%" height="var(--text-sub)" radius="var(--radius)" />
              </span>
            )}
            {lastAsk && (
              <p style={{ fontSize: 'var(--text-sub)', lineHeight: 1.5, margin: 'var(--space-2) 0 0', color: 'var(--text-2)', wordBreak: 'keep-all', overflowWrap: 'anywhere', textWrap: 'pretty' }}>
                {withPhraseBreaks(`「${[...lastAsk].length > 22 ? `${[...lastAsk].slice(0, 21).join('')}…` : lastAsk}」の続きも、話せます。`)}
              </p>
            )}
          </>
        )}

        {/* 無料プランとプランの違い（トークンの量と、プランで増える機能）は、プランの選択肢の下へ（主役は「プランを選んで始める」＝
            2 つの選択肢を 390×844 の最初の画面に入れる・2026-10-11 リリース前の採点）。 */}

        {showNative ? (
          <>
            {/* プラン（名前・期間・価格）。年額が既定。読み込めなかったときの案内は選択肢の外に出す。 */}
            {priceState === 'failed' ? (
              <div style={{ marginTop: 'var(--space-6)' }}>
                <ErrorMessage
                  icon={null}
                  title="価格を読み込めませんでした"
                  description="App Store から価格を受け取れませんでした。時間をおいて「もう一度」を押してください。"
                  actions={[{ label: 'もう一度', onClick: () => setPriceTry((n) => n + 1) }]}
                />
              </div>
            ) : (
            <div
              role={priceState === 'ready' ? 'radiogroup' : undefined}
              aria-label={priceState === 'ready' ? 'プラン' : undefined}
              aria-busy={priceState === 'loading' || undefined}
              style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-3)', marginTop: 'var(--space-6)' }}
            >
              {priceState === 'loading' ? (
                // 創業メンバー価格の期間中は、読み込み後と同じ行数の骨組み（年額＝初回価格の 2 行・月額＝無料期間の行なし＝2026-11-23）
                //   ＝読み込み後に下が跳ねない（2026-11-18 ui-critic・SPEC §1-3）。中身は隠すので文言は形だけ。
                planOrder.map((id) => {
                  const shape = founding.active
                    ? (id === 'annual' ? { name: labels[id]?.name, intro: { head: '¥0', after: '¥0' } } : { name: labels[id]?.name, price: labels[id]?.price })
                    : labels[id];
                  return <PlanOption key={id} label={shape} selected={false} placeholder />;
                })
              ) : (
                planOrder.map((id) => (
                  <PlanOption
                    key={id}
                    label={labels[id]}
                    selected={plan === id}
                    onSelect={() => { if (!pending) setPlan(id); }}
                    tag={id === 'annual' ? annualTag : ''}
                    trialNote={rowTrialNote(id)}
                  />
                ))
              )}
            </div>
            )}

            {/* 創業メンバー（期間中・2026-11-15 オーナー裁定で年額だけに。前は 2026-10-02 コーディネーター裁定の「月額・年額・7 日間無料で
                始めた人も」）。¥9,800 は年額だけ。特典は値段の約束ではないので、ストアの初回価格が無くても期間中なら出す。
                あわせて、初回特典は 1 つの Apple ID に 1 回であること（App Store の決まり）。 */}
            {/* 期間中かどうかはストアを待たずに分かるので、読み込み中から出す（読み込み後に下が跳ねない・2026-11-18 ui-critic）。 */}
            {priceState !== 'failed' && founding.active && (
              <p style={{ ...metaText, ...phraseText, marginTop: 'var(--space-3)' }}>
                {/* 短く（プランの間の説明が長かった・2026-11-18 ui-critic）。 */}
                <Phrases>{`${noBreak(founding.endLabel)}までに年額プランを始めた方は創業メンバーです（開発者への直接の窓口・次に作る機能への投票）。`}</Phrases>
              </p>
            )}
            {/* 「どちらか一方」の注記は、創業メンバー価格の期間中は出ない（7 日間無料が無い・2026-11-23）ので、読み込み中も場所を取らない。 */}
            {priceState === 'ready' && labels.annual?.intro && labels.monthly?.trial && (
              <p style={{ ...metaText, ...phraseText, marginTop: founding.active ? 'var(--space-2)' : 'var(--space-3)' }}>
                <Phrases>{`月額の ${noBreak(normalizeTrialLabel(labels.monthly.trial))}と年額の ${noBreak(labels.annual.intro.head)} は、どちらか一方だけ使えます（${noBreak('1 つ')}の ${noBreak('Apple ID')} に ${noBreak('1 回')}）。`}</Phrases>
              </p>
            )}

            <PlanCompare onlyPlan={(fromFree || fromGrown) && myBooks.length > 0} trial={showNative && !trial ? anyTrial : ''} example={fromFreeOcr ? TOKEN_EXAMPLE_OCR : TOKEN_EXAMPLE} guest={isGuestUser(user)} />

            {/* 大きな文字のとき（compactFooter）: 無料期間・創業メンバー価格の 1 行と、ボタンの下の注記は、スクロールする中身（欄のすぐ上）へ。
                創業メンバー価格の「創業メンバー価格（◯月◯日まで）」は、ふだんから中身へ（下に固定の欄を 1 行減らし、月額の選択肢を
                最初の画面に見せる・請求額の行と主ボタンは欄に残す＝審査 3.1.2・2026-10-04）。 */}
            {priceState === 'ready' && (leadInContent || (compactFooter && noteBelow)) && (
              <div style={{ marginTop: 'var(--space-4)', fontSize: 'var(--text-sub)', color: 'var(--text-2)', lineHeight: 1.5 }}>
                {leadInContent && <p style={{ margin: 0 }}>{leadLine}</p>}
                {compactFooter && noteBelow && <p style={{ margin: leadInContent ? 'var(--space-2) 0 0' : 0, fontSize: 'var(--text-meta)' }}>{noteBelow}</p>}
              </div>
            )}

            {/* 請求額の行＋主ボタンは画面の下に固定（DESIGN §5「下に固定の保存」と同じ形）。
                スクロールしても、押すボタンと実際に請求される金額がいつも一緒に見える（審査 3.1.2）。 */}
            {/* 知らせ（購入の失敗など）は欄の上に浮かべる（請求額の行に重ねない・Toast.jsx の data-toast-above・2026-10-11）。 */}
            <div ref={footerRef} data-toast-above="" style={compactFooter ? stickyFooterCompact : stickyFooter}>
              {priceState === 'ready' && (
                // 実際に請求される金額を、無料期間より弱くしない（3.1.2）。無料期間はプランごと・使える人にだけ。
                <p style={{ fontSize: 'var(--text-sub)', color: 'var(--text-2)', lineHeight: 1.5, margin: compactFooter ? '0 0 var(--space-2)' : '0 0 var(--space-3)' }}>
                  {!leadInContent && leadLine}
                  {/* 大きな文字のときも「最初の 7 日間は無料」だけは欄に 13 の 1 行で残す（量のかっこは上の中身へ・2026-10-11 リリース前の採点）。 */}
                  {compactFooter && trial && (
                    <span style={{ display: 'block', fontSize: 'var(--text-meta)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{trialFirstPhrase(trial)}</span>
                  )}
                  {/* 実際に請求される金額の行は、主ボタンの文字より小さくしない（大きな文字のときは主ボタンと同じ大きさ＝押すものより強く見えない・
                      塊の切れ目で 2 行・2026-10-11／2026-11-18 文字最大の点検）。 */}
                  <span style={{ display: 'block', fontSize: compactFooter ? COMPACT_TEXT : 'var(--text-body)', fontWeight: 600, color: 'var(--text)' }}>
                    {billedLineParts({ ...selected, trial }).map((part) => (
                      <Fragment key={part}>
                        {/* 塊の中は語の途中で割らない（keep-all・「年／額」と割れていた・2026-10-04）。1 行に入らないときは塊の中の空白で。 */}
                        <span style={{ ...chunk, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>{part.trimEnd()}</span>
                        {part !== part.trimEnd() ? ' ' : null}
                      </Fragment>
                    ))}
                  </span>
                </p>
              )}
              {priceState === 'loading' && (
                // 読み込み中も請求額の行と同じ高さを取っておく（価格が届いたときに欄が伸びて跳ねないように）。
                founding.active && !compactFooter ? (
                  // 創業メンバー価格の期間中は、請求額が 2 行（1 年目 … ／ 2 年目から …）になる高さを取る（主ボタンが跳ねない・2026-11-18 ui-critic）。
                  <div aria-hidden="true" style={{ minHeight: 'calc(var(--text-body) * 1.5 * 2)', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 'calc(var(--text-body) * 0.5)', margin: '0 0 var(--space-3)' }}>
                    <SkeletonBlock width="70%" height="var(--text-body)" />
                    <SkeletonBlock width="90%" height="var(--text-body)" />
                  </div>
                ) : (
                <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-2)', margin: '0 0 var(--space-3)', paddingTop: 'var(--space-1)' }}>
                  {trial && <SkeletonBlock width="40%" height="var(--space-4)" />}
                  <SkeletonBlock width="70%" height="calc(var(--space-4) + var(--space-1))" />
                </div>
                )
              )}
              <button
                type="button"
                onClick={handleSubscribe}
                disabled={!!pending || priceState !== 'ready'}
                // 価格を読み込むまでは押せない見た目（薄くしない・DESIGN §5）。購入手続き中は塗りのまま文言で示す。
                style={{
                  ...(priceState !== 'ready' ? btnPrimaryOff : btnPrimary),
                  ...(compactFooter ? { fontSize: COMPACT_TEXT, height: 'auto', minHeight: 'var(--btn-h)', paddingTop: 'var(--space-2)', paddingBottom: 'var(--space-2)' } : null),
                  cursor: pending || priceState !== 'ready' ? 'default' : 'pointer',
                  opacity: 1,
                }}
              >
                {ctaLabel}
              </button>
              {/* ボタンのすぐ下の注記（無料期間の解約・先払いの 1 年分）。大きな文字のときは上の中身へ移す。 */}
              {!compactFooter && priceState === 'loading' && founding.active && (
                // 読み込み後に出る「¥9,800 は始めるときに 1 年分を…」の 1 行の場所を取っておく。
                <div aria-hidden="true" style={{ marginTop: 'var(--space-2)', minHeight: 'calc(var(--text-meta) * 1.5)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <SkeletonBlock width="60%" height="var(--text-meta)" />
                </div>
              )}
              {!compactFooter && priceState === 'ready' && noteBelow && (
                <p style={{ fontSize: 'var(--text-meta)', color: 'var(--text-2)', lineHeight: 1.5, margin: 'var(--space-2) 0 0', textAlign: 'center' }}>
                  {noteBelow}
                </p>
              )}
            </div>

            {/* 自動更新の条件（3.1.2 必須開示） */}
            <p style={{ ...metaText, ...phraseText, marginTop: 'var(--space-3)' }}>
              {/* 下に固定の欄（billedLineParts）と同じ値から作る（初回価格・無料期間のときに「同じ料金で」と食い違わない・2026-10-02）。
                  文節で折り返す（「行われま／す」「（税／込）」と割れない・2026-10-03） */}
              <Phrases>{`お支払いは ${noBreak('App Store')} を通じて行われます。${priceState === 'ready'
                ? renewalSentence({ ...selected, trial })
                : '期間が終わる 24 時間前までに解約しない限り、選んだプランの料金で自動更新されます。'}解約は ${noBreak('App Store')} のアカウント設定からいつでもでき、解約してもメモは残ります。`
                .replace(/(\d) /g, '$1 ') /* 数と単位を離さない（「24／時間前」と割れない） */
                .replace(/）で/g, '）\u2060で') /* 「（税込）／で自動更新」と「で」から始まる行を作らない・2026-11-19 ui-critic */}</Phrases>
            </p>

            {/* 登録せずに始めた人へ: 登録しなくても買える・作るとほかの端末でも使える（App 審査 5.1.1(v)・2026-11-19） */}
            {isGuestUser(user) && (
              <p style={{ ...metaText, ...phraseText, marginTop: 'var(--space-2)' }}>
                <Phrases>{'登録しなくても買えます。設定でアカウントを作ると、ほかの端末でも使えます。'}</Phrases>
              </p>
            )}
            {/* 購入を復元・利用規約・プライバシーポリシー（3.1.2 必須） */}
            <div style={{ ...linkRow, marginTop: 'var(--space-2)' }}>
              <button type="button" onClick={handleRestore} disabled={restoring} style={{ ...linkStyle, opacity: 1 }}>
                {restoring ? '復元中…' : '購入を復元'}
              </button>
              <a href={TERMS_URL} target="_blank" rel="noopener noreferrer" style={linkStyle}>利用規約</a>
              <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" style={linkStyle}>プライバシーポリシー</a>
            </div>
          </>
        ) : (
          <>
            {/* Web: 契約は App Store（iOS アプリ）一本化。ここでは価格の表示と入手導線だけ */}
            <section aria-label="プラン" style={{ ...card, padding: 0, marginTop: 'var(--space-6)' }}>
              {['annual', 'monthly'].map((id, i) => (
                <div
                  key={id}
                  style={{
                    padding: 'var(--space-3) var(--space-4)',
                    borderTop: i === 0 ? 'none' : '1px solid var(--separator)',
                  }}
                >
                  <p style={{ ...planName, display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--space-2)', margin: 0 }}>
                    {labels[id].name}
                    {id === 'annual' && <span style={recommendTag}>{founding.active ? FOUNDING_NAME : 'おすすめ'}</span>}
                  </p>
                  {/* 金額はネイティブ版と同じく本文の大きさ・600＝いちばん強く（月あたりは補足の文字） */}
                  <p style={{ ...billedAmount, margin: 'var(--space-1) 0 0' }}><PriceText text={labels[id].price} /></p>
                  {/* Web では本人が初回特典を使えるか分からないので、「初めての方」と条件を添える（金額の真実は App Store）。 */}
                  {id === 'annual' && founding.active && (
                    <p style={{ ...planNote, margin: 'var(--space-1) 0 0' }}>{noBreak(founding.endLabel)}までに始めると <span style={chunk}>{founding.priceLabel}</span><span style={chunk}>（税込・初めての方）</span></p>
                  )}
                </div>
              ))}
            </section>

            <PlanCompare onlyPlan={(fromFree || fromGrown) && myBooks.length > 0} trial={showNative && !trial ? anyTrial : ''} example={fromFreeOcr ? TOKEN_EXAMPLE_OCR : TOKEN_EXAMPLE} guest={isGuestUser(user)} />

            {/* Web でも入手の主ボタンは画面の下に固定（ネイティブと同じ形）。 */}
            <div style={stickyFooter}>
              {isAppStoreLive ? (
                <a
                  href={storeLinkFor('web_paywall')}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ ...btnPrimary, boxSizing: 'border-box', textDecoration: 'none' }}
                >
                  App Store で入手
                </a>
              ) : (
                // 公開前は、公開後と同じ場所・形の押せない主ボタン（LP・Web 利用の案内と同じ・薄くしない）。
                <button type="button" disabled style={btnPrimaryOff}>
                  App Store で近日公開
                </button>
              )}
            </div>

            <p style={{ ...metaText, marginTop: 'var(--space-3)' }}>
              ご契約・お支払い・解約は iOS アプリ（App Store）で行います。{webRenewalSentence({ labels, foundingPrice: founding.active ? founding.price : '' })}解約してもメモは残ります。
            </p>

            <div style={{ ...linkRow, marginTop: 'var(--space-2)' }}>
              <a href={TERMS_URL} target="_blank" rel="noopener noreferrer" style={linkStyle}>利用規約</a>
              <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" style={linkStyle}>プライバシーポリシー</a>
              {/* 特商法リンクはネイティブでは反ステアリング順守のため非表示（Web のみ） */}
              <a href={SCT_URL} target="_blank" rel="noopener noreferrer" style={linkStyle}>特定商取引法に基づく表記</a>
            </div>
          </>
        )}

        {/* 「あとで」は主ボタンのまとまり（自動更新の文・規約の行）のすぐ下に、1 行だけで中央に置く（区切り線より上）。 */}
        {onClose && (
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: 'var(--space-2)' }}>
            <button type="button" onClick={closePaywall} style={{ ...linkStyle, width: '100%' }}>
              あとで
            </button>
          </div>
        )}

        {/* 脇役: メモの書き出し・アカウント切替（・Web のみサービス紹介）。
            アプリの上に重ねて開いた（× で閉じられる）ときは出さない（2026-09-29）: 機能を押して開いた画面に
            ログイン中のメール・退会まで並ぶと唐突で、閉じればアプリの設定に同じものがある。閉じられない画面（ゲート）でだけ出す。 */}
        {!onClose && (
        <div
          style={{
            marginTop: 'var(--space-8)',
            paddingTop: 'var(--space-4)',
            borderTop: '1px solid var(--separator)',
          }}
        >
          {user?.email && (
            <p style={{ ...metaText, color: 'var(--text-3)', wordBreak: 'break-all' }}>
              {user.email} でログイン中
            </p>
          )}
          <div style={{ ...linkRow, marginTop: 'var(--space-1)' }}>
            <button type="button" onClick={handleExport} disabled={exporting} style={{ ...linkStyle, opacity: 1 }}>
              {exporting ? '書き出し中…' : 'メモをダウンロード'}
            </button>
            <button
              type="button"
              onClick={async () => {
                try { await signOut(); } catch (e) { toast.error(toMessage(e, 'ログアウトできませんでした。もう一度お試しください。')); }
              }}
              style={linkStyle}
            >
              別のアカウントでログイン
            </button>
            {/* LP は価格と比較表を含むため、反ステアリング順守でネイティブでは出さない（Web のみ） */}
            {!showNative && (
              <a href="/lp" style={linkStyle}>サービス紹介を見る</a>
            )}
          </div>
          {/* 削除は取り消せない操作なので、ほかの文字ボタンと行を分け、エラー色で示す（審査 5.1.1(v)）。 */}
          <div style={{ marginTop: 'var(--space-2)', paddingTop: 'var(--space-2)', borderTop: '1px solid var(--separator)' }}>
            <div style={linkRow}>
              <button type="button" onClick={() => setSettingsOpen(true)} style={dangerLinkStyle}>
                アカウントを削除
              </button>
            </div>
          </div>
        </div>
        )}
      </div>
      {settingsOpen && (
        <Suspense fallback={null}>
          <AccountSettings onClose={() => setSettingsOpen(false)} onAfterDelete={() => setSettingsOpen(false)} focusDelete />
        </Suspense>
      )}
    </main>
  );
}
