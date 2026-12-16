// 🧪 お試しモード（開発専用）のサンプルデータ。
// 「半年ほど使い込んだビジネスパーソン」の本棚を再現する。メモは書籍からの
// 引用ではなく、読み手自身の言葉で書いた気づき（著作物の転載を避けるため）。
// 日付は起動時点からの相対（daysAgo）で生成するので、いつ開いても自然に見える。

import { appNow } from '../lib/appNow';

export const DEMO_USER_ID = '00000000-0000-4000-8000-00000000d3e0';

const COLORS = [
  ['#2f4858', '#f6f1e7'], ['#7a3b2e', '#fbeee0'], ['#1f5f5b', '#eef6f3'],
  ['#3d3a6b', '#f1effa'], ['#8a5a14', '#fdf4e3'], ['#274060', '#eaf0f8'],
  ['#5c2a4a', '#f9ecf3'], ['#35553a', '#edf5ea'], ['#6b4b2a', '#f7efe5'],
  ['#44475a', '#f0f0f4'],
];

// 表紙の書名を折り返す。英数字の単語はひとかたまり、日本語は 1 字ずつ折り返せる単位にする。
// 幅は概算（全角 1em・太字の英大文字 0.72em・ほかの半角 0.58em・空白 0.3em）。
const COVER_TITLE_W = 160;
const COVER_TITLE_H = 205;
function unitWidth(u, size) {
  let w = 0;
  for (const ch of u) w += /\s/.test(ch) ? 0.3 : /[A-Z]/.test(ch) ? 0.72 : /[\x21-\x7e]/.test(ch) ? 0.58 : 1;
  return w * size;
}
function wrapTitle(title, size) {
  // 行頭に来てはいけない字（小さいかな・ー・閉じ括弧・句読点）は前の字とひとかたまりにする。
  const units = [];
  // 語のまとまり（カタカナの続き・漢字＋送りがな・ひらがなの続き・英数字）でだけ折り返す（「スタンフォー／ド式」と語の途中で割れていた・2026-11-18 ui-critic）。
  for (const u of title.match(/[A-Za-z0-9.,'!?&:\-]+|\s+|[\p{Script=Katakana}ー]+|\p{Script=Han}+\p{Script=Hiragana}*|\p{Script=Hiragana}+|./gu) || []) {
    if (units.length && /^[ぁぃぅぇぉっゃゅょァィゥェォッャュョー）」』、。・！？]$/.test(u) && !/^\s+$/.test(units[units.length - 1])) units[units.length - 1] += u;
    else units.push(u);
  }
  const lines = [];
  let cur = '';
  for (const u of units) {
    if (/^\s+$/.test(u)) { if (cur) cur += ' '; continue; }
    // 1 単語が 1 行に入らないときだけ、その単語を文字で切る。
    if (unitWidth(u, size) > COVER_TITLE_W) {
      for (const ch of u) {
        if (unitWidth(cur + ch, size) > COVER_TITLE_W && cur.trim()) { lines.push(cur.trim()); cur = ''; }
        cur += ch;
      }
      continue;
    }
    if (unitWidth(cur + u, size) > COVER_TITLE_W && cur.trim()) { lines.push(cur.trim()); cur = ''; }
    cur += u;
  }
  if (cur.trim()) lines.push(cur.trim());
  return lines;
}
function layoutCoverTitle(title) {
  for (let size = 24; size >= 14; size -= 2) {
    const lines = wrapTitle(title, size);
    const maxLines = Math.floor(COVER_TITLE_H / (size * 1.25));
    const tooLongWord = (title.match(/[A-Za-z0-9.,'!?&:\-]+|[\p{Script=Katakana}ー]+|\p{Script=Han}+\p{Script=Hiragana}*/gu) || []).some((w) => unitWidth(w, size) > COVER_TITLE_W);
    if (lines.length <= maxLines && !tooLongWord) return { lines, size };
  }
  const size = 14;
  return { lines: wrapTitle(title, size).slice(0, Math.floor(COVER_TITLE_H / (size * 1.25))), size };
}

// 表紙は外部画像を使わず SVG を data URI で描く（オフラインでも本棚らしく見せる）。
// 2026-10-16: 内側の枠をやめ、左上に明朝の書名と短い線・下に著者・左に細い背の影（本の形に見せる）。
// 組み方は 1 つにそろえ、本ごとに変えるのは地の色だけ（組み方を混ぜると作り物に見えた・ui-critic 第 2 回）。
// 🏪 ストアの画像を撮るとき（scripts/appstore-shots.mjs）だけ、本物の表紙を書名で渡せる（window.__ORIME_DEMO_COVERS・2026-11-29）。
export function realDemoCover(title) {
  try { return (globalThis.__ORIME_DEMO_COVERS && globalThis.__ORIME_DEMO_COVERS[title]) || null; } catch { return null; }
}

export function coverSvg(title, author, i) {
  const real = realDemoCover(title);
  if (real) return real;
  const [bg, fg] = COLORS[i % COLORS.length];
  const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const { lines, size } = layoutCoverTitle(title);
  const lineH = Math.round(size * 1.25);
  const top = 44 + size;
  const titleSvg = lines.map((l, idx) =>
    `<text x="22" y="${top + idx * lineH}" font-size="${size}" font-weight="700" fill="${fg}" font-family="serif" letter-spacing="0.02em">${esc(l)}</text>`,
  ).join('');
  const lastBase = top + (lines.length - 1) * lineH;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300" viewBox="0 0 200 300">` +
    `<rect width="200" height="300" fill="${bg}"/>` +
    `<rect x="22" y="${lastBase + 16}" width="28" height="2" fill="${fg}" fill-opacity="0.7"/>` +
    // 背（左の細い影と、その右の淡い光）
    `<rect x="0" y="0" width="7" height="300" fill="#000" fill-opacity="0.16"/>` +
    `<rect x="7" y="0" width="1" height="300" fill="#fff" fill-opacity="0.08"/>` +
    titleSvg +
    `<text x="22" y="268" font-size="12" fill="${fg}" fill-opacity="0.85" font-family="sans-serif" letter-spacing="0.06em">${esc(author)}</text>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// &today=YYYY-MM-DD（appNow）で日付を差し替えたときは、その日から数える（月末・12 月の写真で共有の確認用）。
const iso = (daysAgo, hour = 21) => {
  const d = appNow();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, (daysAgo * 7) % 60, 0, 0);
  return d.toISOString();
};
const dateOnly = (daysAgo) => iso(daysAgo).slice(0, 10);

// [title, author, isbn, status, startedDaysAgo, doneDaysAgo, rating, purpose, tags]
const BOOKS = [
  ['レバレッジ・リーディング', '本田直之', '9784492555938', 'done', 190, 182, 5,
    '読んだ本を仕事の成果に変えるやり方を知りたい', ['読書術']], // 前の版の自由なタグ → フォルダ「読書術」へ移る
  ['イシューからはじめよ', '安宅和人', '9784862760852', 'done', 160, 150, 5,
    '会議や企画で「何を考えるべきか」を外さないようにしたい', ['思考法・問題解決']],
  ['エッセンシャル思考', 'グレッグ・マキューン', '9784761270438', 'done', 130, 121, 4,
    '仕事を抱えすぎて手が回らない状態を抜け出したい', []], // 分野なし → 書名から分野が自動で付く
  ['人を動かす', 'D・カーネギー', '9784422100517', 'done', 110, 98, 5,
    'チームのメンバーとの関係をよくしたい', ['マネジメント', '会社の課題図書']], // 前の版のタグ → 分野「リーダーシップ・人材育成」＋フォルダ「会社の課題図書」
  ['嫌われる勇気', '岸見一郎・古賀史健', '9784478025819', 'done', 90, 80, 4,
    '人の評価を気にしすぎる自分を変えたい', ['心の持ち方', '人の心理']], // 前の版の分野の名前 → 「心理学・行動経済学」に置きかわる（2026-11-17）
  ['アウトプット大全', '樺沢紫苑', '9784864106368', 'done', 70, 64, 4,
    '学んだことを忘れずに使えるようにしたい', []], // 自動で「伝える力」
  ['数値化の鬼', '安藤広大', '9784478114445', 'reading', 20, null, 0,
    'チームの成果をきちんと測って伸ばしたい', []], // 自動で分野が付く
  ['1兆ドルコーチ', 'エリック・シュミット', '9784478107249', 'reading', 9, null, 0,
    '1on1 でメンバーの力を引き出せるようになりたい', ['リーダーシップ・人材育成']],
  ['LIFE SHIFT', 'リンダ・グラットン', '9784492533871', 'before', null, null, 0, '', []], // 自動で「キャリア・働き方」
  ['チーズはどこへ消えた？', 'スペンサー・ジョンソン', '9784594025551', 'want', null, null, 0, '', ['小説・教養']],
  // 2026-10-11: 分野を 4 つの大分類に作り直したので、教養・楽しむ・暮らしの本も（記録の「分野」が 4 つにまたがる）
  ['サピエンス全史', 'ユヴァル・ノア・ハラリ', '9784309226712', 'done', 60, 45, 4, '人類の歩みから、いまの社会の見方を広げたい', ['小説・教養']],
  ['スタンフォード式 最高の睡眠', '西野精治', '9784763135612', 'want', null, null, 0, '', ['習慣・自己管理']],
];
export const DEMO_BOOKS = BOOKS; // お気に入りの著者の本（demoFetch.js の author_books）で使う

// 読書準備・AI の出力が入っている本（編集画面の「以前の AI 解析」「AI 選書から引き継いだ内容」
// 「読書計画シート」「この本のAI まとめ」を、お試しモードでも確かめられるように）。
const BOOK_EXTRAS = {
  'LIFE SHIFT': {
    source_query: '40代からのキャリアの考え方を知りたい',
    current_challenge: 'いまの会社で定年まで働くイメージが持てない',
    hypothesis: '人生を複数のステージで考える視点が身につく',
    book_reason: '長く働く時代の「無形の資産」の育て方を、具体的な事例で考えられるため。',
    ai_analysis: '## 🧭 この本の核心\n寿命が延びると、教育→仕事→引退の3段階では足りなくなる。\n\n## 🔑 キーコンセプト\n- 無形の資産（スキル・健康・人間関係）\n- マルチステージの人生',
  },
  '1兆ドルコーチ': {
    ai_strategy: '## 🎯 重点的に読む箇所\n- 第2章 1on1 の進め方\n\n## ⏩ 流し読みでよい箇所\n- 第5章 チームファースト',
  },
  // 読了にしたあとの「読む前に書いたこと」（得たいこと＋仮説）の確認用（2026-10-11）
  '数値化の鬼': {
    hypothesis: '数字で目標を決めれば、チームの動きが速くなるのでは',
  },
  'イシューからはじめよ': {
    ai_summary: '報告や企画は「決めてほしいこと」から話す。分析の前にストーリーラインを作る。',
  },
};

// &related=messy（2026-10-04）: AI が崩して書いた「関連書籍」。見本の書誌（SEARCH_CATALOG）にある本は
// 『GRIT やり抜く力』『思考の整理学』『7つの習慣』だけ。読書計画シートを作るとき（demoFetch.js）と保存済みのシートで共通。
export const DEMO_MESSY_RELATED = [
  '## 📚 関連書籍',
  '### 1. 『GRIT やり抜く力』- アンジェラ・ダックワース',
  '長いステージを走り切る粘り強さを、習慣として育てる考え方が補えます。',
  '### 2. 『SMALL ACTIONS, BIG RESULTS』関連 または『思考の整理学』 - 外山滋比古',
  '学び直しの時間を、自分の考えにまとめる力につなげられます。',
  '### 3. 7つの習慣 - スティーブン・R・コヴィー',
  '自分で選んで動く「主体性」の考え方を、働き方の見直しに使えます。',
  '### 4. 1日1行の読書術 - 架空太郎',
  '毎日少しずつ読み進める方法が分かります。',
].join('\n');

// [bookIndex | null, page, text, daysAgo, tags, recallCount]
const MEMOS = [
  [0, 32, '読書は「投資」。1冊から1つでも行動が変われば元は取れる。全部覚えようとしなくていい。', 188, ['読書術'], 2],
  [0, 58, '目的を決めてから読むと、必要なところが勝手に目に入ってくる。読む前に「この本で何を解決したいか」を一行書く。', 186, [], 1],
  [0, 120, '読んだあとに自分用のメモを作り、何度も見返すのが本番。本を読むのは準備にすぎない。', 183, [], 0],
  [1, 25, '答えを出す前に「本当に答えるべき問い（イシュー）」かを確かめる。忙しさの大半は、解かなくていい問いに取り組んでいることから来る。', 158, ['思考法'], 2],
  [1, 47, 'よいイシューの条件は「本質的な選択肢であること」「深い仮説があること」「答えを出せること」。', 156, [], 1],
  [1, 88, '分析の前にストーリーラインと絵コンテを作る。どんなグラフがあれば結論を言えるかを先に考える。', 152, ['仕事術'], 0],
  [1, null, '部長への報告で、結論より経緯を先に話してしまう癖がある。「この報告で決めてほしいことは何か」から話す。', 151, [], 0],
  [2, 18, '「全部やる」はできない。やらないことを決めることが、いちばん大事な仕事。', 128, ['仕事術'], 3],
  [2, 64, '頼まれごとに即答しない。「確認して返事します」と一度持ち帰ると、断る余地が生まれる。', 126, [], 1],
  [2, 102, '迷ったら「絶対にやりたい」と思えないものは、すべて「やらない」にする（90点ルール）。', 124, [], 0],
  [2, 150, '予定を詰めすぎない。予備の時間（バッファ）を最初からカレンダーに入れておく。', 122, ['時間'], 0],
  [3, 30, '人は自分が重要だと感じたいもの。相手の名前を覚えて呼ぶだけで関係が変わる。', 108, ['コミュニケーション'], 2],
  [3, 76, '批判しても人は変わらない。まず相手の立場で「なぜそうしたのか」を考える。', 105, [], 1],
  [3, 142, '人に動いてもらうには、命令ではなく質問で。「どうすればうまくいくと思う？」と聞く。', 101, ['マネジメント'], 0],
  [3, null, '後輩の資料のミスを、みんなの前で指摘してしまった。次は1対1で、先によかった点から伝える。', 99, [], 0],
  [4, 40, '他人の課題と自分の課題を分ける。相手が自分をどう評価するかは「相手の課題」。', 88, ['心理学'], 2],
  [4, 132, '承認を求めて生きると、他人の人生を生きることになる。貢献している感覚があれば、それで十分。', 84, [], 1],
  [4, 210, '「いま、ここ」に集中する。過去の失敗も、将来の不安も、今日やることを変えない。', 81, [], 0],
  [5, 22, 'インプットとアウトプットの黄金比は 3:7。読んだら話す・書く・行動する。', 68, ['読書術', '習慣'], 1],
  [5, 71, '2週間に3回使った情報は記憶に残る。読んだ内容は、その週のうちに誰かに話す。', 66, ['習慣'], 0],
  [5, 180, '寝る前の15分は記憶のゴールデンタイム。1日の学びを3行で書いてから寝る。', 65, [], 0],
  [6, 15, '「頑張ります」は計測できない。行動を「数」で決める（例：週に3件、先方に電話する）。', 18, ['マネジメント'], 0],
  [6, 48, '結果の数字より、それを生む行動の数字（KPI）を見る。行動量が足りないのか、やり方が悪いのかを分けて考える。', 14, [], 0],
  [6, null, 'チームの週次ミーティングで「件数」だけでなく「次の一週間で何件やるか」を各自に言ってもらう。', 12, [], 0],
  // 『人を動かす』p.142 と同じ考え（「本と本がつながる」＝つながるメモの確認用・2026-10-01）。
  [7, 33, 'よいマネージャーは答えを与えない。命令ではなく質問で、「どうすればうまくいくと思う？」と考えさせる。', 7, ['マネジメント'], 0],
  [7, 61, '1on1 は仕事の話の前に、相手の近況や家族の話から始める。人として関心を持っていることを伝える。', 5, ['コミュニケーション'], 0],
  [7, 95, 'チームの勝利が最優先。個人の手柄より、チームが勝つための判断をする。', 2, [], 0],
  [null, null, '会議で意見が割れたときは「そもそも何を決める会議か」を最初に確認すると早く終わる。', 60, ['仕事術'], 0],
  [null, null, '上司に相談するときは、選択肢を2つ用意して「私はAがいいと思います」まで言う。', 45, ['仕事術'], 0],
  [null, null, '忙しい週ほど、朝の15分で「今日やらないこと」を決めると夕方に余裕が残る。', 30, ['時間'], 0],
];

// [bookIndex, text, done, daysAgo, priority, deadlineInDays | null]
const ACTIONS = [
  [0, '本を読む前に「解決したいこと」を一行書く', true, 180, 'medium', null],
  [1, '報告は「決めてほしいこと」から話す', true, 150, 'high', null],
  [1, '企画書を作る前に、結論のストーリーを箇条書きで作る', false, 148, 'medium', 5],
  [2, '頼まれごとは一度「確認して返事します」と持ち帰る', true, 125, 'high', null],
  [2, 'カレンダーに毎日30分のバッファを入れる', false, 120, 'medium', 2],
  [3, '後輩へのフィードバックは1対1で、よかった点から伝える', true, 98, 'high', null],
  [4, '人の評価が気になったら「これは誰の課題？」と自分に聞く', true, 80, 'low', null],
  [5, '読んだ本の内容を、その週のうちに誰かに話す', false, 64, 'medium', 1],
  [6, '週次ミーティングで各自の行動目標を「数」で言ってもらう', false, 12, 'high', 4],
  [7, '次の1on1 は近況の話から始める', false, 5, 'medium', 3],
];

export function buildSeed(scenario) {
  const now = new Date().toISOString();
  const db = {
    books: [], book_tags: [], book_collections: [], actions: [], book_memos: [],
    chat_messages: [], theme_reports: [], advisor_sessions: [], push_subscriptions: [],
    analytics_events: [], feedback: [], account_deletion_requests: [], ai_token_lots: [],
    subscriptions: [{
      user_id: DEMO_USER_ID, status: 'active', provider: 'demo', price_id: 'orime_annual', // 設定の「プラン」は年額プラン
      // 次回更新は 4 か月先（30 日以内だとホームに「更新の前の 1 行」が出る＝?demo=renewal で確かめる・2026-10-22）。
      current_period_end: iso(-120), created_at: iso(200), updated_at: now,
    }],
  };
  const jstMonth = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 7);
  // &plan=monthly: 月額プランの人（設定の「年額プランに変える」の確認用・2026-10-20）。
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('plan') === 'monthly') {
    db.subscriptions[0].price_id = 'orime_monthly';
  }
  // ?demo=freenew: 新規ユーザーで、契約なし（無料プラン・初回ガイドから）。
  //   &ocr=used: 今月の写真から書き起こし 10 回を使い切った新規ユーザー（初回ガイドの「本のページを撮る」で 0 回の確認用・2026-10-02）。
  if (scenario === 'freenew') {
    db.subscriptions = [];
    db.ai_usage = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('ocr') === 'used'
      ? [{ user_id: DEMO_USER_ID, period_month: `freeocr-${jstMonth}`, calls: 10, cost_mjpy: 0 }]
      : [];
    return db;
  }
  if (scenario === 'new') return db;
  // ?demo=free: 本もメモもある、契約なしの人（無料プラン＝相談だけ AI・毎月 30 トークン）。
  if (scenario === 'free') { db.subscriptions = []; db.ai_usage = []; }
  // ?demo=freegrown: 無料プランで、自分のメモが 10 件以上たまった人（相談のいちばん上の「相談相手が育ってきました」
  //   ＝7 日間無料をすすめる案内の確認用・lib/trialNudge.js）。ほかのシナリオでは、この案内は閉じたものとして出さない。
  //   &trial=off で「無料期間はもう使えない人」の文（「プランを見る」）。
  if (scenario === 'freegrown') { db.subscriptions = []; db.ai_usage = []; }
  // ?demo=freeused: 無料プランで今月の 30 トークンを使い切った人（案内と有料プランの画面の確認用）。
  //   &joined=new: はじめの月の人（60 トークンを使い切った・来月は 30 に戻る）。
  if (scenario === 'freeused') {
    db.subscriptions = [];
    const firstMonth = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('joined') === 'new';
    db.ai_usage = [{ user_id: DEMO_USER_ID, period_month: `free-${jstMonth}`, calls: firstMonth ? 6 : 3, cost_mjpy: firstMonth ? 18000 : 9000 }];
  }
  // 🔁 &back=1: 先月の無料のトークンを使い切った人（ホームの「今月の相談が戻りました」・月のはじめの 7 日間だけ＝&today=2026-11-02 など）。
  if (scenario === 'free' && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('back') === '1') {
    const [yy, mm] = new Date(appNow().getTime() + 9 * 3600 * 1000).toISOString().slice(0, 7).split('-').map(Number);
    const prev = mm === 1 ? `${yy - 1}-12` : `${yy}-${String(mm - 1).padStart(2, '0')}`;
    db.ai_usage = [...(db.ai_usage || []), { user_id: DEMO_USER_ID, period_month: `free-${prev}`, calls: 3, cost_mjpy: 9000 }];
  }
  // 📷 無料プランの写真から書き起こし（毎月 10 回・'freeocr-YYYY-MM'）。無料プランの人は今月 2 回使った（あと 8 回）。
  //   &ocr=used: 今月の 10 回を使い切った（「11月1日に戻ります」と、押すと有料プランの画面が開くことの確認用）。
  if (['free', 'freeused', 'freegrown'].includes(scenario)) {
    const ocrUsed = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('ocr') === 'used';
    db.ai_usage = [...(db.ai_usage || []), { user_id: DEMO_USER_ID, period_month: `freeocr-${jstMonth}`, calls: ocrUsed ? 10 : 2, cost_mjpy: 0 }];
  }
  // ?demo=renewal: 年額プランの更新まで 20 日（ホームの「年額プランの更新まで 20 日。この 1 年で、…」の確認用・2026-10-22）。
  if (scenario === 'renewal') db.subscriptions[0] = { ...db.subscriptions[0], price_id: 'orime_annual', current_period_end: iso(-20) };
  // ?demo=paywall: 使い込んだデータのまま、購読だけ無い（有料プランの画面の確認用）。
  if (scenario === 'paywall') db.subscriptions = [];
  // ?demo=trial: 7 日間無料の途中（あと 5 日・150 トークンのうち 40 を使った）。
  // ?demo=trialout: 7 日間無料の途中で 150 トークンを使い切った（無料期間が終わる日の案内の確認用）。
  if (scenario === 'trial' || scenario === 'trialout') {
    const end = iso(-5);
    db.subscriptions[0] = { ...db.subscriptions[0], period_type: 'trial', current_period_end: end };
    const endDay = new Date(Date.parse(end) + 9 * 3600 * 1000).toISOString().slice(0, 10);
    db.ai_usage = [{ user_id: DEMO_USER_ID, period_month: `trial-${endDay}`, calls: scenario === 'trialout' ? 15 : 4, cost_mjpy: scenario === 'trialout' ? 45000 : 12000 }];
  }
  // ?demo=limit: 今月の 800 トークンを使い切った人（上限の案内の確認用）。
  if (scenario === 'limit') {
    db.ai_usage = [{ user_id: DEMO_USER_ID, period_month: jstMonth, calls: 80, cost_mjpy: 240000 }];
  }
  // ?demo=tokens: 今月の 800 トークンを使い切り、買い足した分が 120 トークン残っている人。
  if (scenario === 'tokens') {
    db.ai_usage = [{ user_id: DEMO_USER_ID, period_month: jstMonth, calls: 98, cost_mjpy: 294000, lot_tokens: 180 }];
    db.ai_token_lots = [{
      id: '00000000-0000-4000-8000-0000000d0001', user_id: DEMO_USER_ID, tokens_total: 300, tokens_left: 120,
      source: 'iap', transaction_id: 'demo-seed', product_id: 'orime_tokens_300', environment: 'sandbox',
      purchased_at: iso(30), expires_at: null,
    }];
  }

  const bookIds = BOOKS.map((_, i) => `00000000-0000-4000-8000-0000000b00${String(i).padStart(2, '0')}`);
  BOOKS.forEach(([title, author, isbn, status, started, done, rating, purpose, tags], i) => {
    const createdDays = (started ?? 30 - i) + 3;
    db.books.push({
      id: bookIds[i], user_id: DEMO_USER_ID, title, author, isbn, asin: '',
      cover: coverSvg(title, author, i), cover_isbn: 'manual', added_via: 'search',
      status, rating,
      start_date: started != null ? dateOnly(started) : null,
      done_date: done != null ? dateOnly(done) : null,
      invest_purpose: purpose, current_challenge: '', hypothesis: '', book_reason: '',
      ai_analysis: '', ai_strategy: '', leverage_memo: '', ai_summary: '', roi_summary: '',
      source_query: '', current_page: null, total_pages: 240, progress_unit: null, archived_at: null,
      created_at: iso(createdDays), updated_at: iso(done ?? started ?? createdDays),
      ...(BOOK_EXTRAS[title] || {}),
    });
    tags.forEach((tag) => db.book_tags.push({
      id: `${bookIds[i]}-t-${tag}`, book_id: bookIds[i], user_id: DEMO_USER_ID, tag_name: tag,
    }));
  });
  // 🗂 本人が作ったフォルダ（本の詳細のフォルダの行・すべての本のフォルダのチップの確かめ用・2026-10-11）
  // 📖 どこまで読んだか（2026-11-26）: 『1兆ドルコーチ』は p.120 / 320。🗄 アーカイブ: 『スタンフォード式 最高の睡眠』（&archive=none で無し）
  db.books.forEach((b) => { if (b.title === '1兆ドルコーチ') { b.current_page = 120; b.total_pages = 320; b.progress_unit = 'page'; } });
  if (typeof window === 'undefined' || new URLSearchParams(window.location.search).get('archive') !== 'none') {
    db.books.forEach((b) => { if (b.title === 'スタンフォード式 最高の睡眠') b.archived_at = iso(3); });
  }
  //   &rated=reading: 読書中の『数値化の鬼』に★4（評価済みの本を読了にした直後＝送り先が「読了を写真で共有」の確かめ用）
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('rated') === 'reading') {
    db.books.forEach((b) => { if (b.title === '数値化の鬼') b.rating = 4; });
  }
  //   &folders=none: フォルダが 1 つも無い人（前の版のタグからフォルダへ移る言葉も外す・フォルダに入れるシートの 0 件の確かめ用）
  const noFolders = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('folders') === 'none';
  if (noFolders) db.book_tags = db.book_tags.filter((t) => !['読書術', '会社の課題図書'].includes(t.tag_name));
  const FOLDERS = noFolders ? {} : { 'イシューからはじめよ': ['読み返したい'], '人を動かす': ['読み返したい'], 'サピエンス全史': ['読み返したい'], '1兆ドルコーチ': ['会社の課題図書'] };
  db.books.forEach((b) => (FOLDERS[b.title] || []).forEach((name) => db.book_collections.push({
    id: `${b.id}-c-${name}`, book_id: b.id, user_id: DEMO_USER_ID, collection_name: name, created_at: b.created_at,
  })));

  // &related=messy: 『1兆ドルコーチ』の保存済みの読書計画シートに、崩れた関連書籍がある人（2026-10-04）。
  //   2 冊を混ぜた行・『』の無い行・実在しない本。開くと書誌で確かめて 1 冊の『』の行に直すか消す（App.jsx の repair）。
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('related') === 'messy') {
    db.books.forEach((b) => {
      if (b.title === '1兆ドルコーチ') b.ai_strategy = `${b.ai_strategy}\n\n${DEMO_MESSY_RELATED}`;
      // 以前の AI 解析（書誌で確かめていない）に本を挙げる節がある人。画面ではこの節を出さない。
      if (b.title === 'LIFE SHIFT') b.ai_analysis = `${b.ai_analysis}\n\n## 📚 関連書籍\n### 1. 『100年時代の人生戦略ノート』- 架空花子\n人生の段階を書き出すワークが付いています。`;
    });
  }

  // &related=legacyonly: 以前の AI 解析が関連書籍の節だけの人（畳みごと出さないことの確認用・2026-10-04）
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('related') === 'legacyonly') {
    db.books.forEach((b) => {
      if (b.title === 'LIFE SHIFT') b.ai_analysis = '## 📚 関連書籍\n### 1. 『100年時代の人生戦略ノート』- 架空花子\n人生の段階を書き出すワークが付いています。';
    });
  }

  // &brief=made: 『LIFE SHIFT』に「この本で学べること」を作ってある（作り直し・畳む見出しの確認用・2026-10-08）。
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('brief') === 'made') {
    db.books.forEach((b) => {
      if (b.title === 'LIFE SHIFT') {
        b.ai_brief = [
          '## 概要',
          '100年生きる時代には、「教育→仕事→引退」の3つのステージで考える人生設計は成り立たなくなる。お金に換えられない資産を育て、複数のステージを行き来する生き方が要になる。',
          '',
          '## 学べること',
          '- スキル・健康・人間関係を、お金に換えられない資産として育てる考え方（『第4章 見えない「資産」――お金に換算できないもの』）',
          '- 複数のステージを行き来する生き方と、その準備のしかた（『第6章 新しいステージ――選択肢の多様化』）',
          '- 具体的な人物のシナリオで人生設計を考える方法（『第5章 新しいシナリオ――可能性を広げる』）',
          '',
          '## 仮説の例',
          '- 学び直しの時間をつくれば、次のステージの準備が進むのでは',
          '- 家族との時間の使い方を見直せば、人生設計の考え方が変わるのでは',
        ].join('\n');
      }
    });
  }

  // ?demo=planempty: 積読の『LIFE SHIFT』に得たいこと・課題・仮説・シートがまだ無い人
  //   （積読の「この本について」がカードで出る形の確認用・2026-10-02）。
  if (scenario === 'planempty') {
    db.books.forEach((b) => {
      if (b.title === 'LIFE SHIFT') Object.assign(b, { invest_purpose: '', current_challenge: '', hypothesis: '', ai_strategy: '', ai_analysis: '' });
    });
  }

  // ?demo=nomemo: 本はあるが、メモも行動もまだ無い人（相談・ホームの「メモ 0 件」の確認用）。
  if (scenario === 'nomemo') return db;

  MEMOS.forEach(([bi, page, text, daysAgo, tags, recallCount], i) => {
    db.book_memos.push({
      id: `00000000-0000-4000-8000-0000000c${String(i).padStart(4, '0')}`,
      user_id: DEMO_USER_ID,
      book_id: bi == null ? null : bookIds[bi],
      source_type: bi == null ? 'personal' : 'book',
      page_number: page, text, photo_path: null, tags,
      last_recalled_at: recallCount > 0 ? iso(Math.max(1, daysAgo - 20)) : null,
      recall_count: recallCount,
      created_at: iso(daysAgo), updated_at: iso(daysAgo),
    });
  });

  // ?demo=recalldone: 思い出しカードを今日の分まで答え終えた人（すべてのメモを昨日「覚えた」・次に出るのは 2 日後）。
  //   本のまとめ・AI まとめ（端末の中で数える派生のメモ）も出さない＝思い出しカードの「ここまで」の確認用。
  // ?demo=recalllast: 同じだが、思い出しカードが 1 枚だけ残っている人（最後の 1 枚を答えたときの確認用）。
  if (scenario === 'recalldone' || scenario === 'recalllast') {
    db.book_memos.forEach((m) => { m.recall_count = Math.max(1, m.recall_count || 0); m.last_recalled_at = iso(1); });
    db.books.forEach((b) => { b.ai_summary = ''; b.roi_summary = ''; b.leverage_memo = ''; });
    if (scenario === 'recalllast' && db.book_memos[0]) db.book_memos[0].last_recalled_at = iso(30);
  }

  // ?demo=onebook: メモ（カード式）がある本が 1 冊だけの人（答え方「本ごとに」で並べる本が 2 冊に満たず、
  //   「まとめて」で答える流れの確認用・ai.js の pickPerspectiveBooks）。学び（personal）は残す。
  if (scenario === 'onebook') {
    const keep = bookIds[BOOKS.findIndex(([t]) => t === 'エッセンシャル思考')];
    db.book_memos = db.book_memos.filter((m) => m.book_id == null || m.book_id === keep);
  }

  // ?demo=noreading: 本もメモもあるが、いま読んでいる本が 0 冊の人（ホームの「いま読んでいる本」の欄が「＋ 本を追加」の 1 行だけになる確認用・2026-10-01）。
  if (scenario === 'noreading') {
    db.books.forEach((b) => { if (b.status === 'reading') b.status = 'before'; });
  }
  // ?demo=noreadingdone: 読書中も積読も無い人（「最近読み終えた本」の確認用）。
  // ?demo=noreadingnone: 読みたいの本しか無い人（2026-11-25 から「読みたい本」＋「読み始める」の確認用）。
  if (scenario === 'noreadingdone') {
    db.books.forEach((b) => { if (b.status === 'reading' || b.status === 'before') b.status = 'want'; });
  }
  if (scenario === 'noreadingnone') {
    db.books.forEach((b) => { b.status = 'want'; });
  }

  // ?demo=longmemo: 『1兆ドルコーチ』の先頭（ページ順で最初）に長いメモが 1 件ある人（メモカードの長文の確認用）。
  if (scenario === 'longmemo') {
    const bi = BOOKS.findIndex(([t]) => t === '1兆ドルコーチ');
    db.book_memos.push({
      id: '00000000-0000-4000-8000-0000000cffff',
      user_id: DEMO_USER_ID, book_id: bookIds[bi], source_type: 'book',
      page_number: 3, photo_path: null, tags: ['マネジメント', 'コミュニケーション'],
      text: 'ビル・キャンベルは、1on1 をいつも仕事の話から始めなかった。家族のこと、週末のこと、最近気になっていること。相手を「役割」ではなく「人」として見ていると伝わってはじめて、本当の課題が出てくる。\n\n自分の 1on1 は、最初の 1 分で進捗の確認に入ってしまう。これでは相手は報告しかしない。来週から、最初の 5 分は仕事以外の話を聞くと決める。聞いたことはメモに残し、次の 1on1 でその続きを聞く。\n\nもう 1 つ。キャンベルは「チームが第一」を繰り返した。個人の成果より、チームがうまく回ることを先に考える。評価面談でも、この人がチームのために何をしたかを必ず聞く。',
      last_recalled_at: null, recall_count: 0,
      created_at: iso(2), updated_at: iso(2),
    });
  }

  ACTIONS.forEach(([bi, text, done, daysAgo, priority, deadlineIn], i) => {
    db.actions.push({
      id: `00000000-0000-4000-8000-0000000a${String(i).padStart(4, '0')}`,
      user_id: DEMO_USER_ID, book_id: bookIds[bi], text, done, priority,
      deadline: deadlineIn != null ? dateOnly(-deadlineIn) : null,
      recurrence: null, source_memo_id: null, source_page: null, reflection: '',
      completed_at: done ? iso(Math.max(1, daysAgo - 3)) : null,
      notify_at: null, scheduled_for: null,
      created_at: iso(daysAgo), updated_at: iso(daysAgo),
    });
  });

  // ?demo=acted: 2 日前に完了した行動に、ふりかえりが書いてある人（相談例の「やってみた「…」、次はどうする？」の確認用）。
  if (scenario === 'acted') {
    const a = db.actions.find((x) => x.done);
    if (a) { a.reflection = '結論から話したら、報告が 5 分で終わった'; a.completed_at = iso(2); a.updated_at = iso(2); }
  }

  // ?demo=overdue: 期限を過ぎた行動が 3 件と、今日が期限の行動が 1 件ある人（行動タブの確認用）。
  if (scenario === 'overdue') {
    [['上司への報告を、結論から 3 行で送る', -3], ['週次の振り返りを 15 分だけやる', -2], ['読んだ本を 1 冊、同僚にすすめる', -1], ['朝いちばんに今日の一番大事な仕事を書く', 0]]
      .forEach(([text, deadlineIn], i) => db.actions.push({
        id: `00000000-0000-4000-8000-0000000a9${String(i).padStart(3, '0')}`,
        user_id: DEMO_USER_ID, book_id: bookIds[i % 3], text, done: false, priority: 'medium',
        deadline: dateOnly(-deadlineIn), recurrence: null, source_memo_id: null, source_page: null,
        reflection: '', completed_at: null, notify_at: null, scheduled_for: null,
        created_at: iso(7), updated_at: iso(7),
      }));
  }

  // ?demo=alldone: やることが全部終わっている人（行動タブの「やることはすべて完了しています」の確認用・2026-10-04）。
  if (scenario === 'alldone') {
    db.actions.forEach((x) => { if (!x.done) { x.done = true; x.completed_at = iso(1); x.updated_at = iso(1); } });
  }
  // ?demo=recurring: 毎週の行動がある人（完了したときの「完了。次回は来週」の確認用・2026-10-04）。
  if (scenario === 'recurring') {
    db.actions.push({
      id: '00000000-0000-4000-8000-0000000ab001',
      user_id: DEMO_USER_ID, book_id: bookIds[0], text: '金曜の夕方に、今週の学びを 3 行で書く', done: false, priority: 'medium',
      deadline: dateOnly(-1), recurrence: 'weekly', source_memo_id: null, source_page: null,
      reflection: '', completed_at: null, notify_at: null, scheduled_for: null,
      created_at: iso(7), updated_at: iso(7),
    });
  }

  // ⏱ 読書の時間（集中モード・2026-10-09）。『数値化の鬼』は今日の朝に 20 分・きのう 45 分・3 日前 30 分
  //   （＝おわったときの「この本で これまで …」と、写真で共有の雑誌の「読書 20 分」の確認用）。
  //   開始の時刻は端末の日付（&today= があればその日）から数える。
  db.reading_sessions = [];
  const sessionAt = (daysAgo, hour, minutes) => {
    const d = appNow();
    d.setDate(d.getDate() - daysAgo);
    d.setHours(hour, 10, 0, 0);
    if (daysAgo === 0 && d.getTime() > appNow().getTime()) d.setTime(appNow().getTime() - (minutes + 60) * 60 * 1000);
    return { started_at: d.toISOString(), ended_at: new Date(d.getTime() + minutes * 60 * 1000).toISOString(), seconds: minutes * 60 };
  };
  const focusBook = db.books.find((b) => b.title === '数値化の鬼');
  if (focusBook) {
    [[0, 7, 20, 'timer'], [1, 21, 45, 'count'], [3, 22, 30, 'timer']].forEach(([daysAgo, hour, minutes, mode], i) => {
      db.reading_sessions.push({ id: `00000000-0000-4000-8000-0000000e${String(i).padStart(4, '0')}`, user_id: DEMO_USER_ID, book_id: focusBook.id, mode, created_at: iso(daysAgo), ...sessionAt(daysAgo, hour, minutes) });
    });
  }
  // 記録の「読書の時間」（2026-10-10）の確認用に、ほかの日・ほかの本の回も（今日の回は『数値化の鬼』だけのまま
  //   ＝集中モードの「今日 N 分」と写真で共有の「読書 20 分」は変えない）。週・分類（タグ）・本ごとが見えるように約 12 週に散らす。
  //   [書名, [[何日前, 時, 分], …]]
  const HISTORY = [
    ['イシューからはじめよ', [[157, 22, 40], [155, 21, 30], [152, 7, 25]]],
    ['エッセンシャル思考', [[128, 22, 30], [125, 22, 20]]],
    ['嫌われる勇気', [[83, 22, 35], [82, 22, 40], [80, 21, 50]]],
    ['アウトプット大全', [[70, 21, 30], [69, 22, 25], [67, 21, 45], [66, 7, 20], [64, 21, 55]]],
    ['数値化の鬼', [[20, 7, 15], [18, 7, 25], [15, 22, 30], [12, 7, 20], [10, 7, 15], [7, 22, 40], [5, 7, 20]]],
    ['1兆ドルコーチ', [[9, 22, 30], [8, 22, 45], [6, 21, 60], [4, 22, 35], [2, 21, 25], [1, 7, 20]]],
  ];
  let histN = 10;
  for (const [title, list] of HISTORY) {
    const b = db.books.find((x) => x.title === title);
    if (!b) continue;
    for (const [daysAgo, hour, minutes] of list) {
      db.reading_sessions.push({ id: `00000000-0000-4000-8000-0000000e${String(histN).padStart(4, '0')}`, user_id: DEMO_USER_ID, book_id: b.id, mode: histN % 3 ? 'timer' : 'count', created_at: iso(daysAgo), ...sessionAt(daysAgo, hour, minutes) });
      histN += 1;
    }
  }
  // &readtime=old（2026-10-10 ui-critic）: どの回も 40 日前へずらす＝今月の記録が無く、これまでだけある人。
  // &readtime=many: 『嫌われる勇気』の分野を外し『イシューからはじめよ』に「キャリア・働き方」を足す＝分野ごとに「ほか」と「分野なし」が出る（これまで）。
  const readtimeParam = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('readtime') : null;
  if (readtimeParam === 'old') {
    const shift = 40 * 24 * 3600 * 1000;
    db.reading_sessions.forEach((r) => {
      r.started_at = new Date(Date.parse(r.started_at) - shift).toISOString();
      r.ended_at = new Date(Date.parse(r.ended_at) - shift).toISOString();
    });
  }
  if (readtimeParam === 'many') {
    const b = db.books.find((x) => x.title === '嫌われる勇気');
    if (b) db.book_tags = db.book_tags.filter((t) => t.book_id !== b.id);
    // 分類を 8 つに（上位 6 ＋「ほか（2 分類）」）。残りが 1 つだけだと「ほか」にせずそのまま出すため。
    const issue = db.books.find((x) => x.title === 'イシューからはじめよ');
    if (issue) db.book_tags.push({ id: `${issue.id}-t-キャリア・働き方`, book_id: issue.id, user_id: DEMO_USER_ID, tag_name: 'キャリア・働き方' });
  }

  // 過去の相談（「過去の相談」の一覧の確認用）。答えは本番と同じ【結論】…の書式。
  const CHATS = [
    [18, '会議で意見を言えないのをどうにかしたい', '【結論】\n最初の 5 分で、ひとことだけ「確認の質問」をしてみましょう。\n\n【明日からできる 1 つの行動】\n次の会議の前に、聞きたいことを 1 つだけメモに書いておく。', ['📚 D・カーネギー『人を動かす』 p.64']],
    [5, '部下に任せた仕事がいつも遅れる', '【結論】\n任せる前に「終わった状態」を一文で決めて、相手と合わせましょう。\n\n【明日からできる 1 つの行動】\n任せる仕事を 1 つ選び、完了の形を一文で書いて渡す。', ['📚 安宅和人『イシューからはじめよ』 p.25']],
  ];
  CHATS.forEach(([daysAgo, q, a, refs], i) => {
    db.chat_messages.push({ id: `00000000-0000-4000-8000-0000000d${String(i * 2).padStart(4, '0')}`, user_id: DEMO_USER_ID, role: 'user', content: q, refs: [], created_at: iso(daysAgo, 20) });
    db.chat_messages.push({ id: `00000000-0000-4000-8000-0000000d${String(i * 2 + 1).padStart(4, '0')}`, user_id: DEMO_USER_ID, role: 'assistant', content: a, refs, created_at: iso(daysAgo, 21) });
  });

  // &openconsult=1: 3 日前の相談が聞き返しで止まっている（ホームの「前の相談の続き」の確認用・2026-11-27）。
  if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('openconsult') === '1') {
    db.chat_messages.push({ id: '00000000-0000-4000-8000-0000000d0090', user_id: DEMO_USER_ID, role: 'user', content: 'チームの会議がいつも長引いて、決めることが決まらない', refs: [], created_at: iso(3, 20) });
    db.chat_messages.push({ id: '00000000-0000-4000-8000-0000000d0091', user_id: DEMO_USER_ID, role: 'assistant', content: '【結論】\n会議の最初に「今日決めること」を 1 つだけ言葉にすると、話がそこへ戻りやすくなります。\n\n【あなたに聞きたいこと】\n会議が長引くのは、始まる前・途中・終わりぎわ、どこが多いですか？\n・始まる前\n・途中\n・終わりぎわ', refs: ['📚 安宅和人『イシューからはじめよ』 p.25'], created_at: iso(3, 21) });
  }

  // ?demo=fewmemos: 初日の人（無料プラン・本はあるがメモは 3 件だけ・相談も行動もまだ無い）。
  //   ホームと相談の「あと N 件で相談相手が育ちます」と、はじめての相談の「あなたのメモ N 件から答えました」の確認用（2026-10-02）。
  if (scenario === 'fewmemos') {
    db.subscriptions = [];
    db.ai_usage = [];
    db.book_memos = db.book_memos.filter((m) => m.book_id != null).slice(0, 3);
    db.books.forEach((b) => { b.leverage_memo = ''; });
    db.chat_messages = [];
    db.actions = [];
    db.reading_sessions = [];
  }

  // 📚 &big=N: 本やメモが多い人（本 約 N 冊・メモ 約 N×8 件・相談 約 N/2 件・2026-12-16「挙動から立ち上げまで遅い」）。
  //   すべての本・検索・振り返り・相談のメモ選びが本の数とメモの数で重くならないかを測る。既定は本 600 冊。
  const bigParam = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('big') : null;
  if (bigParam) {
    const target = Math.min(3000, Math.max(50, Number(bigParam) > 1 ? Number(bigParam) : 600));
    const baseBooks = db.books.slice();
    const baseMemos = db.book_memos.filter((m) => m.book_id);
    const statuses = ['done', 'done', 'done', 'before', 'want', 'done', 'before', 'done'];
    for (let k = 0; db.books.length < target; k += 1) {
      const src = baseBooks[k % baseBooks.length];
      const id = `00000000-0000-4000-9000-${String(k).padStart(12, '0')}`;
      const days = 40 + (k % 900);
      db.books.push({
        ...src, id, title: `${src.title}（${Math.floor(k / baseBooks.length) + 2}）`,
        status: statuses[k % statuses.length], rating: k % 6, archived_at: null,
        start_date: dateOnly(days + 10), done_date: dateOnly(days), current_page: null,
        created_at: iso(days + 12), updated_at: iso(days),
      });
      db.book_tags.push({ id: `${id}-t-big`, book_id: id, user_id: DEMO_USER_ID, tag_name: ['思考法・問題解決', '経営・組織', 'キャリア・働き方', '習慣・自己管理'][k % 4] });
      for (let j = 0; j < 8 && baseMemos.length; j += 1) {
        const m = baseMemos[(k * 8 + j) % baseMemos.length];
        db.book_memos.push({
          ...m, id: `00000000-0000-4000-9001-${String(k * 8 + j).padStart(12, '0')}`, book_id: id,
          text: `${m.text}（${k}-${j}）`, page_number: 10 + j * 7,
          created_at: iso(days - j), updated_at: iso(days - j), last_recalled_at: null, recall_count: 0,
        });
      }
    }
    for (let k = 0; k < target / 2; k += 1) {
      db.chat_messages.push({ id: `00000000-0000-4000-9002-${String(k * 2).padStart(12, '0')}`, user_id: DEMO_USER_ID, role: 'user', content: `会議の進め方について相談 ${k}`, refs: [], created_at: iso(10 + k, 9) });
      db.chat_messages.push({ id: `00000000-0000-4000-9002-${String(k * 2 + 1).padStart(12, '0')}`, user_id: DEMO_USER_ID, role: 'assistant', content: `【結論】\n最初に決めることを 1 つ言葉にする（${k}）。`, refs: [], created_at: iso(10 + k, 8) });
    }
  }

  return db;
}

