// 🎙 概念の動画（explainer）の、場面ごとの読み上げの文（声・字幕の srt・声の長さで場面を伸ばす のどれにも使う）。
import { END_LINE } from './reels.mjs';
import { voiceLength, readIndex } from '../voiceCache.mjs';
import { needSec, ANIM, EXIT_SEC, readItems } from './reading.mjs';

// 文をつなぐ（「前は」+「閉じたら終わり」→「前は、閉じたら終わり。」）
export function joinSpoken(texts) {
  return texts.map((t) => (/[。！？、]$/.test(t) ? t : /[はがにをもで]$/.test(t) ? `${t}、` : `${t}。`)).join('');
}

// 場面ごとの文（終わりのカードは決まりの 1 行）。文の無い場面は null。
export function sceneLine(scene) {
  if (scene.items[0]?.type === 'end') return END_LINE;
  if (scene.say) return scene.say; // 画面の字と読み上げを分けたいとき（orime とは何かの一言など）
  const texts = scene.items.filter((it) => ['box', 'text', 'sub', 'center', 'stamp'].includes(it.type) && it.text).map((it) => it.text.replace(/\n/g, ''));
  return texts.length ? joinSpoken(texts) : null;
}
export const explainerLines = (reel) => reel.scenes.map(sceneLine).filter(Boolean);

// 字が読み切れるまでの場面の長さ（字ごとに 出きる＋読む時間＋送り・reading.mjs・2026-12-01）
export function readSec(sc, last = false) {
  const items = readItems(sc.items).filter((it) => ANIM[it.type] && it.text);
  if (!items.length) return 0;
  return Math.max(...items.map((it) => (it.at ?? 0) + ANIM[it.type] + needSec(it.text))) + (last ? 0 : EXIT_SEC);
}

// 場面の長さ: 台本の sec・声が読み終わるまで（読み始め 0.3 秒＋声＋0.5 秒）・字が読み切れるまで の長いほう。
export function paceReel(reel, idx = readIndex()) {
  return {
    ...reel,
    scenes: reel.scenes.map((sc, i) => {
      const len = voiceLength(sceneLine(sc), idx, reel.name);
      const sec = Math.max(sc.sec, len ? 0.3 + len + 0.5 : 0, readSec(sc, i === reel.scenes.length - 1));
      return sec === sc.sec ? sc : { ...sc, sec: Math.ceil(sec * 10) / 10 };
    }),
  };
}
