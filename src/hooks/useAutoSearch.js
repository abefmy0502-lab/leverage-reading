// 🔎 打つのが止まったら自動で探す（lib/autoSearch.js の決まりで・2026-12-17）。
//   日本語の変換中は待つ（変換を確定したら、そこから数え直す）。押して探す・Enter で探すは今までどおり。
//   使い方: const auto = useAutoSearch(query, { lastQuery, run }); <input {...auto.inputProps} />
import { useEffect, useRef, useState } from 'react';
import { AUTO_SEARCH_DELAY_MS, shouldAutoSearch } from '../lib/autoSearch';

export function useAutoSearch(value, { lastQuery = '', run, enabled = true, delay = AUTO_SEARCH_DELAY_MS } = {}) {
  const composingRef = useRef(false);
  const runRef = useRef(run);
  runRef.current = run;
  const [settled, setSettled] = useState(0);
  useEffect(() => {
    if (!enabled || composingRef.current) return undefined;
    if (!shouldAutoSearch(value, lastQuery)) return undefined;
    const t = setTimeout(() => { if (!composingRef.current) runRef.current?.(value); }, delay);
    return () => clearTimeout(t);
  }, [value, lastQuery, enabled, delay, settled]);
  return {
    inputProps: {
      onCompositionStart: () => { composingRef.current = true; },
      onCompositionEnd: () => { composingRef.current = false; setSettled((n) => n + 1); },
    },
  };
}
