// 🌱 Landing Page — orime（2026-10-02 作り直し → 2026-10-05 → 2026-10-11 公開している前提・新しい訴求で作り直し）
//
// 訴求の正は company/lp-axis-2026-11-15.md（2026-11-29 から芯は「読んだ本と、会話できる。今日の一行が、いつかのあなたの答えになる。」）
//   心に響いた一行から、AI が本の語り口で答える（要約ではなく、あなたのメモから・本とページを添えて）→ 成果へ。
//   「著者と話せる」とは書かない（「本の語り口で答える」「本と会話する」まで）。語り口の注記はヒーローの写真の下の 1 か所。
// 相手: 読書の成果を最大にしたい人・読書を習慣にしたい人・意識の高い社会人・大学生（立場では絞らない）。
//
// 流れ（2026-10-11）:
//   ① ヒーロー（A/B: 'illust'＝いろいろな本と会話するイラスト（LpIllust.jsx）↔ 'photo'＝1 冊の本に相談した答えの画面）
//   ② 受け身から会話へ（これまで／これから の 2 行＋実画面 4 枚の会話の流れ・LpFlow.jsx＋相談の例 3 つ）
//   ③ 続けられて、成果が見える（柱 ②〜⑤ を 1 行ずつ: 明日の一歩・集中モード・写真で共有・分野）
//   ④ メモがゼロでも、今日から（一言ずつ・取り込む・撮る・積読でも）＋入口
//   ⑤ 料金（見出しは価値の言い換え「月に本 1 冊ほどの値段で、…」・補足に月額と 1 日あたり約 ¥49・年額は 1 日あたり約 ¥35・プランで手に入るもの 3 つ）
//   → ⑥ よくある質問（5〜6 問）→ ⑦ 最後の入口。2026-10-11 オーナー「もっとシンプルに・1 画面 1 メッセージ」で文と注記を減らし、
//   開発者の名前は LP に出さない（法律のページだけ）。利用者の声は実在の声が届くまで出さない（TESTIMONIALS が空なら節ごと出ない）
//
// 入口（2026-10-11）: 既定は公開済みの形＝「無料プランで始める」（下の固定の帯・ヘッダーのボタン・PC の QR も）。
//   App Store の URL（VITE_APP_STORE_URL）があればアプリのページ（＋キャンペーン ct=・lpTrack の storeUrlFor）、
//   無いビルドでは日本の App Store での「orime」の検索（lpCopy.js の APP_STORE_SEARCH_URL）。
//   公開前の形（メールでお知らせ・公開予定の行・公開前の FAQ）は VITE_LP_PRELAUNCH=on のときだけ（LpWaitlist.jsx）。
//
// 創業メンバー価格（lib/foundingOffer.js）: VITE_FOUNDING_OFFER=on かつ VITE_FOUNDING_OFFER_END（日本時間）の前だけ、
//   ヒーローの小さな印・料金の中の帯・年額の行・FAQ を出す。終わる日を過ぎると自動で消える。「先着」「通常価格」を
//   書かない・¥9,800 と ¥12,800 の差を書かない（二重価格にしない）。期間中、7 日間無料は月額だけ。
//
// 条件で変わる文（料金の注記・FAQ）は lpCopy.js（テストあり）。見た目はアプリと同じトークン（landing.css）。
// 端末名（iPhone）は打ち出さない（Android も出す予定）。架空の数字・声・効果の言い切りは書かない。チーム・会社向けは書かない。
//
// 技術ノート:
//   - CSP は default-src 'self'。外部 JS/画像/フォントは使わない
//   - `/` のはじめての人には main.jsx がアプリ本体を読まずにこのページを出す（lib/staticRoute.js の landingAtRoot）
//   - このファイルから Supabase のクライアントを読まない（lib/trialLabel.js・lib/tokenAmounts.js など軽いものだけ）
//   - SEO: SPA のためランタイムで meta/canonical/JSON-LD を注入し、unmount で戻す（静的な og:* は index.html）
//   - CTA は <a href>（長押し・中クリック等のネイティブ挙動を尊重）

import BrandLogo from '../components/BrandLogo';
import { Fragment, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Menu, X } from 'lucide-react';
import { BUILD_LABEL } from '../lib/buildInfo';
import { SUPPORT_EMAIL } from '../lib/contact';
import { isAppStoreLive } from '../lib/appStore';
import { AI_JEV_ON } from '../lib/aiProcessors';
import { TRIAL_TOKENS, FREE_OCR_PER_MONTH } from '../lib/tokenAmounts';
import { normalizeTrialLabel } from '../lib/trialLabel';
import { readFoundingOffer, noBreak, FOUNDING_NAME, FOUNDING_PRICE_YEN } from '../lib/foundingOffer';
import Shot from './LpShot';
import LpWorld from './LpWorld';
import { LpHeroDesk, LpScenes } from './LpPhotos';
import LpFlow from './LpFlow';
import LpTalkFlow, { Me as ChatMe, Book as ChatBook } from './LpTalkFlow';
import { FeatureTiles, StartList } from './LpDiagram';
import LpWaitlist from './LpWaitlist';
import LpPartnerDiagram from './LpPartnerDiagram';
import LpIllust from './LpIllust';
import LpArt, { hasArt } from './LpArt';
import Phrases, { Sentences } from './LpPhrases';
import { buildLpCopy, storeHrefOf, HERO_TALK, BASIS, BASIS_CARD, SOCIAL, ZERO, PLAN, CONSULT_ANSWERS_NOTE, MONTHLY, ANNUAL, DEFAULT_LAUNCH_LABEL, LP_TITLE, LP_DESCRIPTION, LP_OG_DESCRIPTION, VOICE_NOTE, SAMPLE_NOTE, FEATURES, BRAND_LINE } from './lpCopy';
import qrcode from 'qrcode-generator';
import { lpTrack, lpVariant, storeUrlFor, isWidePointer } from '../lib/lpTrack';
import './landing.css';

// 🌱 ヒーローの 3D（three.js）は別チャンクで、写真を出したあとに読み込む（広い画面・マウスの端末だけ）。
const Hero3D = lazy(() => import('./Hero3D'));

// 🏷️ フッターにビルド識別子を出すのは URL に ?rev があるときだけ（訪問者には見せない）。
// 📘 note の説明書のトップ（ビルドのときに public/note-links.json から焼き込む・空なら出さない）。
const NOTE_HOME = (typeof __NOTE_LINKS__ !== 'undefined' && __NOTE_LINKS__?.home) || '';

const SHOW_BUILD = (() => {
  try { return typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('rev'); } catch { return false; }
})();

