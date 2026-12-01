// 🔍 参考にしたい動画を「読める形」に分ける計算（2026-12-01 オーナー「@plainwalk_app の動画の流れも見てほしい」）。
//   画面の仕事は ref-video.mjs。ここは純粋な計算だけ（refVideo.test.js）。

/** コマの間隔（秒）。短い動画は 0.5 秒ごと、長い動画は全体で maxFrames 枚ほどに収める（0.1 秒単位で切り上げ）。 */
export function frameStep(duration, { minStep = 0.5, maxFrames = 80 } = {}) {
  const d = Number(duration);
  if (!Number.isFinite(d) || d <= 0) return minStep;
  return Math.max(minStep, Math.ceil((d / maxFrames) * 10) / 10);
}

/** ffmpeg の showinfo の出力から、切り替わった時刻（秒）を拾う。近すぎる（gap 秒未満）切り替えは 1 つにする。 */
export function parseCuts(stderr, { gap = 0.15 } = {}) {
  const out = [];
  for (const m of String(stderr || '').matchAll(/pts_time:([0-9.]+)/g)) {
    const t = Math.round(Number(m[1]) * 100) / 100;
    if (!Number.isFinite(t)) continue;
    if (out.length && t - out[out.length - 1] < gap) continue;
    out.push(t);
  }
  return out;
}

/** 切り替えの時刻 → 場面ごとの長さ（秒）の一覧 [{ from, to, sec }] */
export function shots(cuts, duration) {
  const pts = [0, ...cuts.filter((t) => t > 0 && t < duration), duration];
  const out = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const sec = Math.round((pts[i + 1] - pts[i]) * 100) / 100;
    if (sec > 0) out.push({ from: pts[i], to: pts[i + 1], sec });
  }
  return out;
}

/** 0:03.5 の形 */
export function fmtTime(t) {
  const s = Math.max(0, Number(t) || 0);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
}

/** 書き起こし（whisper の segments）→ 「0:01.2–0:03.0 文」の行 */
export function transcriptLines(segments) {
  return (segments || [])
    .map((s) => ({ a: Number(s.start), b: Number(s.end), t: String(s.text || '').trim() }))
    .filter((s) => s.t && Number.isFinite(s.a))
    .map((s) => `${fmtTime(s.a)}–${fmtTime(s.b)}  ${s.t}`);
}
