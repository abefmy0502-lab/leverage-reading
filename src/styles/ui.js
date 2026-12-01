// 🎨 ui.js — インライン style 用の「単一の真実」。
//
// 本田レビュー対応: 同じ暖色 hex（var(--c-ink) / var(--c-brand) / var(--c-card) …）が 600+ 箇所に
// 直書きされ、btnPrimary / btnGhost / btnDanger が各ファイルで重複定義されていた
// 「個人開発感」を解消する。色は tokens.css の var(--c-*) を指す文字列なので、
// ここを single source として import すれば、値の変更が全画面へ波及する。
//
// 使い方:
//   import { C, btnPrimary, btnGhost, btnDanger } from '../styles/ui';
//   <p style={{ color: C.ink }}>...</p>
//   <button style={btnPrimary}>保存</button>
//   <button style={{ ...btnGhost, minHeight: 40 }}>小さめ</button>  // サイズはspreadで上書き

// 色（tokens.css を参照）。DESIGN.md のトークン名（text / accent / surface …）が正。
// 旧名（ink / brand / card …）は既存コード用の別名で、同じトークンを指す。
export const C = {
  bg: 'var(--bg)',
  surface: 'var(--surface)',
  fill: 'var(--fill)',
  text: 'var(--text)',
  text2: 'var(--text-2)',
  text3: 'var(--text-3)',
  separator: 'var(--separator)',
  border: 'var(--border)',
  accent: 'var(--accent)',
  accentInk: 'var(--accent-ink)',
  accentSoft: 'var(--accent-soft)',
  success: 'var(--success)',
  warning: 'var(--warning)',
  error: 'var(--error)',
  ink: 'var(--c-ink)',
  ink2: 'var(--c-ink-2)',
  ink3: 'var(--c-ink-3)',
  inkSoft: 'var(--c-ink-soft)',
  brand: 'var(--c-brand)',
  brandInk: 'var(--c-brand-ink)',
  card: 'var(--c-card)',
  hairline: 'var(--c-hairline)',
  hairlineStrong: 'var(--c-hairline-strong)',
  soft: 'var(--c-soft)',
  soft2: 'var(--c-soft-2)',
  positive: 'var(--c-positive)',
  positiveSoft: 'var(--c-positive-soft)',
  critical: 'var(--c-critical)',
  criticalSoft: 'var(--c-critical-soft)',
  criticalLine: 'var(--c-critical-line)',
  pageBg: 'var(--color-bg)',
};

// 全画面共通のボタン 3 種。サイズ違い（小さいゴースト等）は spread で上書きする。
// 角丸・余白・押し心地（:active の縮み）は index.css / components.css が拾うよう
// className も付与できるが、ここでは inline-style 利用箇所の統一を最優先する。

const btnBase = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 'var(--space-2)',
  minHeight: 'var(--btn-h)',
  padding: 'var(--space-3) var(--space-4)',
  borderRadius: 'var(--radius)',
  fontFamily: 'inherit',
  fontSize: 'var(--text-body)', // DESIGN: ボタンは 17・600
  fontWeight: 600,
  letterSpacing: '0.01em',
  // 文字を大きくして 2 行になるとき、語の途中（「一言ず／つ」）で割らない。文節の切れ目（withPhraseBreaks の <wbr>）か、
  // それも無いときだけ中で折る（2026-10-11 点検）。
  wordBreak: 'keep-all',
  overflowWrap: 'anywhere',
  cursor: 'pointer',
  border: 'none',
  width: '100%',
};

// 主アクション（アクセント塗り）。DESIGN: 1 画面に 1 つだけ。
export const btnPrimary = {
  ...btnBase,
  background: 'var(--accent)',
  color: 'var(--accent-ink)',
};

// 副アクション（枠線ゴースト）。
export const btnGhost = {
  ...btnBase,
  background: 'transparent',
  // DESIGN §3-2: アクセントは主ボタン・リンク・選択中・入力中だけ。副ボタンの文字は本文色。
  color: 'var(--text)',
  border: '1px solid var(--border)', // 操作部品の枠は 3:1 以上
};

