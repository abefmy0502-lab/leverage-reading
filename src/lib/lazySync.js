// ⚡ 読み込み済みなら、その場で描ける React.lazy（2026-12-16 オーナー「挙動から立ち上げまで遅い」）。
//
// React.lazy は、部品をもう読み込んであっても、はじめて描くときに必ず 1 回「待つ間の表示」（Suspense の fallback）を
// 描いてから本物に描き直していた（相談を開くと、骨組みの 231 個の要素を足してすぐ外す＝組み立てと描画が 2 回）。
// ここでは読み込みを読み込み関数ごとに覚え、読み込み済みなら同じ場で値を返す thenable を渡す
// （React 18 の lazy はその場で「読み込み済み」になり、待つ間の表示を描かない）。
// まだなら今までどおり読み込みを待つ。先読み（lazyParts の prefetchAppParts）は preloadPart で同じ控えに入れる。
import { lazy } from 'react';

const cache = new Map(); // 読み込み関数 → { mod, promise }

export function preloadPart(load) {
  let e = cache.get(load);
  if (!e) { e = { mod: null, promise: null }; cache.set(load, e); }
  if (e.mod) return Promise.resolve(e.mod);
  if (!e.promise) {
    e.promise = load().then((m) => { e.mod = m; return m; }, (err) => { e.promise = null; throw err; });
  }
  return e.promise;
}

// 読み込み済みか（テスト・先読みの確かめ用）。
export function isPartLoaded(load) {
  return !!cache.get(load)?.mod;
}

// pick: モジュールの中の名前つきの部品（無ければ default）。
export function lazySync(load, pick = null) {
  const toModule = (m) => (pick ? { default: m[pick] } : m);
  return lazy(() => {
    const e = cache.get(load);
    if (e && e.mod) {
      const value = toModule(e.mod);
      return { then(onFulfilled) { onFulfilled(value); return this; } };
    }
    return preloadPart(load).then(toModule);
  });
}
