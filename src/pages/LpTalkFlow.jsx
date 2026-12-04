// 💬 相談の見本（2026-12-04 オーナー「この部分もっと相談しているふうに・App Store の 1 枚目の方が良かった」）。
//   App Store のプレビュー 1 枚目（company/appstore-screenshots/v2/1b.html）と同じ形を HTML で:
//   窓の光の机の写真の上に本 2 冊を置き、自分 → 本 → 本 → 自分 と続く会話。
//   吹き出しはアプリの相談と同じ形（自分＝右・面の色／本＝左・表紙の丸と書名・本の言葉は明朝）。
//   写真の上なので、暗い画面の設定でも明るい島で描く（.light-scope）。話し手は本（「著者が答える」とは書かない）。
//   本物の表紙は company/appstore-screenshots/covers/ の本だけ・小さく（全面にしない）。注記は置かない（2026-12-04 オーナー「注記は外して」）。
//   同日（オーナー承認「就活の見本を足す」・読み手テスト「例が社会人向けばかり」）: 仕事｜就活 の 2 枚を横に送れる（上の 2 つのボタンでも切り替え）。
//   書き出しは scripts/lp-photos.mjs（photo-talk-desk・cover-*）。
import { useEffect, useRef, useState } from 'react';
import Phrases from './LpPhrases';

const BOOKS = {
  kirawareru: { title: '『嫌われる勇気』', cover: 'cover-kirawareru', widths: [200, 375], ratio: [375, 533] },
  issue: { title: '『イシューからはじめよ』', cover: 'cover-issue', widths: [200, 300], ratio: [300, 466] },
  essential: { title: '『エッセンシャル思考』', cover: 'cover-essential', widths: [200, 374], ratio: [374, 534] },
};

// 行は App Store の 1 枚目と同じ切れ目（狭いときは行の中を文節で折り返す）
export const TALKS = [
  {
    key: 'work',
    label: '仕事',
    books: ['kirawareru', 'issue'],
    lines: [
      { me: ['上司の目が気になって、', '会議で意見が言えません。'] },
      { book: 'kirawareru', say: ['どう評価するかは、相手の課題。', 'あなたが決めるのは、', '何を言うかだけです。'], src: '3 か月前のあなたのメモから' },
      { book: 'issue', say: ['その会議で、答えを出すべき', '問いは何でしょう？'] },
      { me: ['まず、決めたいことを', '1 つ書いてから出てみます。'] },
    ],
  },
  {
    key: 'job',
    label: '就活',
    books: ['issue', 'essential'],
    lines: [
      { me: ['面接で、話がいつも', '長くなってしまいます。'] },
      { book: 'issue', say: ['その質問で、面接官が', '本当に知りたいことは何でしょう？'], src: '先月のあなたのメモから' },
      { book: 'essential', say: ['伝えることを、', 'いちばん大事な 1 つに絞りましょう。'] },
      { me: ['結論を 1 文で言ってから、', '理由を 1 つだけ話してみます。'] },
    ],
  },
];

const Lines = ({ lines }) => lines.map((t) => <span key={t} className="lp-talk-line"><Phrases phrase>{t}</Phrases></span>);

const cover = (b) => ({
  src: `/lp/${b.cover}-${b.widths[b.widths.length - 1]}.webp`,
  srcSet: b.widths.map((w) => `/lp/${b.cover}-${w}.webp ${w}w`).join(', '),
});
const desk = { src: '/lp/photo-talk-desk-1024.webp', srcSet: '/lp/photo-talk-desk-512.webp 512w, /lp/photo-talk-desk-1024.webp 1024w' };

function Scene({ talk, hidden }) {
  return (
    <figure className="lp-talk-scene light-scope" aria-hidden={hidden || undefined}>
      <img className="lp-talk-photo" src={desk.src} srcSet={desk.srcSet} sizes="(min-width: 1024px) 520px, 100vw"
        width={1024} height={1536} alt="" aria-hidden="true" loading="lazy" decoding="async" />
      <div className="lp-talk-books" aria-hidden="true">
        {talk.books.map((k, i) => {
          const b = BOOKS[k]; const c = cover(b);
          return <img key={k} className={`lp-talk-book is-${i === 0 ? 'a' : 'b'}`} src={c.src} srcSet={c.srcSet} sizes="120px"
            width={b.ratio[0]} height={b.ratio[1]} alt="" loading="lazy" decoding="async" />;
        })}
      </div>
      <ol className="lp-talk-thread" aria-label={`相談の見本（${talk.label}）`}>
        {talk.lines.map((m) => (m.me ? (
          <li key={m.me[0]} className="lp-talk-me"><p className="lp-wbr"><Lines lines={m.me} /></p></li>
        ) : (
          <li key={m.say[0]} className="lp-talk-bk">
            <img className="lp-talk-av" src={cover(BOOKS[m.book]).src} alt="" aria-hidden="true" width={40} height={40} loading="lazy" decoding="async" />
            <div className="lp-talk-body">
              <p className="lp-talk-who">{BOOKS[m.book].title}</p>
              <p className="lp-talk-say lp-wbr"><Lines lines={m.say} /></p>
              {/* 読み手テスト 5 回目「答えが一般論に見える・自分のメモが出てきた驚きが埋もれる」: 答えの下に、もとになったメモの印 */}
              {m.src && <p className="lp-talk-src">{m.src}</p>}
            </div>
          </li>
        )))}
      </ol>
    </figure>
  );
}

export default function LpTalkFlow() {
  const [cur, setCur] = useState(0);
  const railRef = useRef(null);
  // 学生向けの投稿のリンク（?talk=job）は就活の見本から開く（描いたあとで送るので、書き出した LP と食い違わない）
  useEffect(() => {
    try {
      if (new URLSearchParams(window.location.search).get('talk') !== 'job') return;
      const el = railRef.current; setCur(1);
      if (el) el.scrollTo({ left: el.clientWidth, behavior: 'auto' });
    } catch { /* 無視 */ }
  }, []);
  // 指で送ったときも、上のボタンの選択を合わせる
  useEffect(() => {
    const el = railRef.current;
    if (!el) return undefined;
    const on = () => { const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth)); setCur(Math.min(TALKS.length - 1, Math.max(0, i))); };
    el.addEventListener('scroll', on, { passive: true });
    return () => el.removeEventListener('scroll', on);
  }, []);
  const go = (i) => {
    setCur(i);
    const el = railRef.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  return (
    <div className="lp-chat-wrap">
      <div className="lp-talk-tabs" role="group" aria-label="相談の見本を選ぶ">
        {TALKS.map((t, i) => (
          <button key={t.key} type="button" className="lp-talk-tab" aria-pressed={cur === i} onClick={() => go(i)}>{t.label}</button>
        ))}
      </div>
      <div className="lp-talk-rail" ref={railRef}>
        {TALKS.map((t, i) => <Scene key={t.key} talk={t} hidden={cur !== i} />)}
      </div>
    </div>
  );
}