// 本の検索（Google Books 互換の応答）で返す、追加用の候補カタログ。
export const SEARCH_CATALOG = [
  ['7つの習慣', 'スティーブン・R・コヴィー', '9784863940246', 'キングベアー出版', '2013'],
  ['影響力の武器', 'ロバート・B・チャルディーニ', '9784414304237', '誠信書房', '2014'],
  ['ファクトフルネス', 'ハンス・ロスリング', '9784822289607', '日経BP', '2019'],
  ['伝え方が9割', '佐々木圭一', '9784478017234', 'ダイヤモンド社', '2013'],
  ['メモの魔力', '前田裕二', '9784344034075', '幻冬舎', '2018'],
  ['FACTFULNESS', 'ハンス・ロスリング', '9784822289607', '日経BP', '2019'],
  ['思考の整理学', '外山滋比古', '9784480020475', '筑摩書房', '1986'],
  ['時間術大全', 'ジェイク・ナップ', '9784478107157', 'ダイヤモンド社', '2019'],
  // 同じ本の別の版（ISBN 違い）。AI 選書で「読みたいに追加」したときの確認（候補が 2 冊）を確かめる用（ui-shots の advisor-confirm）。
  ['時間術大全', 'ジェイク・ナップ', '9784478119013', 'ダイヤモンド社', '2023'],
  ['GRIT やり抜く力', 'アンジェラ・ダックワース', '9784478064801', 'ダイヤモンド社', '2016'],
  ['大事なことに集中する', 'カル・ニューポート', '9784478068540', 'ダイヤモンド社', '2016'],
  ['レバレッジ時間術', '本田直之', '9784344980372', '幻冬舎', '2007'],
  ['プロフェッショナルマネジャー', 'ハロルド・ジェニーン', '9784833418485', 'プレジデント社', '2004'],
  // 本棚にある本（同じ ISBN）。検索結果に「追加済み」が出ることを確かめる用（ui-shots の add-book-existing）。
  ['1兆ドルコーチ', 'エリック・シュミット', '9784478107249', 'ダイヤモンド社', '2019'],
  // 本棚の写真から追加の見本で「もう本棚にあります」になる本（本番と同じく書店の検索で見つかる＝表紙が付く・2026-12-01）
  ['イシューからはじめよ', '安宅和人', '9784862760852', '英治出版', '2010'],
];

