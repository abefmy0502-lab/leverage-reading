// 💬 相談の見本（2026-12-04 オーナー「この部分もっと相談しているふうに・App Store の 1 枚目の方が良かった」）。
//   App Store のプレビュー 1 枚目（company/appstore-screenshots/v2/1b.html）と同じ形を HTML で:
//   窓の光の机の写真の上に本 2 冊を置き、自分 → 本 → 本 → 自分 と続く会話。
//   吹き出しはアプリの相談と同じ形（自分＝右・面の色／本＝左・表紙の丸と書名・本の言葉は明朝）。
//   写真の上なので、暗い画面の設定でも明るい島で描く（.light-scope）。話し手は本（「著者が答える」とは書かない）。
//   本物の表紙は company/appstore-screenshots/covers/ の本だけ・小さく（全面にしない）。注記は置かない（2026-12-04 オーナー「注記は外して」）。
//   同日（オーナー承認「就活の見本を足す」・読み手テスト「例が社会人向けばかり」「営業の場面が無い」）: 会議｜営業｜就活 の 3 枚を横に送れる（上のボタンでも切り替え）。
//   本の答えの下に、もとになった自分のメモ（いつ残したか＋一行）を引く＝ChatGPT との違いを見本の中で見せる。
//   書き出しは scripts/lp-photos.mjs（photo-talk-desk・cover-*）。
import { useEffect, useRef, useState } from 'react';
import Phrases from './LpPhrases';

const BOOKS = {
  kirawareru: { title: '『嫌われる勇気』', cover: 'cover-kirawareru', widths: [200, 375], ratio: [375, 533] },
  issue: { title: '『イシューからはじめよ』', cover: 'cover-issue', widths: [200, 300], ratio: [300, 466] },
  essential: { title: '『エッセンシャル思考』', cover: 'cover-essential', widths: [200, 374], ratio: [374, 534] },
  influence: { title: '『影響力の武器』', cover: 'cover-influence', widths: [200, 375], ratio: [369, 542] },
  hitowougokasu: { title: '『人を動かす』', cover: 'cover-hitowougokasu', widths: [200, 375], ratio: [368, 543] },
};

// 行は App Store の 1 枚目と同じ切れ目（狭いときは行の中を文節で折り返す）
export const TALKS = [
  {
    key: 'work',
    label: '会議',
    books: ['kirawareru', 'issue'],
    lines: [
      { me: ['上司の目が気になって、', '会議で意見が言えません。'] },
      { book: 'kirawareru', say: ['どう評価するかは、相手の課題。', 'あなたが決めるのは、', '何を言うかだけです。'], src: { when: '3 か月前のあなたのメモ', quote: '評価は相手の課題。自分は、言うべきことを言う。' } },
      { book: 'issue', say: ['その会議で、答えを出すべき', '問いは何でしょう？'] },
      { me: ['まず、決めたいことを', '1 つ書いてから出てみます。'] },
    ],
  },
  // 2026-12-04 読み手テスト 8 回目「営業の場面が無い（ビジネス書の読者に一番刺さる所）」
  {
    key: 'sales',
    label: '営業',
    books: ['hitowougokasu', 'influence'],
    lines: [
      { me: ['商談で値引きを迫られると、', 'つい引いてしまいます。'] },
      { book: 'hitowougokasu', say: ['値段の話の前に、', '相手が本当に困っていることを', '聞いてみませんか？'], src: { when: '2 か月前のあなたのメモ', quote: '人は、自分の話を聞いてくれる人の話を聞く。' } },
      { book: 'influence', say: ['先に小さく譲れるものを', '用意しておくと、', '大きく引かずに済みます。'] },
      { me: ['次の商談では、', '先に相手の困りごとを 1 つ聞きます。'] },
    ],
  },
  {
    key: 'job',
    label: '就活',
    books: ['issue', 'essential'],
    lines: [
      { me: ['面接で、話がいつも', '長くなってしまいます。'] },
      { book: 'issue', say: ['その質問で、面接官が', '本当に知りたいことは何でしょう？'], src: { when: '先月のあなたのメモ', quote: '答えを出す前に、問いを 1 つに絞る。' } },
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
              {m.src && (
                <figure className="lp-talk-src">
                  <figcaption>{m.src.when}</figcaption>
                  <blockquote className="lp-wbr"><Phrases phrase>{m.src.quote}</Phrases></blockquote>
                </figure>
              )}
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
  // 投稿のリンクの ?talk= で最初の見本を選ぶ（描いたあとで送るので、書き出した LP と食い違わない）
  useEffect(() => {
    try {
      // ?talk=job（就活）・?talk=sales（営業）・?talk=work（会議）＝投稿や広告の相手に合わせて最初の 1 枚を選ぶ
      const key = new URLSearchParams(window.location.search).get('talk');
      const i = TALKS.findIndex((t) => t.key === key);
      if (i <= 0) return;
      const el = railRef.current; setCur(i);
      if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'auto' });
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
