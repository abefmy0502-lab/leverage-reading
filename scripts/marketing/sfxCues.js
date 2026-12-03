// 🔔 動画の小さな効果音の置き場所（2026-12-01 オーナー「SNS 投稿の動画で Earshot などを使いたい」）。純粋な計算だけ（sfxCues.test.js）。
//   音そのものは Earshot（github.com/Leonxlnx/earshot・MIT・作った音は商用もクレジットなしで使える）の
//   「calm」（文字が主役の動画向け）の組み合わせから。置き方の決まり（控えめに・画面で動いたものにだけ）:
//     - 箱が左から開く     → whoosh.short（竹の小さなしゅっ）を、箱が半分ほど開いた所（音のいちばん大きい所）に
//     - 線の絵を描き終えた → land.light（指先で触れたような小さな音）を、描き終えた瞬間（音の出だし）に
//     - 最後のカード       → hit（鐘を 1 回）を、カードが出はじめた所に
//   字が下から出る・場面の変わり目・寄りには音を付けない（声を邪魔しない・鳴らしすぎない）。

export const PREROLL_SEC = 0.5; // render-explainer.mjs と同じ（最初の場面は 0.5 秒先から始める）
export const LEAD_SEC = 0.3; // 2 つ目からの場面は 0.3 秒先から
export const BOX_PEAK_SEC = 0.22; // 箱の「スナップ」cubic-bezier(.7,0,.2,1)・0.5 秒で、いちばん速く動く所
export const MIN_GAP_SEC = 0.35; // 同じ役の音をこれより近くには置かない

/** 説明の動画の台本（声の長さで延ばしたあと）→ [{ t, role }]（t は動画の頭からの秒・その役の揃え位置） */
export function explainerCues(reel) {
  const cues = [];
  let start = 0;
  reel.scenes.forEach((sc, i) => {
    const shift = i === 0 ? PREROLL_SEC : LEAD_SEC;
    const at = (local) => start + local - shift;
    for (const it of sc.items) {
      if (it.type === 'box') cues.push({ t: at((it.at ?? 0) + BOX_PEAK_SEC), role: 'whoosh.short' });
      else if (it.type === 'art') cues.push({ t: at((it.at ?? 0) + (it.dur || 1)), role: 'land.light' });
      else if (it.type === 'shot' || it.type === 'phone') cues.push({ t: at((it.at ?? 0) + 0.3), role: 'land.light' });
      else if (it.type === 'net' && it.zoom && it.zoom[0] !== it.zoom[1]) cues.push({ t: at((it.at ?? 0) + 0.2), role: 'whoosh.long' }); // 引いて網が見える所に、やわらかい風の音を 1 回
      else if (it.type === 'end') cues.push({ t: start + 0.15, role: 'hit' });
      // 2026-12-03 オーナー「お金かけてる動画に・音もレベル高く」: 会話の吹き出し（自分＝やわらかいボタンの音・本＝指先で触れた音）、
      //   判子のように押す字（stamp）が収まった瞬間、数が数え上がりはじめ（風の音）にも 1 つずつ
      else if (it.type === 'chat') for (const m of it.msgs || []) cues.push({ t: at(m.at ?? 0), role: m.who === 'me' ? 'click' : 'land.light' });
      else if (it.type === 'stamp') cues.push({ t: at((it.at ?? 0) + 0.3), role: 'land.light' });
      else if (it.type === 'count') cues.push({ t: at(it.at ?? 0), role: 'whoosh.long' });
    }
    start += sc.sec;
  });
  return thinCues(cues.filter((c) => c.t >= 0.05 && c.t < start - 0.05));
}

/** 同じ役の音が近すぎるときは後ろを落とす（時刻の順に並べる） */
export function thinCues(cues, gap = MIN_GAP_SEC) {
  const out = [];
  const last = {};
  for (const c of [...cues].sort((a, b) => a.t - b.t)) {
    if (last[c.role] != null && c.t - last[c.role] < gap) continue;
    last[c.role] = c.t;
    out.push({ t: Math.round(c.t * 1000) / 1000, role: c.role });
  }
  return out;
}

/** 置く音を決める: 役ごとの take を順番に使い（同じ音を続けない）、揃え位置（onset / peak）ぶん前から鳴らす。
 *  lock は Earshot の kit.lock.json。返す [{ file, startMs, gainDb }]。知らない役は飛ばす。 */
// baseDb: 声より 10〜12 dB ほど下に（lemo-opuscar・mg-styles-15 の目安・Earshot の take は最大 -1 dBFS に整えてある）
export function placeCues(cues, lock, { baseDb = -4 } = {}) {
  const used = {};
  const out = [];
  for (const c of cues) {
    const role = lock?.roles?.[c.role];
    const takes = role?.takes || [];
    if (!takes.length) continue;
    const n = used[c.role] || 0;
    used[c.role] = n + 1;
    const take = takes[n % takes.length];
    const align = role.align === 'peak' ? take.peak_s : take.onset_s;
    const startMs = Math.max(0, Math.round((c.t - (Number(align) || 0)) * 1000));
    out.push({ file: take.file, startMs, gainDb: (Number(role.level_db) || 0) + baseDb });
  }
  return out;
}

/** アプリの画面を撮った動画: 押した所に click（やわらかいボタンの音）・最後のカードに hit（鐘を 1 回） */
export function screenCues({ taps = [], endAt = null, duration = Infinity } = {}) {
  const cues = taps.filter((t) => Number.isFinite(t)).map((t) => ({ t, role: 'click' }));
  if (Number.isFinite(endAt)) cues.push({ t: endAt + 0.15, role: 'hit' });
  return thinCues(cues.filter((c) => c.t >= 0.05 && c.t < duration - 0.05), 0.25);
}