// 📖 「この本について」（/api/cover?info=1・2026-10-02）の見本。本番は出版社（openBD）・楽天・Google の公開の書誌から取る。
//   お試し用に短く書いた見本の文（実際の内容紹介の写しではない）。目次の項目も確認用の見本。
//   LIFE SHIFT＝紹介文＋目次（出版社の内容紹介）／チーズ＝紹介文だけ（楽天）／1兆ドルコーチ＝読書中の畳む見出しの確認用。
// 🏷 楽天ブックスのジャンル（/api/cover?info=1 と ?search= の genreIds・2026-10-11）。本番は楽天の書籍検索の booksGenreId。
//   上の段（001006＝ビジネス・経済・就職・001008＝人文・思想・社会・001010＝美容・暮らし・健康・料理 など）は本物の番号、
//   下の段は見本。分野は lib/bookFields.js の GENRE_RULES で決まる。
export const DEMO_GENRES = {
  '9784492555938': ['001006008'], '9784862760852': ['001006005'], '9784761270438': ['001006008'],
  '9784422100517': ['001006008'], '9784478025819': ['001008004'], '9784864106368': ['001006008'],
  '9784478114445': ['001006005'], '9784478107249': ['001006002'], '9784492533871': ['001006007'],
  '9784594025551': ['001006008'], '9784309226712': ['001008005'], '9784763135612': ['001010003'],
  '9784863940246': ['001006008'], '9784414304237': ['001008004'], '9784822289607': ['001006001'],
  '9784478017234': ['001006008'], '9784344034075': ['001006008'], '9784480020475': ['001019001'],
  '9784478107157': ['001006008'], '9784478119013': ['001006008'], '9784478064801': ['001006008'],
  '9784478068540': ['001006008'], '9784344980372': ['001020001'], '9784833418485': ['001006002'],
  // 検索の見本（「考え方」）
  '9784479795735': ['001006008'], '9784763195431': ['001006008'], '9784000010012': ['001006008'],
  '9784000010036': ['001006004'], '9784000010043': ['001009001'], '9784000010067': ['001012001'],
  '9784000010074': ['001006002'], '9784000010081': ['001009001'], '9784000010098': ['001010004'],
  '9784000010104': ['001006008'], '9784000010111': ['001006004'],
};