// 3D を出してよい端末か（広い画面・マウスの端末だけ・2026-10-05。データ節約モードと WebGL 非対応は写真のまま）。
function canUse3D() {
  if (typeof window === 'undefined') return false;
  if (navigator.connection?.saveData) return false;
  if (!isWidePointer()) return false;
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

// 🌱 創業メンバー価格（期間中だけ・日本時間の終わる日の翌 0 時で自動で消える）。
const OFFER = readFoundingOffer();
// 創業メンバー価格の 1 日あたり（¥9,800 ÷ 365 ≒ ¥27・2026-11-15）
const FOUNDING_PER_DAY_TEXT = `¥${Math.round(FOUNDING_PRICE_YEN / 365)}`;
// 🎁 プランの無料期間の表記（既定は正典どおり「7 日間無料」・VITE_TRIAL_NOTE で変える・'off' で出さない）。
const TRIAL_RAW = (import.meta.env.VITE_TRIAL_NOTE ?? '7 日間無料').trim();
// 2026-11-12 オーナー承認: 創業メンバーのあいだは 7 日間無料をやめる（試すのは無料プラン＝はじめの 2 か月は相談 約 5 件）。
//   「月額の 7 日間無料を使うと年額の 1 年目 ¥9,800 が使えない」罠を無くすため。App Store Connect で月額の初回特典（7 日間無料）を外すのはオーナーの作業。
const TRIAL_NOTE = TRIAL_RAW === 'off' || OFFER.active ? '' : normalizeTrialLabel(TRIAL_RAW);
// 🚀 公開前の形（メールでお知らせ・公開予定・公開前の FAQ）は VITE_LP_PRELAUNCH=on のときだけ（2026-10-11 から既定は公開済み）。
// 🧪 開発中だけ ?prelaunch=1 で公開前の形を見られる。
const PRELAUNCH = String(import.meta.env.VITE_LP_PRELAUNCH || '').trim().toLowerCase() === 'on'
  || (import.meta.env.DEV && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('prelaunch') === '1');
// 公開予定（公開前の形のときだけ出す）。
const LAUNCH_LABEL = (import.meta.env.VITE_LAUNCH_LABEL || DEFAULT_LAUNCH_LABEL).trim();
// 📛 Apple 公式の「App Store からダウンロード」バッジ（任意）。Apple のマーケティングのページから日本語版の SVG を
// そのまま（色・形を変えずに）public/lp/ に置き、その場所を VITE_APP_STORE_BADGE に入れたときだけ、公開後の
// ヒーローと最後のボタンの横に出す（高さ 40 以上・周りに高さの 1/4 の余白・Apple のガイドライン）。
const BADGE_SRC = (import.meta.env.VITE_APP_STORE_BADGE || '').trim();
// フッターの年（ビルドしたときの年・年が変わったら次の公開で直る＝直書きで古びない・2026-12-04 点検 13）
const COPY_YEAR = Math.max(2026, new Date().getFullYear());
const COPY = buildLpCopy({ offer: OFFER, trialNote: TRIAL_NOTE, prelaunch: PRELAUNCH, jev: AI_JEV_ON, launchLabel: LAUNCH_LABEL });
const { FREE_TALKS, FIRST_TALKS, PAID_TALKS, TRIAL_TALKS, MONTHLY_TEXT, ANNUAL_TEXT, PER_MONTH_TEXT, PER_DAY_TEXT, ANNUAL_PER_DAY_TEXT, SAVE, TRIAL_FIRST, TRIAL_CONSULTS, FREE_CONSULTS, FIRST_CONSULTS, PAID_CONSULTS, END } = COPY;
const LAUNCH_LINE = `${LAUNCH_LABEL}に、App Store で公開予定です。`;
// ボタンの文言（2026-10-02 オーナー承認）: アプリは無料プラン（ずっと無料）で使える（押すと App Store）。
// 狭い幅・最大の文字で割れても「無料プランで／始める」になるよう、2 つの塊に包む（.lp-btn は keep-all）。
//   .lp-btn は inline-flex なので、外側を 1 つの span にして 2 つの塊を同じ行の中に置く（2 列に割れていた・2026-10-11 ui-critic）。
const CTA_LABEL = <span className="lp-btn-label"><span className="lp-nb">無料プランで</span><wbr /><span className="lp-nb">始める</span></span>;
// ヒーロー（会話の型）の主ボタン＝使ったあとの体験（2026-11-23 オーナーの見直し）。無料のことはすぐ下の 1 行。
const HERO_TALK_CTA = <span className="lp-btn-label">{HERO_TALK.cta.map((t, i) => <Fragment key={t}>{i > 0 && <wbr />}<span className="lp-nb">{t}</span></Fragment>)}</span>;
// 2026-11-23 LP の仕上げ: 主ボタン（ヒーロー・下の固定の帯・料金・最後）は同じ名前＝「読んだ本と話してみる」。ヘッダーは行き先が分かる「App Store で入手」。
const MAIN_CTA = HERO_TALK_CTA;
const HEADER_CTA_LABEL = <span className="lp-btn-label"><span className="lp-nb">App Store で</span><wbr /><span className="lp-nb">入手</span></span>;
// 料金の欄のボタン（有料のカードのすぐ下・2026-10-12）。押す先は同じ App Store（無料期間はアプリの中で始める）。
// 期間中（創業メンバー価格）の有料のボタン: 7 日間無料は月額だけなので、ボタンでは言わない（ui-critic 2026-11-11）

// 🗣 お客様の声。実在ユーザーの許可を得た本物の声だけを入れる（捏造・盛りは絶対 NG・本物が届くまで出さない）。
// 形式: { quote, who: '30代・営業', how: '部下との 1on1 の前に相談している' }。空なら節ごと出ない。
const TESTIMONIALS = [];

// 🎞 イラストの型のヒーローに重ねる端末: 実際の画面 3 枚（メモ → 相談相手を選ぶ → 本の語り口の答え）を
//   1 回だけ順に切り替えて、最後の答えの画面で止まる（2026-10-12 ui-critic「会話が動いて見える瞬間」）。
//   動きを減らす設定では、最初から答えの画面だけ。画面はどれも npm run lp:shots の実際のアプリ。
const HERO_MINI = [
  { name: 'flow-step', alt: '答えの最後の「明日からできる一歩」と「行動に追加」' },
  { name: 'flow-talk', alt: '相談相手を選ぶ画面「誰に相談しますか？」' },
  { name: 'hero', alt: '相談の画面。『嫌われる勇気』の 1 冊に相談し、その本の考え方で答えが返ってきている' },
];
// 「画面は見本です。」と語り口の注記は LP でここ 1 か所＝ヒーローの画面のすぐ下（イラストの型も重ねた端末で答えを見せるので・2026-10-12）
function HeroNote() {
  // 2026-10-12 オーナー「無駄な補足」: ヒーローは「画面は見本です。…」だけ（語り口の注記は画面の中の「（本の語り口で・AI）」と、最初から開いているよくある質問の 1 問目）。
  return <figcaption className="lp-wbr lp-hero-note">{SAMPLE_NOTE.split(/(?<=。)/).map((t) => <span key={t}>{t}</span>)}</figcaption>;
}

function HeroMini() {
  const [still] = useState(() => {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches || new URLSearchParams(window.location.search).get('motion') === 'static'; } catch { return true; }
  });
  const [i, setI] = useState(still ? HERO_MINI.length - 1 : 0);
  useEffect(() => {
    if (still || i >= HERO_MINI.length - 1) return undefined;
    const t = window.setTimeout(() => setI((n) => n + 1), i === 0 ? 2200 : 2600);
    return () => window.clearTimeout(t);
  }, [i, still]);
  return (
    <div className="lp-hero-mini" aria-live="off">
      {HERO_MINI.map((m, k) => (
        <div key={m.name} className={`lp-hero-mini-frame${k === i ? ' is-on' : ''}`}>
          <Shot name={m.name} eager={k === HERO_MINI.length - 1} hidden={k !== HERO_MINI.length - 1} alt={m.alt} className="lp-shot" sizes="(min-width: 768px) 220px, 46vw" />
        </div>
      ))}
    </div>
  );
}




// ③ の下の安心の 4 つ。学習＝各社の API 規約／同意＝ensureAiConsent（はじめて AI を使う操作のとき）／
// 書き出し＝設定の CSV（lib/exportData.js）・退会のお申し込みで消去／写真で共有＝端末の中で描く（サーバーに送らない）。
// 🧭 ページ内の案内（2026-10-13 オーナー「ハンバーガーメニュー等を適宜」）。広い画面はヘッダーに文字のリンク、
//   スマホは 3 本線のボタン（ハンバーガーメニュー）で開く。行き先はページの中の見出し。
const NAV_ITEMS = [
  { href: '#lp-grow', label: '相談の見本' },
  { href: '#lp-pillars', label: 'できること' },
  { href: '#lp-pricing', label: '料金' },
  { href: '#lp-faq', label: 'よくある質問' },
];

