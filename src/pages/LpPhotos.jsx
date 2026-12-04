// 🖼 LP の写真（2026-12-04 オーナーが用意した 5 枚・指示文は company/lp-image-brief-2026-12-04.md）。
//   書き出しは scripts/lp-photos.mjs（public/lp/photo-<名前>-<幅>.webp）。写真は飾りなので読み上げない。
//   同日オーナー「「写真はイメージです（AI で作成）」のような蛇足は不要・なくてもいい表現は削除」＝注記・説明の 1 行は置かない。
import Shot from './LpShot';
import Phrases from './LpPhrases';

const photo = (name, widths) => ({
  src: `/lp/photo-${name}-${widths[widths.length - 1]}.webp`,
  srcSet: widths.map((w) => `/lp/photo-${name}-${w}.webp ${w}w`).join(', '),
});

/** ヒーロー（?hero=desk）: 窓ぎわの机の写真の、右の空いた机の上に本物の相談の画面を立てる */
export function LpHeroDesk() {
  const p = photo('hero-desk', [512, 1024]);
  return (
    <figure className="lp-hero-desk">
      <div className="lp-hero-desk-stage">
        <img className="lp-hero-desk-photo" src={p.src} srcSet={p.srcSet} sizes="(min-width: 1024px) 560px, (min-width: 768px) 50vw, 100vw"
          width={1024} height={1536} alt="" aria-hidden="true" fetchpriority="high" decoding="async" />
        <Shot
          name="hero"
          eager
          className="lp-shot lp-hero-desk-shot"
          sizes="(min-width: 1024px) 240px, 46vw"
          alt="相談の画面。「まだ読んでいない本から、今の悩みに合う本は？」と送ると、あなたの本棚から答えと、根拠になった 3 週間前のメモ、「あなたに聞きたいこと」の問いが返っている"
        />
      </div>
    </figure>
  );
}

/** 使う場面の帯（3 枚）: 朝の電車・1on1 の前・夜。スマホは横に送る */
export const SCENES = [
  // 場面は題の頭に入れる（題の上の小さなラベル＝eyebrow は生成された画面の癖・frontend-design §2）
  { name: 'scene-commute', widths: [480, 960, 1400], title: '朝の電車で、昨日の一行をもう一度。' },
  { name: 'scene-1on1', widths: [480, 960, 1400], title: '1on1 の前に、読んだ本に聞いておく。' },
  { name: 'scene-night', widths: [480, 960, 1440], title: '夜は、心に残った一行だけ残す。' },
];

export function LpScenes() {
  return (
    <ul className="lp-scenes" aria-label="使う場面">
        {SCENES.map((s) => {
          const p = photo(s.name, s.widths);
          return (
            <li key={s.name} className="lp-scene">
              <img className="lp-scene-photo" src={p.src} srcSet={p.srcSet} sizes="(min-width: 1024px) 330px, (min-width: 768px) 33vw, 78vw"
                width={1402} height={1122} alt="" aria-hidden="true" loading="lazy" decoding="async" />
              <h3 className="lp-scene-title lp-wbr"><Phrases>{s.title}</Phrases></h3>
            </li>
          );
        })}
    </ul>
  );
}