// 文字だけのボタン（リンク風）。
export const btnText = {
  ...btnBase,
  width: 'auto',
  background: 'transparent',
  color: 'var(--accent)',
  padding: '12px 4px',
};

// 破壊的アクション（レンガ色ベタ）。
export const btnDanger = {
  ...btnPrimary,
  background: 'var(--error)',
};

// 押せない主ボタン（SPEC 1-1・2026-09-27 に共通化）。薄く（opacity）せず、面と文字の色で示す。
// 使い方: style={disabled ? btnPrimaryOff : btnPrimary} ＋ disabled 属性。
// 全体の button:disabled{opacity:.4} を打ち消すため opacity: 1 を明示する。
export const btnPrimaryOff = {
  ...btnPrimary,
  background: 'var(--fill)',
  color: 'var(--text-2)',
  opacity: 1,
  cursor: 'default',
};

// 押せない副ボタン（枠線の副ボタンの無効状態）。
export const btnGhostOff = {
  ...btnGhost,
  color: 'var(--text-3)',
  border: '1px solid var(--separator)', // border と borderColor を混ぜない（React の警告・切り替え時の表示崩れ）
  opacity: 1,
  cursor: 'default',
};

// 文字ボタン（リンク風・DESIGN §5 の「文字」）。画面の下のほうの脇役の操作（規約・ログアウト等）も
// 色を変えずにこれを使い、並び順と区切り線で控えめにする。高さ 44・15/600・栗色。
export const btnLink = {
  ...btnText,
  minHeight: 44,
  padding: '0 var(--space-1)',
  fontSize: 'var(--text-sub)',
  fontWeight: 600,
};

// 控えめな文字ボタン（DESIGN §5「控えめな文字ボタン」・2026-10-10）。btnLink と同じ形で色だけ --text-2。
// 同じ場所に栗色の次の一歩（主の文字ボタン・主ボタン）があるときの脇役だけに使う
// （AI 選書の問いのカードの「前の問いに戻る」「このくらいで探して」・トークンを使い切った相談の「新しい相談をはじめる」）。
// 「‹ 戻り先」のシェブロンの見た目の左端を、画面・シートの左端 16 にそろえる負の余白（左の内側 0 のボタンに使う・DESIGN §5）。
export const backChevronPull = 'calc(var(--space-1) / 3 - var(--space-2))';

export const btnLinkQuiet = {
  ...btnLink,
  color: 'var(--text-2)',
};

// 行の中の小さい副ボタン（DESIGN §5: 高さ 44・文字 15・600・内側 8/12・幅は中身）。
// ホームのいま読んでいる本の「メモを書く」・本の詳細の「読む」（2026-10-09 に HomeScreen から移した）。
export const btnRow = {
  ...btnGhost,
  width: 'auto',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 'var(--space-2)',
  padding: 'var(--space-2) var(--space-3)',
  minHeight: 'var(--tap-min)',
  fontSize: 'var(--text-sub)',
};

// 一覧・区画の小さな見出し（「たとえば」「今日」「完了した行動」など）。12/600/--text-2。
export const groupTitle = {
  fontSize: 'var(--text-caption)',
  fontWeight: 600,
  color: 'var(--text-2)',
  margin: 0,
  letterSpacing: '0.02em',
};

// 見出しの後ろに添える「（必須）」「（任意）」（DESIGN §5 入力欄・13/400/--text-2・赤い＊にしない）。
export const fieldNote = {
  fontSize: 'var(--text-meta)',
  fontWeight: 400,
  color: 'var(--text-2)',
  letterSpacing: 0,
  // 「（」の左の空きを詰める（見出しと離れて見えない）。
  fontFeatureSettings: '"palt"',
};

// 知らせ（Toast.jsx）の大きさ（2026-10-11 に Toast.jsx の直書きをここへ集めた）。
//   barMax … 下のバーの最大幅（画面の左右 16 の内側で、広い画面でもこれ以上広げない）
//   hudMin / hudMax … 中央の ✓ の箱の最小・最大幅／hudIcon … ✓ の丸（= --space-12）
export const TOAST_SIZE = { barMax: 420, hudMin: 132, hudMax: 280, hudIcon: 'var(--space-12)' };

