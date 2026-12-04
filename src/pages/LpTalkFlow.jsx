// 💬 相談の見本（2026-12-04 オーナー「この部分もっと相談しているふうに・App Store の 1 枚目の方が良かった」）。
//   App Store のプレビュー 1 枚目（company/appstore-screenshots/v2/1b.html）と同じ形を HTML で:
//   窓の光の机の写真の上に本 2 冊を置き、自分 → 『嫌われる勇気』 → 『イシューからはじめよ』 → 自分 と続く会話。
//   吹き出しはアプリの相談と同じ形（自分＝右・面の色／本＝左・表紙の丸と書名・本の言葉は明朝）。
//   写真の上なので、暗い画面の設定でも明るい島で描く（.light-scope）。話し手は本（「著者が答える」とは書かない）。
//   本物の表紙は company/appstore-screenshots/covers/ の 2 冊だけ・小さく（全面にしない）・下に「本の著者・出版社とは関係ありません。」。
//   書き出しは scripts/lp-photos.mjs（photo-talk-desk・cover-*）。前の『考え方』の会話は git の履歴。
import Phrases from './LpPhrases';

const BOOKS = {
  kirawareru: { title: '『嫌われる勇気』', cover: 'cover-kirawareru', widths: [200, 375], ratio: [375, 533] },
  issue: { title: '『イシューからはじめよ』', cover: 'cover-issue', widths: [200, 300], ratio: [300, 466] },
};

export const TALK_SCENE = [
  // 行は App Store の 1 枚目と同じ切れ目（狭いときは行の中を文節で折り返す）
  { me: ['上司の目が気になって、', '会議で意見が言えません。'] },
  { book: 'kirawareru', say: ['どう評価するかは、相手の課題。', 'あなたが決めるのは、', '何を言うかだけです。'] },
  { book: 'issue', say: ['その会議で、答えを出すべき', '問いは何でしょう？'] },
  { me: ['まず、決めたいことを', '1 つ書いてから出てみます。'] },
];

const Lines = ({ lines }) => lines.map((t) => <span key={t} className="lp-talk-line"><Phrases phrase>{t}</Phrases></span>);

const cover = (b) => ({
  src: `/lp/${b.cover}-${b.widths[b.widths.length - 1]}.webp`,
  srcSet: b.widths.map((w) => `/lp/${b.cover}-${w}.webp ${w}w`).join(', '),
});

export default function LpTalkFlow() {
  const desk = { src: '/lp/photo-talk-desk-1024.webp', srcSet: '/lp/photo-talk-desk-512.webp 512w, /lp/photo-talk-desk-1024.webp 1024w' };
  return (
    <div className="lp-chat-wrap">
      <figure className="lp-talk-scene light-scope">
        <img className="lp-talk-photo" src={desk.src} srcSet={desk.srcSet} sizes="(min-width: 1024px) 520px, 100vw"
          width={1024} height={1536} alt="" aria-hidden="true" loading="lazy" decoding="async" />
        <div className="lp-talk-books" aria-hidden="true">
          {Object.entries(BOOKS).map(([k, b]) => {
            const c = cover(b);
            return <img key={k} className={`lp-talk-book is-${k}`} src={c.src} srcSet={c.srcSet} sizes="120px"
              width={b.ratio[0]} height={b.ratio[1]} alt="" loading="lazy" decoding="async" />;
          })}
        </div>
        <ol className="lp-talk-thread" aria-label="相談の見本">
          {TALK_SCENE.map((m) => (m.me ? (
            <li key={m.me[0]} className="lp-talk-me"><p className="lp-wbr"><Lines lines={m.me} /></p></li>
          ) : (
            <li key={m.say[0]} className="lp-talk-bk">
              <img className="lp-talk-av" src={cover(BOOKS[m.book]).src} alt="" aria-hidden="true" width={40} height={40} loading="lazy" decoding="async" />
              <div className="lp-talk-body">
                <p className="lp-talk-who">{BOOKS[m.book].title}</p>
                <p className="lp-talk-say lp-wbr"><Lines lines={m.say} /></p>
              </div>
            </li>
          )))}
        </ol>
      </figure>
      <p className="lp-talk-note">本の著者・出版社とは関係ありません。</p>
    </div>
  );
}