function MobileMenu() {
  const [open, setOpen] = useState(false);
  const btnRef = useRef(null);
  const panelRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    panelRef.current?.querySelector('a')?.focus();
    // 開いている間は後ろのページを動かさない（幕を敷いて止める・2026-10-13 ui-critic）
    const html = document.documentElement;
    const prevOverflow = html.style.overflow;
    html.style.overflow = 'hidden';
    const onKey = (e) => {
      if (e.key === 'Escape') { setOpen(false); btnRef.current?.focus(); return; }
      // Tab はメニューの中（× のボタンと 4 つの行）だけを回る
      if (e.key !== 'Tab') return;
      const items = [btnRef.current, ...(panelRef.current?.querySelectorAll('a') || [])].filter(Boolean);
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    const onDown = (e) => {
      if (panelRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const mq = window.matchMedia('(min-width: 768px)');
    const onWide = () => { if (mq.matches) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    mq.addEventListener?.('change', onWide);
    return () => {
      html.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
      mq.removeEventListener?.('change', onWide);
    };
  }, [open]);
  return (
    <div className="lp-menu">
      <button
        ref={btnRef}
        type="button"
        className="lp-menu-btn"
        aria-expanded={open}
        aria-controls="lp-menu-panel"
        aria-label={open ? 'メニューを閉じる' : 'メニューを開く'}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <X size="1.4em" aria-hidden="true" /> : <Menu size="1.4em" aria-hidden="true" />}
      </button>
      {open && <div className="lp-menu-scrim" aria-hidden="true" />}
      {open && (
        <nav id="lp-menu-panel" ref={panelRef} className="lp-menu-panel" aria-label="ページの中の案内">
          <ul>
            {NAV_ITEMS.map((n) => (
              <li key={n.href}><a href={n.href} onClick={() => setOpen(false)}>{n.label}</a></li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}

// 🎠 横にスワイプする列（カルーセル）の今の枚（スマホだけ・下の点）。
function useSnapIndex(ref, count) {
  const [at, setAt] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const onScroll = () => {
      const first = el.firstElementChild;
      const second = first?.nextElementSibling;
      // 1 枚ぶんの送り＝カードの幅＋カードの間
      const step = first && second ? second.getBoundingClientRect().left - first.getBoundingClientRect().left : (first?.getBoundingClientRect().width || 1);
      setAt(Math.max(0, Math.min(count - 1, Math.round(el.scrollLeft / (step || 1)))));
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [ref, count]);
  return at;
}

const setMeta = (name, content, attr = 'name') => {
  let el = document.querySelector(`meta[${attr}="${name}"]`);
  let created = false;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, name);
    document.head.appendChild(el);
    created = true;
  }
  const prev = created ? null : el.getAttribute('content');
  el.setAttribute('content', content);
  return { el, created, prev };
};

// 文書の頭（index.html と同じ言葉・lpCopy.js の LP_TITLE など・テストが一致を確かめる）。
const TITLE = LP_TITLE;
const DESCRIPTION = LP_DESCRIPTION;
const OG_DESCRIPTION = LP_OG_DESCRIPTION;

// 📱 App Store へ。loc = 押した場所（header / sticky / hero / start / pricing / final / qr）。
// URL（VITE_APP_STORE_URL）が無いビルドでは、日本の App Store での「orime」の検索へ（lpCopy.js）。
const storeHref = (loc) => storeHrefOf({ live: isAppStoreLive, url: storeUrlFor(loc) });

function StoreCta({ className, children, tabIndex, hidden = false, loc = 'other' }) {
  return (
    <a href={storeHref(loc)} className={className} tabIndex={tabIndex} aria-hidden={hidden || undefined} onClick={() => lpTrack('cta_click', { loc })}>
      {children}
    </a>
  );
}

// 📷 PC で見ている人向けの QR コード（スマホのカメラで読んで App Store へ）。広い画面だけ（CSS で出し分け）。
function StoreQr() {
  const qr = qrcode(0, 'M');
  qr.addData(storeHref('qr'));
  qr.make();
  const n = qr.getModuleCount();
  const cells = [];
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) if (qr.isDark(r, c)) cells.push(`M${c} ${r}h1v1h-1z`);
  }
  return (
    <div className="lp-qr">
      {/* 読み取りやすいよう、明暗どちらでも白地に黒（QR の色だけはトークンにしない） */}
      <svg viewBox={`-2 -2 ${n + 4} ${n + 4}`} width="88" height="88" role="img" aria-label="App Store のページを開く QR コード" shapeRendering="crispEdges">
        <rect x="-2" y="-2" width={n + 4} height={n + 4} fill="#fff" />
        <path d={cells.join('')} fill="#000" />
      </svg>
      <p>スマホのカメラで<br />読み取って入手</p>
    </div>
  );
}

// 入口: 既定は「無料プランで始める」（＋QR・公式バッジ）、公開前の形のときだけ「公開の日にメールで知らせる」。
function Entry({ loc, wl, qr = false, badge = false, launch = false, center = false, label = CTA_LABEL }) {
  if (PRELAUNCH) {
    return <LpWaitlist loc={loc} done={wl.done} onDone={wl.markDone} launch={launch ? LAUNCH_LINE : ''} center={center} />;
  }
  return (
    <div className="lp-cta-row">
      <StoreCta className="lp-btn lp-btn-large" loc={loc}>{label}</StoreCta>
      {badge && BADGE_SRC && (
        <a className="lp-badge" href={storeHref(`${loc}_badge`)} onClick={() => lpTrack('cta_click', { loc: `${loc}_badge` })}>
          <img src={BADGE_SRC} alt="App Store からダウンロード" height="40" />
        </a>
      )}
      {qr && <StoreQr />}
    </div>
  );
}

// 節の中の 3〜4 項目（見出し＋本文・上に線）。印を付けるときは check。

export default function Landing() {
  const heroCtaRef = useRef(null);
  const [showSticky, setShowSticky] = useState(false);
  const [stickyYield, setStickyYield] = useState(false); // 画面写真の説明が固定ボタンの裏にある間だけ下げる
  // ヒーローのボタンが見えている間は、ヘッダーのボタン（広い画面）を隠す＝主ボタンを 2 つ並べない。
  // 公開のお知らせ: 1 か所で送ったら、ほかの入口も「お知らせします」にする。
  const [wlDone, setWlDone] = useState(false);
  const wl = { done: wlDone, markDone: useCallback(() => setWlDone(true), []) };
  // ヒーローの表示方式（2026-10-11〜）: 'illust'＝いろいろな本と会話するイラスト ↔ 'photo'＝1 冊に相談した答えの実際の画面
  // （'3d' は ?hero=3d のときだけ・lib/lpTrack.js の lpVariant）。イラストのときは注記を画面のある「読んで、終わりにしない。」の節に任せる。
  const [heroVariant] = useState(() => lpVariant());
  // 会話の形（talk）と、その絵を机の写真にした形（desk・2026-12-04）は、ヒーローの絵のほかは同じ
  const heroTalk = heroVariant === 'talk' || heroVariant === 'desk';
  // 写真で共有の柱がイラストに替わったら、「共有の画像は見本の写真で…」の注記は出さない。
  const shareArt = hasArt('illust-share');
  // ビフォーアフターの絵があれば、カードの簡単な図は出さない（絵と同じことを 2 回言わない）。
  const heroStageRef = useRef(null);
  const heroImgRef = useRef(null);
  // 3D に振り分けた・3D を出せる端末では、最初から 3D の余白を取っておく（あとから余白が足されて見出しが跳ねない・CLS）。
  const [slot3D] = useState(() => lpVariant() === '3d' && canUse3D());
  const [want3D, setWant3D] = useState(false);
  const [ready3D, setReady3D] = useState(false);
  const on3DReady = useCallback(() => { setReady3D(true); lpTrack('hero_3d', { ok: true }); }, []);
  const on3DLost = useCallback(() => { setReady3D(false); setWant3D(false); }, []);

  // 写真（LCP）を出し終えてから 3D を読み込む。A/B で「写真」に振り分けた人・スマホには出さない。
  useEffect(() => {
    if (lpVariant() !== '3d') return undefined;
    if (!slot3D) { lpTrack('hero_3d', { ok: false }); return undefined; }
    const kick = () => setWant3D(true);
    const id = 'requestIdleCallback' in window ? window.requestIdleCallback(kick, { timeout: 1500 }) : window.setTimeout(kick, 600);
    return () => ('cancelIdleCallback' in window ? window.cancelIdleCallback(id) : window.clearTimeout(id));
  }, [slot3D]);

  useEffect(() => {
    const prevTitle = document.title;
    document.title = TITLE;
    const metas = [
      setMeta('description', DESCRIPTION),
      setMeta('og:title', TITLE, 'property'),
      setMeta('og:description', OG_DESCRIPTION, 'property'),
      setMeta('og:type', 'website', 'property'),
    ];

    // canonical（LP は /lp でも表示されるため、正規 URL をルートに寄せる）
    const canonical = document.createElement('link');
    canonical.rel = 'canonical';
    canonical.href = `${window.location.origin}/`;
    document.head.appendChild(canonical);

    const ld = document.createElement('script');
    ld.type = 'application/ld+json';
    ld.textContent = JSON.stringify([
      {
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: 'orime',
        operatingSystem: 'iOS',
        // ストアの第 1 カテゴリ（仕事効率化）に近いもの
        applicationCategory: 'BusinessApplication',
        description: '読んだ本と会話できる読書メモアプリ。気になった一行をメモしておくと、迷ったときに AI が、あなたのメモをもとに、その本の考え方で答えます。',
        offers: [
          { '@type': 'Offer', name: '無料プラン', price: '0', priceCurrency: 'JPY' },
          { '@type': 'Offer', name: '月額プラン', price: String(MONTHLY), priceCurrency: 'JPY' },
          { '@type': 'Offer', name: '年額プラン', price: String(ANNUAL), priceCurrency: 'JPY' },
        ],
        url: `${window.location.origin}/`,
        // 📘 note の説明書（AI の回答エンジンが orime の説明の出典として結びつけられるように・2026-11-25）
        ...(NOTE_HOME ? { sameAs: [NOTE_HOME] } : {}),
      },
      {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        // 期間もの（創業メンバー価格）・公開前だけの問いは入れない。見えない印は外してある（lpCopy.js の faqLd）
        mainEntity: COPY.faqLd.map((f) => ({
          '@type': 'Question',
          name: f.q,
          acceptedAnswer: { '@type': 'Answer', text: f.a },
        })),
      },
    ]);
    document.head.appendChild(ld);

    // メイン App の overflow:hidden + 100dvh が LP に効いてしまうので解除。
    const root = document.getElementById('root');
    document.documentElement.classList.add('lp-active');
    document.body.classList.add('lp-active');
    if (root) root.classList.add('lp-active');
    const prev = {
      htmlOverflow: document.documentElement.style.overflow,
      htmlHeight: document.documentElement.style.height,
      bodyOverflow: document.body.style.overflow,
      bodyHeight: document.body.style.height,
      rootOverflow: root?.style.overflow ?? '',
      rootHeight: root?.style.height ?? '',
      rootDisplay: root?.style.display ?? '',
    };
    document.documentElement.style.overflow = 'auto';
    document.documentElement.style.height = 'auto';
    document.body.style.overflow = 'auto';
    document.body.style.height = 'auto';
    if (root) {
      root.style.overflow = 'visible';
      root.style.height = 'auto';
      root.style.display = 'block';
    }

    // 画像が画面に入ったら、奥から手前へ起き上がる（ヒーローの 3D とそろえた動き）。
    // 節が画面に入ったら 1 回だけ記録する（どの節まで読まれたか・data-lp-sec）。
    let revealIo = null;
    let secIo = null;
    const cleanups = [];
    if (typeof IntersectionObserver !== 'undefined') {
      // ビルドのときに書き出した LP（lp.html）では、引用はもう見えているので、隠してから出し直す動きはしない（2026-11-29）。
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches && !window.__orimeLpPrerendered) {
        document.querySelector('.lp-root')?.classList.add('lp-motion');
        revealIo = new IntersectionObserver((entries) => {
          entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-in'); revealIo.unobserve(e.target); } });
        }, { threshold: 0.2 });
        document.querySelectorAll('.lp-reveal').forEach((el) => revealIo.observe(el));
      }
      // 2026-12-04 オーナー「リッチに・動きなどつけていいよ」: 見出しの文字は動かさず、画面写真・写真・カードだけが
      //   画面に入ったときに 1 回だけ下から立ち上がる（並ぶものは順に）。ビルドで書き出した LP でも、最初は画面の外にある物だけを隠すので、
      //   見えている物が消えて出直すことはない。動きを減らす設定では何もしない。
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const RISE = ['.lp-flow-sec .lp-gallery-shot', '.lp-world-basis', '.lp-world-final', '.lp-social-shots > li', '.lp-final .lp-cta-block'];
        // 料金と「ほかにできること」は動かさない（読んで比べる所・2026-12-04 ui-critic）
        const LIST = ['.lp-basis-card ul', '.lp-chat', '.lp-scenes'];
        const fold = window.innerHeight * 0.92;
        const animIo = new IntersectionObserver((entries) => {
          entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.remove('is-wait'); animIo.unobserve(e.target); } });
        }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
        const arm = (el, kind) => {
          const rect = el.getBoundingClientRect();
          if (rect.top < fold) return; // いま見えている物は動かさない
          if (rect.left >= window.innerWidth) return; // 横送りの列の画面の外の 1 枚は、指で送ったときに空白に見えないよう動かさない
          el.dataset.anim = kind;
          if (kind === 'list') [...el.children].forEach((c, i) => c.style.setProperty('--lp-i', String(Math.min(i, 6))));
          el.classList.add('is-wait');
          animIo.observe(el);
        };
        RISE.forEach((q) => document.querySelectorAll(q).forEach((el) => arm(el, 'rise')));
        LIST.forEach((q) => document.querySelectorAll(q).forEach((el) => arm(el, 'list')));
        cleanups.push(() => animIo.disconnect());
        // 広い画面のマウスだけ: ヒーローの端末がポインタの方へ少し傾く（最大 4 度・ゆっくり追う）
        const stage = document.querySelector('.lp-hero-stage:not(.is-3d-slot) .lp-shot, .lp-hero-art .lp-illust, .lp-hero-desk-shot');
        const hero = document.querySelector('.lp-hero');
        if (stage && hero && window.matchMedia('(hover: hover) and (pointer: fine) and (min-width: 1100px)').matches) {
          let raf = 0;
          const onMove = (ev) => {
            const r = hero.getBoundingClientRect();
            const x = (ev.clientX - r.left) / r.width - 0.5;
            const y = (ev.clientY - r.top) / r.height - 0.5;
            cancelAnimationFrame(raf);
            raf = requestAnimationFrame(() => { stage.style.setProperty('--lp-ry', `${(x * 8).toFixed(2)}deg`); stage.style.setProperty('--lp-rx', `${(-y * 6).toFixed(2)}deg`); });
          };
          const onLeave = () => { stage.style.setProperty('--lp-ry', '0deg'); stage.style.setProperty('--lp-rx', '0deg'); };
          hero.addEventListener('pointermove', onMove, { passive: true });
          hero.addEventListener('pointerleave', onLeave);
          cleanups.push(() => { cancelAnimationFrame(raf); hero.removeEventListener('pointermove', onMove); hero.removeEventListener('pointerleave', onLeave); });
        }
      }
      secIo = new IntersectionObserver((entries) => {
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          lpTrack('section_view', { s: e.target.dataset.lpSec });
          secIo.unobserve(e.target);
        });
      }, { threshold: 0.4 });
      document.querySelectorAll('[data-lp-sec]').forEach((el) => secIo.observe(el));
    }

    // Vercel Web Analytics（閲覧数・参照元・端末。Cookie なし）。LP でだけ・開発中は出さない。
    //   Vercel のプロジェクトで Web Analytics を有効にしたときだけ VITE_VERCEL_ANALYTICS=on を入れる（2026-11-29）。
    //   無効のまま読むと /_vercel/insights/script.js が毎回 404 になり、何も記録されないまま通信とエラーだけが残っていた。
    if (!import.meta.env.DEV && String(import.meta.env.VITE_VERCEL_ANALYTICS || '').trim() === 'on') {
      import('@vercel/analytics').then((m) => m.inject({ mode: 'production' })).catch(() => { /* 無くても LP は動く */ });
    }
    // 記録: 表示 1 回（創業メンバー価格を出しているか・公開済みか）と、読み進めた深さ（25/50/75/100%）。
    lpTrack('lp_view', { offer: OFFER.active, live: isAppStoreLive, pre: PRELAUNCH });
    const depthSent = new Set();
    // 下部の固定ボタン（公開前の形では出さない・スマホのみ）は、ヒーローのボタンが画面から外れたときだけ出す。
    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const pct = max > 0 ? (window.scrollY / max) * 100 : 100;
      [25, 50, 75, 100].forEach((d) => {
        if (pct >= d - 1 && !depthSent.has(d)) { depthSent.add(d); lpTrack('scroll_depth', { pct: d }); }
      });
      if (PRELAUNCH) return;
      const el = heroCtaRef.current;
      const vh = window.innerHeight;
      // 広い画面ではヘッダーが上に付いたままなので、その下から見えている範囲で数える。
      const top = Math.max(0, document.querySelector('.lp-header')?.getBoundingClientRect().bottom || 0);
      // 本文の中の同じボタン（初日から・料金・最後）が見えている間は、固定ボタン・ヘッダーのボタンを出さない。
      // 料金の節を読んでいる間も出さない（値段を比べている最中に下へ付いてくるボタンが邪魔・2026-11-21 LP の見直し）。
      const pricing = document.querySelector('[data-lp-sec="pricing"]')?.getBoundingClientRect();
      const inPricing = !!pricing && pricing.bottom > top && pricing.top < vh;
      const inlineCtaVisible = inPricing || Array.from(document.querySelectorAll('.lp-btn')).some((b) => {
        if (b.closest('.lp-sticky, .lp-header') || el?.contains(b)) return false;
        const r = b.getBoundingClientRect();
        return r.bottom > top && r.top < vh;
      });
      setShowSticky(!inlineCtaVisible && (el ? el.getBoundingClientRect().bottom < 0 : window.scrollY > 480));
      // 画面写真の説明（figcaption）が下の固定ボタンの裏に入っている間は、固定ボタンだけ下げる（2026-11-22 ui-critic「説明を隠している」）。
      const sticky = document.querySelector('.lp-sticky');
      const barTop = vh - (sticky?.offsetHeight || 0);
      // 会話の見本の中のメモの出典（.lp-chat-memo）は除く（一番説得したい場面で帯が消えていた・2026-11-23 ui-critic）
      setStickyYield(Array.from(document.querySelectorAll('.lp-root figcaption:not(.lp-chat-memo figcaption)')).some((c) => {
        const r = c.getBoundingClientRect();
        return r.height > 0 && r.bottom > barTop && r.top < vh;
      }));
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      document.title = prevTitle;
      metas.forEach(({ el, created, prev: prevContent }) => {
        if (created) el.parentElement?.removeChild(el);
        else if (prevContent != null) el.setAttribute('content', prevContent);
      });
      canonical.parentElement?.removeChild(canonical);
      ld.parentElement?.removeChild(ld);
      window.removeEventListener('scroll', onScroll);
      revealIo?.disconnect();
      secIo?.disconnect();
      cleanups.forEach((f) => f());
      document.documentElement.classList.remove('lp-active');
      document.body.classList.remove('lp-active');
      if (root) root.classList.remove('lp-active');
      document.documentElement.style.overflow = prev.htmlOverflow;
      document.documentElement.style.height = prev.htmlHeight;
      document.body.style.overflow = prev.bodyOverflow;
      document.body.style.height = prev.bodyHeight;
      if (root) {
        root.style.overflow = prev.rootOverflow;
        root.style.height = prev.rootHeight;
        root.style.display = prev.rootDisplay;
      }
    };
  }, []);

  const footerLink = (to) => () => lpTrack('footer_link', { to });

  return (
    <div className="lp-root">
      <a className="lp-skip" href="#lp-main">本文へスキップ</a>

      <header className="lp-header">
        <div className="lp-wrap lp-header-inner">
          <a href="/" className="lp-brand" aria-label="orime トップ">
            <BrandLogo kind="lockup" height={26} alt="" />
          </a>
          <nav className="lp-header-nav" aria-label="ヘッダー">
            {/* 広い画面だけ: ページの中の案内（スマホは右の 3 本線のボタンから） */}
            <ul className="lp-header-links">
              {NAV_ITEMS.map((n) => (
                <li key={n.href}><a href={n.href}>{n.label}</a></li>
              ))}
            </ul>
            {!PRELAUNCH && (
              <StoreCta
                className="lp-btn lp-btn-small lp-btn-ghost lp-header-cta"
                loc="header"
              >
                {HEADER_CTA_LABEL}
              </StoreCta>
            )}
            {/* 「ログイン」は置かない（2026-10-11 オーナー「アプリでしか使わない想定なので、App Store へ流すボタンに」）。
                管理者は /?auth=signin を直接開く。右上は「無料プランで始める」1 つ（広い画面・ヒーローのボタンが外れてから）。 */}
          </nav>
          <MobileMenu />
        </div>
      </header>

      {/* 下の固定の帯（公開前の形では出さない・2026-10-05） */}
      {!PRELAUNCH && (
        <div className={`lp-sticky${showSticky && !stickyYield ? ' is-visible' : ''}`} aria-hidden={showSticky && !stickyYield ? undefined : 'true'}>
          <StoreCta className="lp-btn" loc="sticky" tabIndex={showSticky && !stickyYield ? undefined : -1}>{MAIN_CTA}</StoreCta>
        </div>
      )}

      <main id="lp-main">
        {/* ============ ① ヒーロー ============ */}
        <section className="lp-hero">
          <div className={`lp-wrap lp-hero-grid${heroTalk ? ' is-talk' : ''}`}>
            <div className="lp-hero-text">
              {/* 会話そのもののヒーロー（?hero=talk・2026-11-11）は見出しを約束の形に。ほかは 2026-10-17 指示書の見出しのまま */}
              <h1 className="lp-h1">
                {HERO_TALK.h1.map((t) => <span key={t}>{t}</span>)}
              </h1>
              {/* 2026-10-17 指示書（見出しは同日オーナー裁定で「会話しよう。」のまま）: 補足は体験が思い浮かぶ 2 行（残す → 相談する） */}
              <p className="lp-lead lp-lead-lines lp-wbr">
                {/* 2026-11-29 オーナー「全体統一」: どの形のヒーローも同じ 2 行（読んだ本と、会話できる。／今日の一行が、…） */}
                {HERO_TALK.lead.map((t) => <span key={t}>{t.split(/(?<=[」。、])/).map((c) => <span key={c} className="lp-nb">{c}</span>)}</span>)}
              </p>
              <div className="lp-cta-block" ref={heroCtaRef}>
                {/* QR は最後の案内だけ（ヒーローの主ボタンの横の黒い四角がいちばん重く見えた・2026-10-16 ui-critic） */}
                <Entry loc="hero" wl={wl} badge launch label={MAIN_CTA} />
                {heroTalk && !PRELAUNCH && <p className="lp-cta-note">{HERO_TALK.ctaNote}</p>}
                <div className="lp-hero-links">
                  <a className="lp-textlink" href="#lp-grow" onClick={() => lpTrack('hero_secondary', {})}>
                    <span>相談の見本を見る</span><ChevronDown size="1.1em" aria-hidden="true" />
                  </a>
                </div>
                {/* 2026-11-12 読み手テスト「対応端末と初日の価値が見えない」「創業メンバー価格が分からない」: リンクをやめ、事実を 1 行に */}
              </div>
            </div>
            {heroVariant === 'desk' ? (
              /* 2026-12-04 オーナーの写真（窓ぎわの机・AI で作成）の右の空いた机に、本物の相談の画面を立てる。写真と注記は LpHeroDesk */
              <LpHeroDesk />
            ) : heroVariant === 'talk' ? (
              /* 2026-11-11 オーナー「最初はイラストや図などでわかりやすくインパクトを」「（会話の実物は）不要かな」: オーナーのイラストだけ。
                 スマホでは見出しのすぐ下・広い画面では右の列。注記（画面は実際のものです。…）は会話の流れの下へ */
              <div className="lp-hero-art"><LpIllust force /></div>
            ) : heroVariant === 'illust' ? (
              <figure className="lp-hero-shot lp-hero-illust">
                <LpIllust />
                {/* イラストの右下に、実際の相談の画面を少し重ねる（イラストの型でも最初の画面で製品が見える・2026-10-12） */}
                <HeroMini />
                <HeroNote />
              </figure>
            ) : (
            <figure className="lp-hero-shot">
              {/* 画面の答えのもとになったメモ（実際の画面の「根拠を見る」と同じ一節・『嫌われる勇気』p.40）。
                  「残した一行 → 本の答え」を 1 枚で見せる（2026-10-17 指示書「本・引用・会話を中心に」） */}
              <div className="lp-hero-quote">
                <p className="lp-hero-quote-meta"><span>『考え方』に残したメモ</span><span>3 週間前</span></p>
                <p className="lp-hero-quote-text">人生と仕事の結果は「考え方×熱意×能力」で決まる。</p>
              </div>
              <div className={`lp-hero-stage${slot3D ? ' is-3d-slot' : ''}${ready3D ? ' is-3d' : ''}`} ref={heroStageRef}>
                <Shot
                  name="hero"
                  eager
                  imgRef={heroImgRef}
                  alt="相談の画面。「まだ読んでいない本から、今の悩みに合う本は？」と送ると、あなたの本棚からの答え「あなたの積読にある『嫌われる勇気』は、夜のダラダラや中途半端さを乗り越えるための心理的な土台を作る本になりそうです」と、根拠になった『考え方』の 3 週間前のメモ、「あなたに聞きたいこと」の問いが返っている"
                />
                {want3D && (
                  <Suspense fallback={null}>
                    <Hero3D stageRef={heroStageRef} imgRef={heroImgRef} onReady={on3DReady} onLost={on3DLost} />
                  </Suspense>
                )}
              </div>
              <HeroNote />
            </figure>
            )}
          </div>
        </section>

        {/* ============ ② 使い方は 3 つ（2026-11-11 オーナー「初めての読み手でもすぐに理解できる構成に」: 読む順＝何ができる（ヒーロー）→ どう使う（ここ）→ 誰に聞ける → なぜ残る → ほかに → 値段） ============ */}
        <section className={`lp-sec lp-flow-sec${heroTalk ? ' is-talk' : ''}`} aria-labelledby="lp-grow" data-lp-sec="flow">
          <div className="lp-wrap">
            <div className="lp-narrow lp-sec-head">
              {/* 2026-11-23 LP の仕上げ: ヒーローのすぐ下に会話の見本を 1 本だけ（前は「たとえば、こんな相談。」と 2 本続いていた・4 段の図は会話と同じ流れなのでやめた） */}
              <h2 className="lp-h2" id="lp-grow">{heroTalk ? 'たとえば、こんな相談。' : <><span>使い方は、</span><span>3 つだけ。</span></>}</h2>
            </div>
            {/* 2026-11-11 オーナー「スマホ画面を再現しなくてもいい」: 画面写真 3 枚（LpFlow）の代わりに、実際の相談を会話として組む */}
            {heroTalk ? <LpTalkFlow /> : <LpFlow onEvent={lpTrack} note={false} />}
          </div>
        </section>

        {/* ============ 使う場面（2026-12-04 オーナーの写真 3 枚・会話の見本の地（面）と答えのもと（暗い地）の間＝帯の交互を崩さない） ============ */}
        <section className="lp-sec lp-scenes-sec" aria-labelledby="lp-scenes" data-lp-sec="scenes">
          <div className="lp-wrap">
            <div className="lp-narrow lp-sec-head">
              <h2 className="lp-h2" id="lp-scenes"><span>読んだ本を、</span><span>毎日の仕事に。</span></h2>
            </div>
            <LpScenes />
          </div>
        </section>

        {/* ============ 答えのもとは、あなたのメモ（2026-11-23 LP の仕上げ: 訴求の軸の 2 文目。忘却曲線・研究の名前・読書の輪の図はやめた＝効果をほのめかさない） ============ */}
        <section className="lp-sec lp-basis-sec" aria-labelledby="lp-basis" data-lp-sec="basis">
          <div className="lp-wrap">
            <div className="lp-narrow lp-sec-head">
              <h2 className="lp-h2" id="lp-basis">{BASIS.h2.map((t) => <span key={t}>{t}</span>)}</h2>
              <p className="lp-lead lp-sec-lead lp-lines lp-wbr">{BASIS.lead.map((t) => <span key={t}><Phrases phrase>{t}</Phrases></span>)}</p>
            </div>
            {/* 2026-11-29 プレビューの 4 枚目と同じ: 開いた本の写真の上に「根拠を見る」（カードは HTML＝明暗と文字の大きさに追従）。スマホは説明の下・広い画面は右の列 */}
            <LpWorld name="basis" ratio={[1024, 880]} className="lp-world-basis" sizes="(min-width: 1024px) 420px, (min-width: 768px) 600px, 100vw">
              <figcaption className="lp-basis-card">
                <p className="lp-basis-card-title">{BASIS_CARD.label}</p>
                <ul>
                  {BASIS_CARD.memos.map((m) => (
                    <li key={m.from}><span className="lp-basis-card-from">{m.from}</span><span className="lp-basis-card-text lp-wbr"><Phrases phrase>{m.text}</Phrases></span></li>
                  ))}
                </ul>
              </figcaption>
            </LpWorld>
            <div className="lp-narrow lp-partner">
              <h3 className="lp-partner-h">{BASIS.modesTitle}</h3>
              <LpPartnerDiagram />
            </div>
            <p className="lp-narrow lp-basis-recall lp-wbr"><Phrases phrase>{BASIS.recall}</Phrases></p>
          </div>
        </section>

        {/* ============ メモがゼロでも、今日から（2026-11-23 LP の仕上げ: 初めて来た人は全員メモ 0 件） ============ */}
        <section className="lp-sec lp-band lp-zero-sec" aria-labelledby="lp-zero" data-lp-sec="zero">
          <div className="lp-wrap">
            <div className="lp-narrow lp-sec-head">
              <h2 className="lp-h2" id="lp-zero">{ZERO.h2.map((t) => <span key={t}>{t}</span>)}</h2>
            </div>
            <StartList items={ZERO.items} />
          </div>
        </section>

        {/* ============ 薦めたい本は、リンク 1 つで。（2026-11-23 オーナー「本棚のシェアやフォローは拡散の重要な要素・LP に必ず入れる」）
             画面は公開のページそのもの（api/_profilePage.js を見本の人の本で描いた・scripts/lp-social-shots.mjs） ============ */}
        <section className="lp-sec lp-social-sec" aria-labelledby="lp-social" data-lp-sec="social">
          <div className="lp-wrap">
            <div className="lp-narrow lp-sec-head">
              {SOCIAL.soon && <p className="lp-soon">{SOCIAL.soon}</p>}
              <h2 className="lp-h2" id="lp-social">{SOCIAL.h2.map((t) => <span key={t}>{t}</span>)}</h2>
              <p className="lp-lead lp-sec-lead lp-lines lp-wbr">{SOCIAL.lead.map((t) => <span key={t}><Phrases phrase>{t}</Phrases></span>)}</p>
            </div>
            <div className="lp-social-body">
              <ul className="lp-social-shots">
                {SOCIAL.shots.map((s) => (
                  <li key={s.name}>
                    {/* スマホの横送りだけ札の上に題（768 以上は右の一覧と同じなので CSS で隠す） */}
                    <p className="lp-social-cap">{s.caption}</p>
                    <Shot name={s.name} alt={s.alt} ratio={[320, s.h]} className="lp-web-shot" sizes="(min-width: 768px) 320px, 80vw" hiDpi />
                  </li>
                ))}
              </ul>
              <div className="lp-social-text">
                <StartList items={SOCIAL.items} />
              </div>
            </div>
          </div>
        </section>

        {/* ============ ほかにできること（2026-11-12 オーナー「わかりにくすぎる・実際の画面を使わずに抽象化」: 6 つを線の絵＋題＋1 行の同じ形で） ============ */}
        <section className="lp-sec lp-band lp-more-sec" id="lp-pillars" aria-labelledby="lp-more" data-lp-sec="more">
          <div className="lp-wrap">
            <div className="lp-narrow lp-sec-head">
              <h2 className="lp-h2" id="lp-more">ほかにできること</h2>
            </div>
            <FeatureTiles items={FEATURES} />
            {/* 印「有料プラン」と料金のカードの名前をつなぐ（SPEC 2026-11-12・ui-critic 2026-11-23） */}
            <p className="lp-more-plan-note lp-wbr"><Phrases phrase>「有料プラン」の印がある機能は、月額⁠・⁠年額⁠プランで使えます。</Phrases></p>
          </div>
        </section>

        {/* 2026-11-15 オーナー「今日から、こう始めます。は必要かな？」: 節をやめた（始め方は流れの図と会話の見本で伝わる）。文は lpCopy.js の DAY1 に残す */}

        {/* ============ 利用者の声（実在の声があるときだけ） ============ */}
        {TESTIMONIALS.length > 0 && (
          <section className="lp-sec" aria-labelledby="lp-voices">
            <div className="lp-wrap lp-narrow">
              <h2 className="lp-h2" id="lp-voices">使っている人の声</h2>
              {TESTIMONIALS.map((t, i) => (
                <figure className="lp-voice" key={i}>
                  <blockquote>{t.quote}</blockquote>
                  <figcaption>{t.who}{t.how ? `／${t.how}` : ''}</figcaption>
                </figure>
              ))}
            </div>
          </section>
        )}

        {/* ============ ⑤ 料金（無料プランを前に・2026-11-23 LP の仕上げ: カードを先に、1 日あたりの額はあとに・ボタンは 1 つ） ============ */}
        <section className="lp-sec lp-pricing" aria-labelledby="lp-pricing" data-lp-sec="pricing">
          <div className="lp-wrap">
            <div className="lp-narrow lp-sec-head">
              {/* 見出しに金額を置かない（月あたりの額を請求額より大きく見せない）。比べる値段（通常・定価・他社）は書かない */}
              <h2 className="lp-h2" id="lp-pricing">料金</h2>
              <p className="lp-lead lp-lead-lines lp-pricing-lead">
                <span>本とメモの記録は、ずっと無料。</span>
                <span>AI にたくさん相談するなら、<span className="lp-nb">月額・年額プランへ。</span></span>
              </p>
            </div>

            {/* 2 枚（無料プラン（ずっと無料）と、プラン）。広い画面では横に並べる */}
            <div className="lp-plan-cards">
              <div className="lp-plan">
                <p className="lp-plan-name">無料プラン</p>
                <p className="lp-plan-price">¥0<span>ずっと無料</span></p>
                <ul className="lp-included" aria-label="無料プランに含まれるもの">
                  {/* li は flex（印と文を横に並べる）なので、文は 1 つの span に包む */}
                  <li><Check size="1.1em" strokeWidth={2.4} aria-hidden="true" /><span className="lp-wbr"><Phrases>本とメモは何件でも残せて、AI を使わない機能はすべて無料</Phrases></span></li>
                  <li><Check size="1.1em" strokeWidth={2.4} aria-hidden="true" /><span>AI の相談：<span className="lp-nb">はじめの 2 か月は毎月 {FIRST_TALKS}、</span><wbr /><span className="lp-nb">そのあとは毎月 {FREE_TALKS}</span></span></li>
                  <li><Check size="1.1em" strokeWidth={2.4} aria-hidden="true" /><span className="lp-wbr"><Phrases>使い切った月も、関係するメモを並べて表示（AI なし）</Phrases></span></li>
                  <li><Check size="1.1em" strokeWidth={2.4} aria-hidden="true" /><span>写真から書き起こす：<span className="lp-nb">毎月 {FREE_OCR_PER_MONTH} 回</span></span></li>
                </ul>
                {/* 始め方はカードの下に（2026-12-04・2 枚の高さをそろえたので、無料プランの下の空きに置く） */}
                {!PRELAUNCH && <p className="lp-plan-foot lp-wbr"><Phrases>{HERO_TALK.ctaNote}</Phrases></p>}
              </div>
              {/* 2026-12-04 オーナー「お金をかけている HP に」・ui-critic: 料金を「1 つの舞台」に。年額の値段を頭に大きく → 月額 → 含まれるもの →
                  本 1 冊との比べ（1 行）→ 創業メンバー価格の条件 → ボタン。前はカード・1 日あたりの帯・創業メンバー価格の表・ボタンが縦に 4 段（スマホで約 2.5 画面ボタンが無かった） */}
              <div className="lp-plan is-paid">
                <p className="lp-plan-name"><span>月額・年額プラン</span>{TRIAL_NOTE && !OFFER.active && <span className="lp-plan-badge">{TRIAL_NOTE}</span>}</p>
                <div className="lp-plan-lead">
                  <p className="lp-plan-label">年額プラン{!OFFER.active && <span className="lp-plan-tag">おすすめ</span>}</p>
                  {OFFER.active ? (
                    <>
                      <p className="lp-plan-price is-lead">{OFFER.priceLabel}<span>（税込）</span></p>
                      {/* 「¥12,800 が 1 年目はこの価格に」は値引きに読める（二重価格）→ 更新のときの値段を言う形（2026-11-23） */}
                      <p className="lp-plan-sub"><span className="lp-nb">{FOUNDING_NAME}。</span><span className="lp-nb">1 日 約 {FOUNDING_PER_DAY_TEXT}。</span><span className="lp-nb">1 年分を前払い。</span><span className="lp-nb">2 年目から年額 {ANNUAL_TEXT}（税込）で</span><span className="lp-nb">自動更新。</span></p>
                    </>
                  ) : (
                    <>
                      <p className="lp-plan-price is-lead">{ANNUAL_TEXT}<span>/ 年（税込）</span></p>
                      <p className="lp-plan-sub"><span className="lp-nb">1 日 約 {ANNUAL_PER_DAY_TEXT}。</span><span className="lp-nb">1 年分を前払い。</span><span className="lp-nb">月あたり約 {PER_MONTH_TEXT}</span>{SAVE && <> · <span className="lp-nb">{SAVE.replace('月額プランより', '月額より')}</span></>}</p>
                    </>
                  )}
                </div>
                <div className="lp-plan-row is-monthly">
                  <p className="lp-plan-label">月額プラン</p>
                  <p className="lp-plan-price">{MONTHLY_TEXT}<span>/ 月（税込）</span></p>
                  <p className="lp-plan-sub"><span className="lp-nb">1 日 約 {PER_DAY_TEXT}。</span><span className="lp-nb">毎月自動更新。</span>{OFFER.active && TRIAL_FIRST && <span className="lp-nb">{TRIAL_FIRST}。</span>}</p>
                </div>
                <ul className="lp-included" aria-label="プランに含まれるもの">
                  <li><Check size="1.1em" strokeWidth={2.4} aria-hidden="true" /><span>AI の相談：<span className="lp-nb">毎月 {PAID_TALKS}</span></span></li>
                  <li><Check size="1.1em" strokeWidth={2.4} aria-hidden="true" /><span className="lp-wbr"><Phrases>読む前に、AI が読み方を書いてくれる</Phrases></span></li>
                  <li><Check size="1.1em" strokeWidth={2.4} aria-hidden="true" /><span className="lp-wbr"><Phrases>次に読む本を、相談して選べる</Phrases></span></li>
                  {TRIAL_NOTE && (
                    <li><Check size="1.1em" strokeWidth={2.4} aria-hidden="true" /><span>最初の 7 日間は無料（そのあいだも <span className="lp-nb">AI の相談 {TRIAL_TALKS}</span>）</span></li>
                  )}
                </ul>
                {/* 本 1 冊との比べ（2026-11-15 オーナー「安く感じるように」）は、前の帯の図をやめて 1 行に */}
                <p className="lp-plan-value lp-wbr"><Phrases>{`本 1 冊とほぼ同じ値段で、読んだ本ぜんぶに毎月 ${PAID_TALKS}の相談。`}</Phrases></p>
                {/* 創業メンバー価格（期間中だけ）。「先着」「通常価格」と書かない・差額を書かない */}
                {OFFER.active && (
                  <div className="lp-offer is-in-card" id="lp-offer" data-lp-sec="offer">
                    <p className="lp-offer-title">{FOUNDING_NAME}<span>{COPY.END}（日本時間）まで</span></p>
                    <dl className="lp-offer-list">
                      <div><dt>対象</dt><dd className="lp-wbr"><Phrases>期間中に年額プランを始めた方</Phrases></dd></div>
                      <div><dt>特典</dt><dd className="lp-wbr"><Phrases>開発者に直接届く窓口と、次に作る機能への投票</Phrases></dd></div>
                      {TRIAL_NOTE
                        ? <div><dt>ご注意</dt><dd className="lp-wbr"><Phrases>年額の 1 年目 ¥9,800 を使うなら、最初から年額でお申し込みください。先に月額の 7 日間無料を使うと対象外になります（App Store の決まり）</Phrases></dd></div>
                        : <div><dt>ご注意</dt><dd className="lp-wbr"><Phrases>期間中は 7 日間無料なし</Phrases></dd></div>}
                    </dl>
                  </div>
                )}
                {/* 2026-11-23 国語の点検: 断り書きは出さない（解約はよくある質問） */}
                {COPY.pricingNote.length > 0 && <p className="lp-renew lp-wbr">{COPY.pricingNote.map((t) => <span key={t}><Sentences>{t}</Sentences></span>)}</p>}
                {/* ボタンは判断に要る情報を読み終えたカードの下に 1 つ（名前は主ボタンと同じ）。PC は右に QR */}
                {!PRELAUNCH && (
                  <div className="lp-cta-block lp-pricing-cta">
                    <div className="lp-cta-row">
                      <StoreCta className="lp-btn lp-btn-large" loc="pricing">{MAIN_CTA}</StoreCta>
                      <StoreQr />
                    </div>
                  </div>
                )}
              </div>
            </div>
            {PRELAUNCH && (
              <div className="lp-cta-block">
                <Entry loc="pricing" wl={wl} />
              </div>
            )}
          </div>
        </section>

        {/* ============ ⑥ よくある質問（上に安心の 4 つ） ============ */}
        <section className="lp-sec lp-faq" aria-labelledby="lp-faq" data-lp-sec="faq">
          <div className="lp-wrap lp-narrow">
            <h2 className="lp-h2" id="lp-faq">よくある質問</h2>
            <div className="lp-faq-list">
              {COPY.faq.map((f, i) => (
                <details className="lp-faq-item" key={f.q} onToggle={(e) => { if (e.currentTarget.open) lpTrack('faq_open', { i, q: f.q.slice(0, 40) }); }}>
                  <summary>
                    <span className="lp-wbr"><Phrases>{f.q}</Phrases></span>
                    <ChevronDown size="1.25em" aria-hidden="true" className="lp-faq-mark" />
                  </summary>
                  {/* 答えも文節で折り返す（iOS の Safari で語の途中で割れない） */}
                  <p className="lp-wbr">
                    <Phrases>{f.a}</Phrases>
                    {f.link && <> <a className="lp-inline-link" href={f.link.href}>{f.link.label}</a></>}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ============ ⑦ 最後の入口 ============ */}
        <section className="lp-final" aria-labelledby="lp-final" data-lp-sec="final">
          <div className={`lp-wrap lp-narrow lp-final-inner${PRELAUNCH ? '' : ' is-live'}`}>
            {/* 2026-11-29 プレビューの 7 枚目と同じ写真（窓ぎわの席の本とカップ） */}
            <LpWorld name="final" ratio={[1024, 576]} className="lp-world-final" />
            <h2 className="lp-h2" id="lp-final">
              {/* 2026-10-22 オーナー: メモは本に書いてある一文を写すもの＝ヒーローの「心に残った一行」と同じ言い方に */}
              {/* 2026-11-15 オーナー「インパクトのある締めの言葉を」: 一番の価値（読んで、忘れかけていたことが答えになる）を 1 文に。前の「まずは、読んだ本の一行から。」は下の 1 行へ */}
              <span>今日の一行が、</span><span>いつかのあなたの答えになる。</span>
            </h2>
            <p className="lp-final-sub">まずは、読んだ本の一行から。</p>
            <div className="lp-cta-block">
              <Entry loc="final" wl={wl} qr badge launch center label={MAIN_CTA} />
              {/* 2 句目（プランの無料期間）は料金の区画へ戻る文字のリンク（2026-10-12） */}
              <p className="lp-cta-note lp-wbr">
                <span><Phrases>{COPY.priceLine[0]}</Phrases></span>
              </p>
            </div>
            {/* 2026-11-24 オーナー「LP の下の方にロゴと 1 行」: ブランドの芯（company/brand-concept-2026-11-24.md）を署名のように最後に静かに置く */}
            <figure className="lp-brand-sign">
              <BrandLogo kind="mark" height={40} alt="" />
              <figcaption>{BRAND_LINE}</figcaption>
            </figure>
          </div>
        </section>
      </main>

      <footer className="lp-footer" data-build={BUILD_LABEL}>
        {/* 2026-12-04 フッターを「ブランド・使い方・お問い合わせ・規約」のまとまりに（並べただけのリンクだと、探す所が分からない） */}
        <div className="lp-wrap lp-footer-grid">
          <nav className="lp-footer-cols" aria-label="フッター">
            <div className="lp-footer-col">
              <p className="lp-footer-head">使い方</p>
              <a href="/guide/" onClick={footerLink('guide')}>使い方の説明書</a>
              {NOTE_HOME && <a href={NOTE_HOME} target="_blank" rel="noopener noreferrer" onClick={footerLink('note')}>使い方（note）</a>}
              <a href="#lp-faq">よくある質問</a>
            </div>
            <div className="lp-footer-col">
              <p className="lp-footer-head">お問い合わせ</p>
              <a href={`mailto:${SUPPORT_EMAIL}`} onClick={footerLink('mail')}>メールで送る</a>
            </div>
          </nav>
          <div className="lp-footer-legal">
            <p className="lp-footer-copy">© {COPY_YEAR} orime</p>
            <div className="lp-footer-links">
              <a href="/legal/terms" onClick={footerLink('terms')}>利用規約</a>
              <a href="/legal/privacy" onClick={footerLink('privacy')}>プライバシーポリシー</a>
              <a href="/legal/sct" onClick={footerLink('sct')}>特定商取引法に基づく表記</a>
            </div>
          </div>
          {/* 🏷️ ビルド識別子。訪問者には見せない（URL に ?rev を付けたときだけ・フッターの data-build でも確認できる） */}
          {SHOW_BUILD && <p className="lp-footer-build">{BUILD_LABEL}</p>}
        </div>
      </footer>
    </div>
  );
}