// 共通カード面。
// DESIGN: 影なし・枠線で区切る・角丸 12・内側 16。
// 面の副ボタン（2026-10-16 ui-critic「枠の副ボタンが並ぶと Web のフォームに見える」）: btnRow と同じ大きさで、枠の代わりに --fill の面。
// 1 枚のまとまりの中で、行ごとに同じ副ボタンが並ぶところ（ホームのいま読んでいる本の「メモを書く」）に使う。
export const btnTonal = {
  ...btnRow,
  background: 'var(--fill)',
  border: '1px solid transparent',
  color: 'var(--text)',
};

export const card = {
  background: 'var(--surface)',
  border: '1px solid var(--separator)',
  borderRadius: 'var(--radius)',
  padding: 16,
};

// 共通入力欄（iOS ズーム回避で font-size 16px）。
export const input = {
  width: '100%',
  minHeight: 48,
  padding: '12px',
  fontSize: 'max(16px, var(--text-body))', // iOS の入力ズーム防止に 16 以上
  border: '1px solid var(--border)',
  borderRadius: 'var(--radius)',
  background: 'var(--surface)',
  color: 'var(--text)',
  fontFamily: 'inherit',
  boxSizing: 'border-box',
};

// 横に送れるチップの行の右端をふわっと透過させる（まだ続きがあると分かる）マスク。
//   行の最後に幅 8 の空き（間 8 と合わせて右 16）を置いて、送り切ったときに最後のチップを端に付けない
//   （横に送る箱では右の内側余白が効かない・共有のシートの「どの本？」と同じ・2026-10-11 点検）。
export const SCROLL_FADE_MASK = 'linear-gradient(90deg, black 90%, transparent 100%)';
export const scrollFade = { WebkitMaskImage: SCROLL_FADE_MASK, maskImage: SCROLL_FADE_MASK };
// 左端もふわっと消す形（すべての本の状態・フォルダの行）。消す幅は 1.5em（文字と一緒に広がる）。
//   左はいちばん左まで戻しているときは消さない（最初のチップを薄くしない）＝送ったときだけこちらに切り替える。
//   左の内側の余白 12 までは完全に透明（フォルダの見出しの横で送ったチップの字が半分だけ残って「フォルダ図書 2」と
//   続けて読めていた・2026-10-11 第 3 回の採点）→ そこから 1.5em で濃く。
export const SCROLL_FADE_MASK_BOTH = 'linear-gradient(90deg, transparent var(--space-3), black calc(var(--space-3) + 1.5em), black 90%, transparent 100%)';

// 1 つを選ぶ溝と面（iOS のセグメント・DESIGN §5「1 つを選ぶ」・2026-11-18）。
//   溝は --fill、選んだものだけ --seg-on の面＋細い縁。タイマー｜計測・分・読む本の難しさで同じ形。
//   選択肢が多いときは溝の中を grid にして 2 段でもよい（segTrack に gridTemplateColumns を足す）。
export const segTrack = { display: 'flex', gap: 'var(--space-1)', padding: 'var(--space-1)', background: 'var(--fill)', borderRadius: 'var(--radius)' };
export const segOption = (on) => ({
  flex: '1 1 0',
  minWidth: 0,
  minHeight: 'var(--tap-min)',
  border: 'none',
  borderRadius: 'calc(var(--radius) - var(--space-1))',
  background: on ? 'var(--seg-on)' : 'transparent',
  boxShadow: on ? 'inset 0 0 0 1px var(--border)' : 'none',
  color: on ? 'var(--text)' : 'var(--text-2)',
  fontSize: 'var(--text-sub)',
  fontWeight: 600,
  fontFamily: 'inherit',
  whiteSpace: 'nowrap',
  fontVariantNumeric: 'tabular-nums',
  cursor: 'pointer',
});

// 読み上げだけに届く文字（画面には出さない・「（ブラウザで開きます）」など・2026-11-25）。
export const srOnly = {
  position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden',
  clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0,
};
