// 🌍 LP の写真（2026-11-29 オーナー「全体的にプレビューの際に統一した世界線に合わせにいきたい」）。
//   App Store のプレビュー（1.0.2）と同じ本物の写真と本物の表紙（public/lp/world-<名前>-<480|960>.webp・scripts/lp-world.mjs）。
//   1 画面に 1 枚まで・節の頭に置くのは最後の入口の締めの写真だけ（見出しの上・SPEC §1-4）。ほかは見出しの後ろ（2026-11-29 ui-critic）。飾りの写真なので alt は空（読み上げない）。明暗どちらでも同じ写真（暗い画面では少し落とす＝landing.css）。
export default function LpWorld({ name, ratio, className = '', sizes = '(min-width: 768px) 720px, 100vw', children = null }) {
  return (
    <figure className={`lp-world ${className}`.trim()} aria-hidden={children ? undefined : 'true'}>
      <img
        src={`/lp/world-${name}-960.webp`}
        srcSet={`/lp/world-${name}-480.webp 480w, /lp/world-${name}-960.webp 960w`}
        sizes={sizes}
        width={ratio[0]}
        height={ratio[1]}
        alt=""
        aria-hidden="true"
        loading="lazy"
        decoding="async"
      />
      {children}
    </figure>
  );
}
