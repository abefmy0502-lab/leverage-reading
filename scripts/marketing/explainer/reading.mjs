// 📖 説明の動画の字が、読める長さだけ止まっているか（2026-12-01・lemo-opuscar の core/render/readcheck.mjs の考え方・MIT）。
//   字ごとに「出きってから場面を送るまで」が「字数 ÷ 7 字/秒 ＋ 1.0 秒（最低 1.5 秒）」あるかを見る。
//   同じ文を声でも読むので、日本語の黙読（1 秒 8〜10 字）より少しゆっくりの 7 字で数える。
export const CPS = 7;
export const BASE_SEC = 1.0;
export const MIN_SEC = 1.5;
export const ANIM = { box: 0.5, text: 0.55, sub: 0.55, center: 0.55, stamp: 0.35, bubble: 0.3 };

// 会話（chat）の吹き出しは 1 つずつ読む字として数える
export const readItems = (items) => items.flatMap((it) => (it.type === 'chat' ? it.msgs.map((m) => ({ type: 'bubble', text: m.text, at: m.at })) : [it]));
export const EXIT_SEC = 0.28;

export const needSec = (text) => Math.max(MIN_SEC, String(text).replace(/\s/g, '').length / CPS + BASE_SEC);

/** 字ごとの「足りない」の知らせ。例「場面 3「心に残った一文を…」: 3.4 秒ほしいところ 1.6 秒」 */
export function readingWarnings(reel) {
  const out = [];
  reel.scenes.forEach((sc, i) => {
    const exit = i === reel.scenes.length - 1 ? 0 : EXIT_SEC;
    for (const it of readItems(sc.items)) {
      if (!ANIM[it.type] || !it.text) continue;
      const have = sc.sec - (it.at ?? 0) - ANIM[it.type] - exit;
      const need = needSec(it.text);
      if (have + 0.05 < need) out.push(`場面 ${i + 1}「${it.text.replace(/\n/g, '').slice(0, 12)}…」: ${need.toFixed(1)} 秒ほしいところ ${have.toFixed(1)} 秒`);
    }
  });
  return out;
}