// 🏷 サーバーの AI の見立ての見本（/api/cover?fields=1・端末の言葉だけでは決めきれない本・2026-10-11）。
export const DEMO_AI_FIELDS = {
  '9784479795735': ['経営・組織'], // 稲盛和夫『考え方』（ビジネスの棚だけでは決めきれない）
  '9784763195431': ['小説・教養'], // 稲盛和夫『生き方』
};

export const DEMO_BOOK_INFO = {
  '9784492533871': {
    description: '寿命が延び、多くの人が100年生きる時代には、「教育→仕事→引退」の3つのステージで考える人生設計は成り立たなくなる。\nお金だけでなく、スキル・健康・人間関係といったお金に換えられない資産をどう育てるか。複数のステージを行き来する生き方と、その準備のしかたを、具体的な人物のシナリオで考える。\n働き方・学び直し・家族との時間の使い方を見直したい人に向けた一冊。',
    toc: ['序章 100年ライフ', '第1章 長い生涯――長寿という贈り物', '第2章 過去の資金計画――教育・仕事・引退モデルの崩壊', '第3章 雇用の未来――機械化・AI後の働き方', '第4章 見えない「資産」――お金に換算できないもの', '第5章 新しいシナリオ――可能性を広げる', '第6章 新しいステージ――選択肢の多様化', '第7章 新しいお金の考え方――必要な資金をどう得るか', '第8章 新しい時間の使い方――自分のリ・クリエーションへ', '第9章 未来の人間関係――私生活はこう変わる', '終章 変革への課題'],
    source: 'openbd', tocSource: 'openbd', pages: 400, pubdate: '2016-10-21', isbn: '9784492533871',
  },
  '9784594025551': {
    description: '迷路の中で暮らす2匹のネズミと2人の小人。ある日、いつもの場所からチーズが消えた。\n変化をすぐに受け入れて動き出す者と、元に戻るのを待ち続ける者。短い寓話を通して、変化にどう向き合うかを考える。',
    toc: [],
    source: 'rakuten', tocSource: '', pages: 0, pubdate: '2000-11', isbn: '9784594025551',
  },
  '9784478107249': {
    description: 'シリコンバレーで多くの経営者を支えたコーチの考え方を、近くで働いた人たちの証言からまとめた本。\n信頼を土台にしたチームづくりと、1対1の対話でメンバーの力を引き出すやり方を描く。',
    toc: ['はじめに', '第1章 マネジャーの仕事', '第2章 信頼という土台', '第3章 チームが先', '第4章 愛のある関わり方', '第5章 ものさしを持つ'],
    source: 'openbd', tocSource: 'openbd', pages: 352, pubdate: '2019-11', isbn: '9784478107249',
  },
};
