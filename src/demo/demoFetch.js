// 🧪 お試しモード（開発専用）— 外部 API への fetch を差し替える。
// AI（/api/claude）はサンプルの応答を返し、本の検索は手元のカタログから返す。
// マイ読書脳だけは、実際に入っているメモから質問に近いものを選んで
// 本番と同じ書式（【結論】…REFS_START/END）で答えるので、画面の流れを確かめられる。

import { goalInterviewAnswer, goalRoadmapAnswer, goalRoadmapUpdateAnswer, goalPhaseBooksAnswer } from './demoGoals';
import { SEARCH_CATALOG, DEMO_BOOK_INFO, DEMO_GENRES, DEMO_AI_FIELDS, DEMO_MESSY_RELATED, DEMO_BOOKS, coverSvg, realDemoCover } from './seed';
import { appNow } from '../lib/appNow';
import { classifyBookDetailed } from '../../api/_bookFieldsCore.js';

const fakeChapterMode = () => { const a = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('ai') : ''; return a === 'fakechapter' || a === 'fakechapteronly' ? a : ''; };
const relatedAllBad = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('related') === 'allbad';
const relatedMessy = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('related') === 'messy';
import { demoServerSearch, demoNdlXml } from './demoBookSearch';
import { lensOf } from '../lib/consultHelpers';
import { addDemoPurposeCost } from './demoTokenUsage';
import { quotable } from '../lib/nestQuotes';
import { TALK } from '../pages/lpCopy';

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const textOf = (content) => {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((b) => (b && b.text) || '').join('\n');
  return '';
};

const bigrams = (s) => {
  const t = String(s || '').replace(/\s+/g, '');
  const out = new Set();
  for (let i = 0; i < t.length - 1; i += 1) {
    const g = t.slice(i, i + 2);
    // ひらがなだけの組（「して」「ます」等）は意味が薄いので照合に使わない。
    if (!/^[ぁ-ゟ、。！？]+$/.test(g)) out.add(g);
  }
  return out;
};

// 深掘りの会話（2026-09-30）: 質問の前の THREAD（これまでのやりとり）から、直前の相談・結論・根拠にした本を読む。
function parseThread(userText) {
  const block = (userText.match(/===== THREAD_START =====\n([\s\S]*?)\n===== THREAD_END =====/) || [])[1];
  if (!block) return null;
  const all = (re) => [...block.matchAll(re)].map((m) => m[1].trim());
  const questions = all(/相談: (.+)/g);
  const conclusions = all(/答えの結論: (.+)/g);
  const cited = (all(/根拠にした本: (.+)/g).slice(-1)[0] || '').match(/『[^』]+』/g) || [];
  // 🎯 行動は会話で決める（2026-09-30）: 各やりとりが「答えの問い」で終わっていたか。問いのあとの相談＝返事（状況）。
  const turns = block.split(/\n(?=\d+\. 相談: )/).map((t) => ({
    q: ((t.match(/相談: (.+)/) || [])[1] || '').trim(),
    asked: /答えの問い: /.test(t),
  }));
  const replies = turns.filter((t, i) => i > 0 && turns[i - 1].asked).map((t) => t.q);
  return {
    turns: questions.length,
    firstQuestion: questions[0] || '',
    lastQuestion: questions[questions.length - 1] || '',
    lastConclusion: conclusions[conclusions.length - 1] || '',
    lastAsked: turns.length > 0 && turns[turns.length - 1].asked,
    replies,
    citedTitles: cited.map((t) => t.slice(1, -1)),
  };
}

// 最初の答えの【あなたに聞きたいこと】（本番は AI が相談とメモから作る。お試しは相談の言葉で選ぶ）。
function askFor(question) {
  const q = String(question || '');
  if (/報告|連絡|相談してくれ/.test(q)) return ['報告が遅れるのは、どんな場面が多いですか？', ['会議の前', '急ぎのとき', '悪い知らせ']];
  if (/焦|成果|評価|数字/.test(q)) return ['焦りを強く感じるのは、どんなときですか？', ['数字を見たとき', '人と比べたとき', '締め切り前']];
  if (/任せ|部下|チーム/.test(q)) return ['任せた仕事は、どこで止まりがちですか？', ['始める前', '途中', '仕上げの前']];
  if (/会議|意見|発言/.test(q)) return ['意見を言いにくいのは、どんな会議ですか？', ['大人数の会議', '上司がいる会議', '急に振られた']];
  return ['いちばん困るのは、どんな場面ですか？', ['仕事の場面', '人と話すとき', 'ひとりのとき']];
}
const askSection = (question) => {
  const [ask, replies] = askFor(question);
  return ['【あなたに聞きたいこと】', ask, ...replies.map((r) => `・${r}`)];
};
// 返事（「会議の前」）→「会議の前に」（行動の文の中で使う）。
// 文で終わる返事（「上司がいると黙ってしまう」）は「…とき」に（「黙ってしまうに」と崩れていた・お試しの答えだけ）。
const whenOf = (reply) => (/[にでは]$/.test(reply) ? reply : /[うくすつぬむぶぐるいた]$/.test(reply) ? `${reply}ときに` : `${reply}に`);

// 著者の語り口（2026-09-30）: 質問の後ろの VOICE（今回の語り口）から書名・著者を読む。
function parseVoice(userText) {
  const block = (userText.match(/===== VOICE_START =====\n([\s\S]*?)\n===== VOICE_END =====/) || [])[1];
  if (!block) return null;
  return { title: ((block.match(/書名: 『([^』]*)』/) || [])[1] || '').trim(), author: ((block.match(/著者: (.+)/) || [])[1] || '').trim() };
}

// 📸 LP の写真用（&lpshot=1・scripts/lp-shots.mjs だけが使う・2026-10-05）: 「部下が報告をくれない」の相談に、
//   悩みと噛み合う答えを返す（ふだんのお試しの答えは言葉の重なりでメモを選ぶので、上司への報告のメモが選ばれて話がずれて見えた）。
//   根拠は「自分の学び」と 2 冊の本＝相手の名前は「2 冊の本と自分の学び」（実在の著者名を話し手に見せない）。
//   引用はどれも入っているメモの本文そのまま（根拠の照合・evidenceCheck.js を通る）。メモは demoClient.js が足す LP_SHOT_MEMO。
export const LP_SHOT_MEMO = '部下からの報告が遅いときは、まず自分の頼み方を見直す。「いつまでに・何を」を伝えていなかった。';
const lpShotOn = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('lpshot') === '1';
function lpShotAnswer(store, question, thread, decide) {
  const topic = `${question} ${thread?.firstQuestion || ''}`;
  if (!/報告/.test(topic)) return null;
  const books = store.table('books');
  const memos = store.table('book_memos');
  const find = (head) => memos.find((m) => String(m.text || '').startsWith(head));
  const mine = find(LP_SHOT_MEMO.slice(0, 12));
  const coach = find('1on1 は仕事の話の前に');
  const carnegie = find('人に動いてもらうには');
  if (!mine || !coach || !carnegie) return null;
  const bookOf = (m) => books.find((b) => b.id === m.book_id);
  const name = (m) => (m.book_id ? `『${bookOf(m).title}』${m.page_number ? ` p.${m.page_number}` : ''}` : 'あなたの学びログ');
  const ref = (m) => (m.book_id
    ? `- 📚 ${bookOf(m).author}『${bookOf(m).title}』${m.page_number ? ` p.${m.page_number}` : ''}`
    : `- 💡 自分の学び (${String(m.created_at || '').slice(0, 10)})`);
  const picked = [mine, coach, carnegie];
  const quotes = picked.map((m) => `- ${name(m)} のメモ：「${m.text}」`).join('\n');
  const refs = picked.map(ref).join('\n');
  const tail = ['', '（お試しモードの応答です。本番では AI があなたのメモ全体を読んで答えます）', '', 'REFS_START', refs, 'REFS_END'];
  const reply = (thread?.replies || []).slice(-1)[0] || '';
  if (decide) {
    return [
      '【結論】',
      reply ? `「${reply}」の報告に絞って、期限と中身をこちらから先に伝えましょう。` : '期限と中身を、こちらから先に伝えましょう。',
      '',
      '【参照した本のメモ】', quotes,
      '',
      '【あなたの状況に合わせた解釈】',
      '自分の学びのとおり、「いつまでに・何を」が伝わっていないと、部下は報告のタイミングを迷います。1on1 の最初に頼んでおけば、命令ではなく相談の形で決められます。',
      '',
      '【明日からできる 1 つの行動】',
      '次の 1on1 の最初に、「会議の前日までに、結論と困っていることを一言で」と頼む。',
      ...tail,
    ].join('\n');
  }
  if (thread && thread.lastAsked) {
    return [
      '【結論】',
      `「${String(question || '').trim().slice(0, 20)}」に遅れるなら、いつまでに何が要るかが、部下に見えていないのかもしれません。`,
      '',
      '【参照した本のメモ】', quotes,
      '',
      '【あなたの状況に合わせた解釈】',
      '自分の学びにある「いつまでに・何を」を先に伝え、『人を動かす』のメモのように「どうすれば間に合いそう？」と質問すると、部下が自分で段取りを決められます。',
      '',
      '— （お試しモードの応答です。本番では AI があなたのメモ全体を読んで答えます）',
      '', 'REFS_START', refs, 'REFS_END',
    ].join('\n');
  }
  return [
    '【結論】',
    '報告が来ないのは、部下が「いつまでに・何を」報告すればいいか迷っているからかもしれません。まず、こちらの頼み方から見直してみましょう。',
    '',
    '【参照した本のメモ】', quotes,
    '',
    '【あなたの状況に合わせた解釈】',
    '自分の学びに「いつまでに・何を」を伝えていなかった、とあります。『1兆ドルコーチ』の「近況から始める」と、『人を動かす』の「命令ではなく質問で」を合わせると、1on1 で近況を聞いてから「どうすれば報告しやすい？」と聞くのが近道です。',
    '',
    ...askSection(question),
    ...tail,
  ].join('\n');
}

// 📸 LP の「たとえば、こんな相談。」の実際の画面（&lpshot=1&talk=1・2026-11-24）: 1 冊『考え方』への相談。
//   文は LP の会話と同じ（src/pages/lpCopy.js の TALK＝オーナーの実際の相談）。メモは demoClient.js が足す 3 件。
export const LP_TALK_MEMOS = [
  TALK.steps[1].memo,
  '毎日、少しでも工夫を加える。昨日と同じやり方で一日を終わらせない。',
  '朝、仕事を始める前に、今日いちばん考えることを 1 つ決める。',
];
const lpTalkOn = () => typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('talk') === '1';
function lpTalkAnswer(store, question, thread) {
  const topic = `${question} ${thread?.firstQuestion || ''}`;
  if (!/自信/.test(topic)) return null;
  const memos = store.table('book_memos').filter((m) => LP_TALK_MEMOS.includes(m.text));
  if (memos.length < 3) return null;
  const quotes = memos.map((m) => `- 『考え方』 のメモ：「${m.text}」`).join('\n');
  const refs = memos.map(() => '- 📚 稲盛和夫『考え方』').slice(0, 1).join('\n');
  const tail = ['', 'REFS_START', refs, 'REFS_END'];
  const [lead, todo, ...rest] = [].concat(TALK.steps[2].action);
  if (thread && thread.lastAsked) {
    return [
      '【結論】', lead,
      '',
      '【参照した本のメモ】', quotes,
      '',
      '【あなたの状況に合わせた解釈】', rest.join(''),
      '',
      '【明日からできる 1 つの行動】', `${TALK.todo.join('')}。`,
      ...tail,
    ].join('\n');
  }
  return [
    '【結論】', TALK.steps[1].answer.replace(/\u2060/g, ''),
    '',
    '【参照した本のメモ】', quotes,
    '',
    '【あなたの状況に合わせた解釈】', todo,
    '',
    '【あなたに聞きたいこと】', TALK.steps[1].question,
    '・営業の数字が伸びないとき', '・会議で発言するとき',
    ...tail,
  ].join('\n');
}

function brainAnswer(store, question, memoBlock = '', aiMode = '', thread = null, voice = null, decide = false, lookup = false, relatedBlock = '', askMore = false, lens = null) {
  if (lpShotOn() && lpTalkOn()) {
    const talk = lpTalkAnswer(store, question, thread);
    if (talk) return talk;
  }
  if (lpShotOn()) {
    const shot = lpShotAnswer(store, question, thread, decide);
    if (shot) return shot;
  }
  // 深掘りの短い質問（「もっと具体的に」）でも、直前の相談の話題でメモを選ぶ（本番の retrievalQuery と同じ考え方）。
  const q = bigrams(thread ? `${question} ${thread.lastQuestion}` : question);
  const books = new Map(store.table('books').map((b) => [b.id, b]));
  // 本番と同じく、AI に渡されたメモ一覧（相談相手で絞り込み済み）に載っている本だけを使う。
  const inBlock = (m) => {
    if (!memoBlock) return true;
    const b = books.get(m.book_id);
    return b ? memoBlock.includes(`本: ${b.title}`) : memoBlock.includes("自分の学び");
  };
  // 「この本のまとめ」（books.leverage_memo）も本番と同じく材料にする（読書メーターの感想だけを取り込んだ人の相談の確認用）。
  //   引用はまとめの最初の 1 行（長ければ 60 字）＝まとめの本文の一部なので、根拠の照合（evidenceCheck.js）も通る。
  const summaries = store.table('books')
    .filter((b) => String(b.leverage_memo || '').trim())
    .map((b) => ({
      id: `summary-${b.id}`,
      book_id: b.id,
      source_type: 'summary',
      text: String(b.leverage_memo).trim().split('\n')[0].slice(0, 60),
      page_number: null,
      created_at: b.updated_at || b.created_at,
    }));
  const memos = [...store.table('book_memos'), ...summaries].filter((m) => (m.text || '').trim() && inBlock(m));
  if (!memos.length) {
    return 'まだメモが 1 件も保存されていません。本を読んでメモを書くと、ここがあなただけの相談相手になります。';
  }
  const scored = memos
    .map((m) => {
      const mb = bigrams(m.text);
      let hit = 0;
      q.forEach((g) => { if (mb.has(g)) hit += 1; });
      // 本番と同じく「今回の質問にとくに関係がありそうなメモ」（RELATED_MEMOS・Jev を入れたときは Jev が選んだもの）を先に使う。
      const head = String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 20);
      if (relatedBlock && head && relatedBlock.includes(head)) hit += 100;
      return { m, hit };
    })
    .sort((a, b) => b.hit - a.hit || (b.m.created_at || '').localeCompare(a.m.created_at || ''))
    .map((x) => x.m);
  // 本番の回答ルール（必ず複数の本を横断）に合わせ、異なる本から 1 件ずつ選ぶ。
  const picked = [];
  const seen = new Set();
  // 「ほかの本ではどう言ってる？」: 前の答えの根拠にした本は後回しにする（ほかに本が無ければ使う）。
  const otherBooks = thread && /ほかの本/.test(question) && thread.citedTitles.length > 0;
  const citedIds = new Set(otherBooks ? store.table('books').filter((b) => thread.citedTitles.includes(b.title)).map((b) => b.id) : []);
  const ordered = otherBooks ? [...scored.filter((m) => !citedIds.has(m.book_id)), ...scored.filter((m) => citedIds.has(m.book_id))] : scored;
  for (const m of ordered) {
    const key = m.book_id || '__personal';
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(m);
    if (picked.length === 3) break;
  }

  const label = (m) => {
    const b = books.get(m.book_id);
    if (!b) return { ref: `💡 自分の学び (${(m.created_at || '').slice(0, 10)})`, name: 'あなたの学びログ' };
    const page = m.page_number ? ` p.${m.page_number}` : '';
    return { ref: `📚 ${b.author}『${b.title}』${page}`, name: `『${b.title}』${page}` };
  };
  const [p1, p2] = picked.map(label);
  // 選んだメモの本の数（学びログは本に数えない）。本が 1 冊だけなら「別々の本で」とは言わない（?demo=onebook）。
  const bookCount = new Set(picked.filter((m) => m.book_id).map((m) => m.book_id)).size;
  // &ai=fabricate: 2 つ目の引用を、メモに無い文にする（「根拠を見る」で見せないことの確認用・evidenceCheck.js）。
  // &ai=fakeref（2026-10-04）: 1 つ目の引用のページを作り（p.300）、渡していない本（『7つの習慣』）を参照と REFS に足す
  //   （画面は、渡したメモと合わない参照を出さず、作ったページを外すことの確認用・evidenceCheck.js）。
  const fakeRef = aiMode === 'fakeref';
  const nameOf = (m, i) => (fakeRef && i === 0 && m.book_id ? label(m).name.replace(/ p\.\d+$/, '').concat(' p.300') : label(m).name);
  const quotes = [
    ...picked.map((m, i) => `- ${nameOf(m, i)} のメモ：「${aiMode === 'fabricate' && i === 1 ? '他人の期待を満たすために生きてはいけない' : m.text}」`),
    ...(fakeRef ? ['- 『7つの習慣』p.88 のメモ：主体性を発揮して、自分で選んで動く'] : []),
  ].join('\n');
  const refs = [
    ...picked.map((m) => `- ${label(m).ref}`),
    ...(fakeRef ? ['- 📚 スティーブン・R・コヴィー『7つの習慣』p.88'] : []),
  ].join('\n');

  // 結論・解釈は、引いたメモに書いてあることだけで組み立てる（メモに無い主張を足さない・2026-09-29）。
  // 「」の中に入れるので、メモの中の「」は『』に・途中で切った『』は閉じる（quotable・2026-11-18 ui-critic）。
  const clip = (t) => { const x = String(t || '').replace(/\s+/g, ' ').trim(); return quotable(x.length > 40 ? `${x.slice(0, 40)}…` : x); };
  // 結論には書名・引用のかぎかっこを入れない（出典は「根拠を見る」の中・SPEC §3・本番の BRAIN_SYSTEM と同じ）。
  // 「…という考え」に入れる要旨: 最初の 1 文（長ければ 40 字までの最後の読点まで）。文の途中を … で切らない（2026-10-02 ui-critic）。
  const gist = (t) => {
    const first = String(t || '').replace(/\s+/g, ' ').replace(/[「」『』]/g, '').split(/[。．！？!?]/)[0].trim();
    if (first.length <= 40) return first;
    const cut = first.slice(0, 40).lastIndexOf('、');
    return cut > 8 ? first.slice(0, cut) : first;
  };
  const short16 = (t) => { const x = String(t || '').replace(/\s+/g, ' ').split(/[。．.、]/)[0].trim(); return quotable(x.length > 16 ? `${x.slice(0, 16)}…` : x); };
  // &ai=fakeref-only（2026-10-04）: 参照がどれも渡したメモに無い本（解釈も無い）。画面は参照を出さず、
  //   ほかに見せるものが無ければ「根拠を見る」ごと出さない（MyBookBrain の showRefChecks）。
  if (aiMode === 'fakeref-only') {
    return [
      '【結論】',
      `${gist(picked[0].text)}という考えを、いまの状況に 1 つだけ当てはめてみましょう。`,
      '',
      '【参照した本のメモ】',
      '- 『7つの習慣』p.88 のメモ：主体性を発揮して、自分で選んで動く',
      '- 『最強の報告術』p.12 のメモ：報告は結論から',
      '',
      ...askSection(question),
      '',
      'REFS_START',
      '- 📚 スティーブン・R・コヴィー『7つの習慣』p.88',
      '- 📚 架空太郎『最強の報告術』p.12',
      'REFS_END',
    ].join('\n');
  }
  // 🔎 本を探す問い（本番の BOOK_LOOKUP・「…を書いた本はどれ？」）: 本とメモの一節だけ。問いも行動も書かない。
  if (lookup) {
    const names = [...new Set(picked.filter((m) => m.book_id).slice(0, 2).map((m) => `『${books.get(m.book_id).title}』`))];
    return [
      '【結論】',
      names.length ? `${names.join('と')}のメモに書いていました。` : 'あなたの読書記録には、このトピックに関する情報がまだありません',
      '',
      '【参照した本のメモ】',
      quotes,
      '',
      '（お試しモードの応答です。本番では AI があなたのメモ全体を読んで答えます）',
      '',
      'REFS_START',
      refs,
      'REFS_END',
    ].join('\n');
  }
  // 🔭 見方を変える 3 つ（本番の LENS・2026-10-08）: メモの言葉だけで答え直す。最後は問いにしない（解釈で締める）。
  //   立場・工程はメモから分からないので、本番の指示と同じく結論の頭で仮定を一言書く（作り話の役職・工程を作らない）。
  //   ほかの本の視点では、根拠は直前の答えで使っていない本 1 冊だけ・結論に書名を入れない（名前の行はその 1 冊）。
  if (lens) {
    const scene = (thread && thread.replies[0]) || '';
    const one = lens === 'otherBook';
    const lensQuotes = one ? `- ${nameOf(picked[0], 0)} のメモ：「${picked[0].text}」` : quotes;
    const lensRefs = one ? `- ${label(picked[0]).ref}` : refs;
    const conclusion = {
      otherBook: `別の本のメモから見ると、${gist(picked[0].text)}という考えも使えます。前の答えとは別の手として持っておきましょう。`,
      up: `あなたの 2 つ上の立場（部長くらい）だと仮定して見ると、${gist(picked[0].text)}は、チーム全体の時間の使い方の話になります。`,
      flow: `あなたの仕事の前の工程（頼む側）と後ろの工程（報告を受けて決める側）があると仮定して見ると、${gist(picked[0].text)}は、受け取る人が何を見て判断するかを先に決める話になります。`,
    }[lens];
    const interp = {
      otherBook: `「${clip(picked[0].text)}」は、前の答えとは別の入口です。${scene ? `「${scene}」の場面でも、` : ''}こちらから試せます。`,
      up: `上の立場から見ると、1 人の遅れより「どこで止まるか」がチームで繰り返されているかが気になります。メモの「${clip(picked[0].text)}」を、その仕組みの側に当てはめてみましょう。`,
      flow: `前の工程で「いつまでに・何を」が決まっていないと、後ろの工程は待つしかありません。メモの「${clip(picked[0].text)}」は、その受け渡しの決め方に当てはまります。`,
    }[lens];
    return [
      '【結論】', conclusion, '',
      '【参照した本のメモ】', lensQuotes, '',
      '【あなたの状況に合わせた解釈】', interp, '',
      // 最後の節（問い・行動）が無い答えの注記は「— 」で始める（答えの下の注記として出す）。
      '— （お試しモードの応答です。本番では AI があなたのメモ全体を読んで答えます）', '',
      'REFS_START', lensRefs, 'REFS_END',
    ].join('\n');
  }
  // 🎯 行動を決める回（会話の続きで行動を求めた・本番の ACTION_REQUEST）: 会話で聞いた状況（返事）を使って行動を 1 つ。
  if (decide) {
    // 場面は、最初の問いへの返事（「会議の前」）。2 回聞いたあとの答え（本番の ACTION_REQUEST・2026-10-08）でも同じ。
    const lastReply = String(question || '').trim();
    const situation = (thread && thread.replies[0])
      || (thread && thread.lastAsked && lastReply && !/行動|まとめ|視点|立場|工程/.test(lastReply) ? lastReply.slice(0, 20) : '');
    return [
      '【結論】',
      situation
        // 結論は短く（行動を決める回は、一歩の箱が主役）。
        ? `「${situation}」の場面に絞って、メモの一節を 1 回だけ試しましょう。`
        : 'ここまでの話から、メモの一節を 1 回だけ試しましょう。',
      '',
      '【参照した本のメモ】',
      quotes,
      '',
      '【あなたの状況に合わせた解釈】',
      situation
        ? `「${situation}」と聞いて、場面を 1 つに絞れました。${p1.name}の「${clip(picked[0].text)}」を、その場面だけで試すのがいちばん小さな一歩です。`
        : `${p1.name}の「${clip(picked[0].text)}」を、次の 1 回だけで試すのがいちばん小さな一歩です。`,
      '',
      '【明日からできる 1 つの行動】',
      situation
        // 行動の文は短く（行動の一覧で 2〜3 行に収まる長さ）。メモの一節は 16 字まで。
        // 本番と同じく、行動の文はそのまま読める形（相談の文を「」で頭に付けない＝それは行動に追加するときだけ・standaloneAction）。
        ? `${whenOf(situation)}、メモの「${short16(picked[0].text)}」を 1 回だけ試す。`
        : `次に同じ場面が来たら、メモの「${short16(picked[0].text)}」を 1 回だけ試す。`,
      '',
      '（お試しモードの応答です。本番では AI があなたのメモ全体を読んで答えます）',
      '',
      'REFS_START',
      refs,
      'REFS_END',
    ].join('\n');
  }
  // 返事（前の答えの問いへの答え）: その状況に合わせて一歩深く。行動はまだ決めない（本番の BRAIN_SYSTEM ルール 9）。
  if (thread && thread.lastAsked) {
    const reply = String(question || '').trim().slice(0, 20);
    // 🏁 聞き返しは最大 2 回（2026-10-08）: 1 回目の返事のあと・「もっと聞いて」のときは、もう 1 つ聞く（本番の turnHint の念押し）。
    if (askMore) {
      return [
        '【結論】',
        `${voice ? '私なら、' : ''}「${reply}」の場面なら、${gist(picked[0].text)}という考えが効きそうです。`,
        '',
        '【参照した本のメモ】',
        quotes,
        '',
        '【あなたの状況に合わせた解釈】',
        `「${reply}」の場面では、「${clip(picked[0].text)}」を先に置くと、相手が話しやすくなります。`,
        '',
        '【あなたに聞きたいこと】',
        'そのとき、いちばん気になるのは何ですか？',
        '・相手の反応',
        '・自分の時間',
        '・結果の質',
        '',
        '（お試しモードの応答です。本番では AI があなたのメモ全体を読んで答えます）',
        '',
        'REFS_START',
        refs,
        'REFS_END',
      ].join('\n');
    }
    return [
      '【結論】',
      `${voice ? '私なら、' : ''}「${reply}」の場面なら、${gist(picked[0].text)}という考えが効きそうです。`,
      '',
      '【参照した本のメモ】',
      quotes,
      '',
      '【あなたの状況に合わせた解釈】',
      p2
        ? `「${reply}」の場面では、${p1.name}の「${clip(picked[0].text)}」を先に置き、${p2.name}の「${clip(picked[1].text)}」で相手が話しやすい形を整えると、動きやすくなります。`
        : `「${reply}」の場面では、「${clip(picked[0].text)}」を先に置くと、相手が話しやすくなります。`,
      '',
      // 最後の節（問い・行動）が無い答えの注記は「— 」で始める（画面は答えの下の注記として出す＝根拠の中に混ぜない）。
      '— （お試しモードの応答です。本番では AI があなたのメモ全体を読んで答えます）',
      '',
      'REFS_START',
      refs,
      'REFS_END',
    ].join('\n');
  }
  if (thread) {
    // 深掘りの答え（本番の BRAIN_SYSTEM ルール 9 と同じく、一歩深く・メモの言葉だけで・行動は求められたときだけ）。
    const ifFail = /うまくいかなかったら/.test(question);
    return [
      '【結論】',
      otherBooks
        ? `ほかの本のメモから見ると、${gist(picked[0].text)}という考えも使えます。前の答えと合わせて、2 つ目の手にしましょう。`
        : ifFail
          ? `${voice ? '私なら、' : ''}うまくいかなかったときは、やり方を変えるより先に、${gist(picked[0].text)}という考えに立ち戻ります。`
          : `${voice ? '私の考え方で言えば、' : ''}前の答えを一歩具体的にすると、${gist(picked[0].text)}を、次の 1 回の場面に決めて試すことです。`,
      '',
      '【参照した本のメモ】',
      quotes,
      '',
      '【あなたの状況に合わせた解釈】',
      p2
        ? `前の答えで決めたことを変えずに、${p1.name}の「${clip(picked[0].text)}」を具体的な場面に置き、足りなければ${p2.name}の「${clip(picked[1].text)}」で補います。`
        : `前の答えで決めたことを変えずに、「${clip(picked[0].text)}」を具体的な場面に置きます。`,
      '',
      '— （お試しモードの応答です。本番では AI があなたのメモ全体を読んで答えます）',
      '',
      'REFS_START',
      refs,
      'REFS_END',
    ].join('\n');
  }
  if (voice && !p2) {
    // 1 冊の本から答えるときは、その著者の語り口で（本番の BRAIN_SYSTEM ルール 8・中身はメモの言葉だけ）。
    return [
      '【結論】',
      `私の考え方で言えば、${gist(picked[0].text)}。まずはそこから始めてみてください。`,
      '',
      '【参照した本のメモ】',
      quotes,
      '',
      '【あなたの状況に合わせた解釈】',
      `あなたが残した「${clip(picked[0].text)}」は、私がいちばん大事にしている考え方に近いところです。`,
      '',
      ...askSection(question),
      '',
      '（お試しモードの応答です。本番では AI が本とあなたのメモをもとに、著者の語り口をまねて答えます）',
      '',
      'REFS_START',
      refs,
      'REFS_END',
    ].join('\n');
  }
  return [
    '【結論】',
    p2
      ? `手がかりになりそうなのは、あなたが残した「${clip(picked[0].text)}」です。まずはこれを、いまの状況に 1 つだけ当てはめてみましょう。`
      : memos.every((m) => m.book_id === picked[0].book_id)
        ? `この本のメモから答えます。「${clip(picked[0].text)}」を、いまの状況に当てはめてみましょう。`
        : `関係しそうなメモは 1 件でした。「${clip(picked[0].text)}」を、いまの状況に当てはめてみましょう。`,
    '',
    '【参照した本のメモ】',
    quotes,
    '',
    '【あなたの状況に合わせた解釈】',
    p2
      ? `${bookCount >= 2 ? '別々の本で残したメモです。' : '本で読んだことと、自分で気づいたことです。'}まず${p1.name}の「${clip(picked[0].text)}」、足りなければ${p2.name}の「${clip(picked[1].text)}」という順で使えます。`
      : `「${clip(picked[0].text)}」を、いまの悩みのどこに当てはめられるかを 1 つだけ決めると、動きやすくなります。`,
    '',
    // 🎯 最初の答えは行動を決めず、状況を 1 つ聞く（本番の BRAIN_SYSTEM ルール 5・2026-09-30）。
    ...askSection(question),
    '',
    '（お試しモードの応答です。本番では AI があなたのメモ全体を読んで答えます）',
    '',
    'REFS_START',
    refs,
    'REFS_END',
  ].join('\n');
}

// 📚 答え方「本ごとに」— 本番と同じ形（【結論】【本ごとの視点】◆『書名』｜著者／視点：／根拠：
// 【共通点と違い】【明日からできる 1 つの行動】REFS）を、AI に渡された本ごとのメモ（PERSPECTIVE_BOOKS）から組み立てる。
const PERBOOK_VIEWS = {
  '嫌われる勇気': '『嫌われる勇気』の視点では、焦りの多くは「どう評価されるか」を気にするところから来ます。評価は相手の課題と割り切り、いま相手に何を貢献できるかに意識を戻すと、次の打ち手が見えてきます。',
  'エッセンシャル思考': '『エッセンシャル思考』の視点では、成果が落ちたときほど、全部を取り戻そうとしないことが大切です。まず「やらないこと」を決め、いちばん効く一点に時間を集めると、焦りそのものが小さくなります。',
  'イシューからはじめよ': '『イシューからはじめよ』の視点では、動く前に「本当に解くべき問い」を確かめます。落ちた理由が量なのか、やり方なのか、相手選びなのか。問いを 1 つに絞れば、忙しさの大半は消えます。',
  '人を動かす': '『人を動かす』の視点では、成果を急ぐほど相手を「動かそう」としがちです。説得より先に、相手の立場で「なぜそうするのか」を考え、質問で一緒に答えを探すと、相手が自分から動いてくれます。',
  '数値化の鬼': '『数値化の鬼』の視点では、「頑張る」を数に置き換えます。結果の数字ではなく、それを生む行動の数を見て、足りないのが量なのか、やり方なのかを分けて考えます。',
  '1兆ドルコーチ': '『1兆ドルコーチ』の視点では、ひとりで抱えるより、問いで考えを引き出してくれる相手を持つことが近道です。チームで勝つための判断を先に置くと、焦りが個人の問題でなくなります。',
};

// decide: 行動を決める回（会話の続きで行動を求めた）だけ行動を 1 つ。それ以外は【あなたに聞きたいこと】で締める（2026-09-30）。
const PERBOOK_ASK = ['【あなたに聞きたいこと】', '焦りを強く感じるのは、どんなときですか？', '・数字を見たとき', '・人と比べたとき', '・締め切り前'];
const PERBOOK_ACTION = ['【明日からできる 1 つの行動】', '始業前の 10 分で、次の商談を 1 つだけ選び、「この商談で相手に何を貢献できるか」を 1 行書いてから臨む。'];
function perBookAnswer(block, decide = false, aiMode = '') {
  const books = [];
  let cur = null;
  block.split('\n').forEach((line) => {
    const h = line.match(/^◆『([^』]*)』｜(.*)$/);
    if (h) { cur = { title: h[1], author: h[2].trim(), memos: [] }; books.push(cur); return; }
    const m = line.match(/^- (?:\(([^)]*)\) )?(.*)$/);
    if (cur && m) {
      const page = ((m[1] || '').match(/p\.(\d+)/) || [])[1] || null;
      cur.memos.push({ page, text: m[2].trim() });
    }
  });
  const quote = (t) => {
    const s = t.split(/[。\n]/)[0].replace(/[「」]/g, '').trim();
    return s.length > 28 ? `${s.slice(0, 28)}…` : s;
  };
  const views = books.map((b) => {
    const m = b.memos.find((x) => x.page) || b.memos[0] || { text: '' };
    const view = PERBOOK_VIEWS[b.title]
      || `『${b.title}』の視点では、メモに残した「${quote(m.text)}」を、いまの悩みに当てはめてみることができます。`;
    return { ...b, view, basis: `${m.page ? `p.${m.page}` : ''}「${quote(m.text)}」`, ref: `📚 ${b.author}『${b.title}』${m.page ? ` p.${m.page}` : ''}` };
  });
  // &ai=fakeref（2026-10-04）: 1 冊目の根拠のページを作り（p.300）、渡していない本のカードを足す（画面は出さない・ページを外す）。
  if (aiMode === 'fakeref' && views.length > 0) {
    views[0] = { ...views[0], basis: views[0].basis.replace(/^p\.\d+/, '').replace(/^/, 'p.300') };
    views.push({ title: '7つの習慣', author: 'スティーブン・R・コヴィー', view: '主体性を発揮して、反応する前に自分で選びます。', basis: 'p.88「主体性を発揮する」', ref: '📚 スティーブン・R・コヴィー『7つの習慣』p.88' });
  }
  return [
    '【結論】',
    '焦りの正体を分けて、いま自分で動かせる一点に集中しましょう。評価や結果は、追いかけるほど遠くなります。',
    '',
    '【本ごとの視点】',
    ...views.flatMap((v) => [`◆『${v.title}』｜${v.author}`, `視点：${v.view}`, `根拠：${v.basis}`, '']),
    '【共通点と違い】',
    // 本番の指示文と同じく冊数は書かない（「N 冊とも」と数えない・2026-10-04）
    `どの本も「自分で変えられることに力を集める」点で重なります。違うのは入り口で、何を手放すか、誰の課題かを分けるか、相手とどう向き合うかが分かれます。`,
    '',
    ...(decide ? PERBOOK_ACTION : PERBOOK_ASK),
    '',
    '（お試しモードの応答です。本番では AI があなたのメモを本ごとに読んで答えます）',
    '',
    'REFS_START',
    ...views.map((v) => `- ${v.ref}`),
    'REFS_END',
  ].join('\n');
}

// &ai=broken: 「本ごとに」の答えの ◆ の形が崩れた答え（◆ も「視点：」も無い）。
//   画面は【本ごとの視点】の節をそのまま段落で見せる（SPEC §3・parseAnswer の booksRaw）。
// &ai=brokenfake（2026-10-04）: 崩れた答えに、渡していない本（『7つの習慣』）の段落を混ぜる（画面はその段落を出さない）。
function perBookBrokenAnswer(block, decide = false, fake = false) {
  const titles = [...block.matchAll(/^◆『([^』]*)』/gm)].map((m) => m[1]).slice(0, 3);
  const views = [
    ...titles.map((t) => (PERBOOK_VIEWS[t] || `『${t}』では、メモに残したことを、いまの悩みに当てはめて考えます。`)),
    ...(fake ? ['『7つの習慣』では、反応する前に自分で選ぶことが大切です。'] : []),
  ];
  return [
    '【結論】',
    '焦りの正体を分けて、いま自分で動かせる一点に集中しましょう。評価や結果は、追いかけるほど遠くなります。',
    '',
    '【本ごとの視点】',
    ...views.flatMap((v) => [v, '']),
    '【共通点と違い】',
    'どの本も「自分で変えられることに力を集める」点で重なります。',
    '',
    ...(decide ? PERBOOK_ACTION : PERBOOK_ASK),
    '',
    'REFS_START',
    ...titles.map((t) => `- 📚 『${t}』`),
    'REFS_END',
  ].join('\n');
}

// お試しの読書計画シート。目次があればその項目名を「」で引き、無ければ章の名前を挙げない（本番の指示文と同じ決まり）。
function planSheetAnswer(userText) {
  const about = (userText.match(/===== 本の紹介（[^）]*） =====\n([\s\S]*?)\n===== 本の紹介ここまで/) || [])[1] || '';
  const toc = ((userText.match(/===== 目次（データ） =====\n([\s\S]*?)\n===== 目次ここまで/) || [])[1] || '')
    .split('\n').map((l) => l.replace(/^- /, '').trim()).filter(Boolean);
  const purpose = ((userText.match(/得たいこと: (.+)/) || [])[1] || '').trim();
  const pick = (re) => toc.find((l) => re.test(l));
  const focus = [pick(/資産/), pick(/シナリオ/), pick(/ステージ/)].filter(Boolean).slice(0, 3);
  const skim = [pick(/資金計画/), pick(/雇用/)].filter(Boolean).slice(0, 2);
  // 概要は紹介文の写しではなく、著者のいちばんの主張を 1〜2 行（本番の指示文と同じ）。紹介も目次も無ければ節ごと出さない。
  return [
    ...(about || toc.length
      ? ['## 📖 この本の概要', '長く生きる時代には、お金より「見えない資産」を育て、人生のステージを自分で組み替えることが要になる——というのが著者の主張です。', '']
      : []),
    '## 🎯 読み方の戦略',
    `- ${purpose ? `「${purpose}」に引きつけて読む` : '自分の働き方に引きつけて読む'}`,
    '- 自分の「見えない資産」を書き出しながら読む',
    '- 次のステージの候補を1つ決めて読み終える',
    '',
    '## 📍 重点的に読む箇所（20%）',
    // &ai=fakechapter（2026-10-04）: 目次に無い章を挙げる（画面は書き終えたところで消す・lib/planChapters.js）。
    // &ai=fakechapteronly: 挙げた章がどれも目次に無い（節は決まった 1 行になる）。
    ...(fakeChapterMode() === 'fakechapteronly' ? [] : toc.length
      ? (focus.length ? focus : toc.slice(1, 3)).map((l) => `- 『${l}』: 得たいことにいちばん近い章`)
      : ['目次が手に入らないため、章の名前は挙げていません。', '- 人生の段階の分け方を説明している部分', '- 具体的な人物の例が出てくる部分']),
    ...(fakeChapterMode() ? ['- 『第9章 AI 時代の働き方』: これからの働き方の章', '- 第12章 のケーススタディ'] : []),
    '',
    '## ⏩ 流し読みでOKな箇所',
    ...(toc.length && skim.length ? skim.map((l) => `- 『${l}』: 数字の細部は流してよい`) : ['- 統計や数字の細部']),
    '',
    '## ❓ 注意点・落とし穴',
    '- 海外の事例は、日本の制度に置き換えて読む',
    '',
    '## 💡 期待される変化',
    '- 5年後の働き方を1行で書ける',
    '- 学び直しの時間を予定に入れる',
    '- 人間関係に使う時間を見直す',
    '',
    // &related=messy: 2 冊を混ぜた行・『』の無い行・実在しない本（書誌で確かめて直すか消すことの確認用・2026-10-04）
    // &related=allbad: 関連書籍がどれも確かめられない（2 冊混ぜ・実在しない本）→ 節ごと出さない（2026-10-04 ui-critic）
    ...(relatedAllBad() ? ['## 📚 関連書籍', '### 1. 『SMALL ACTIONS, BIG RESULTS』関連 または『やめない習慣』 - 架空太郎', '続け方が分かります。', '### 2. 1日1行の読書術 - 架空太郎', '毎日少しずつ読めます。'] : []),
    ...(relatedAllBad() ? [] : relatedMessy() ? DEMO_MESSY_RELATED.split('\n') : [
      '## 📚 関連書籍',
      '### 1. 『GRIT やり抜く力』- アンジェラ・ダックワース',
      '長いステージを走り切る粘り強さを、習慣として育てる考え方が補えます。',
      '### 2. 『思考の整理学』- 外山滋比古',
      '学び直しの時間を、自分の考えにまとめる力につなげられます。',
    ]),
  ].join('\n');
}

// 本人の言葉を「」で引く一節（語の途中で切らない・…で省略しない＝本番の指示文と同じ・2026-10-08）。
//   最初の文を丸ごと。長ければ、最初の読点までの一節を丸ごと（短すぎる一節なら文のまま）。
function demoQuote(t) {
  const s = String(t || '').replace(/^A\. /, '').replace(/\s+/g, ' ').trim();
  const sentence = (s.split(/[。！？!?\n]/).find((x) => x.trim()) || s).trim().replace(/[、,]+$/u, '');
  if (sentence.length <= 24) return sentence;
  const clause = sentence.split('、')[0].trim();
  return clause.length >= 6 ? clause : sentence;
}

// 「A. …」の答えを、本人が書き足した言葉にする（次の行に「（書き出し「…」を使った…）」があれば、その書き出しを除く＝本番の指示文と同じ・2026-10-08）。
function demoSpokenAnswers(block) {
  const lines = String(block || '').split('\n');
  const out = [];
  lines.forEach((l, i) => {
    if (!l.startsWith('A. ')) return;
    let a = l.slice(3).trim();
    const st = ((lines[i + 1] || '').match(/^（書き出し「(.+?)」を使った/) || [])[1];
    if (st && a.startsWith(st)) a = a.slice(st.length).replace(/^[、,\s]+/u, '').trim() || a;
    out.push(a);
  });
  return out;
}

// 🧭 お試しモードの聞き取り（本番の advisorInterview と同じ JSON の形）。
//   1 問目＝いちばん引っかかっていること／「まだ言葉にできない」のあと＝最近の場面／2 問目＝本当はどうなりたいか → まとめて止める。
function demoInterviewStep(userText) {
  const concern = (userText.match(/【ユーザーの相談内容】\n([\s\S]*?)\n\n/) || [])[1]?.trim() || '';
  const qa = (userText.match(/【これまでの問いと答え】\n([\s\S]*?)\n\n【次の問いの番号】/) || [])[1] || '';
  const answers = demoSpokenAnswers(qa);
  const spoken = answers.filter((a) => a !== '（まだ言葉にできない）');
  const lastUnsure = answers[answers.length - 1] === '（まだ言葉にできない）';
  const over = userText.includes('上限を超えた');
  const c = demoQuote(concern);
  const summary = spoken.length === 0
    ? `「${c}」ということが、いまいちばん気になっているのでしょうか。まだ言葉になっていない部分もありそうです。`
    : `「${c}」という悩みについて、「${demoQuote(spoken[0])}」と話してくれました。`
      + (spoken[1] ? `その奥に「${demoQuote(spoken[1])}」という思いがある、ということでしょうか。` : 'その奥に、まだ言葉になっていない引っかかりがありそうです。');
  // 命に関わる言葉があれば、深掘りせずにやさしく受け止めて止める（本番の指示文と同じ・画面は相談窓口の 1 行を添える）。
  if (/死にたい|消えたい|いなくなりたい/.test(`${concern}\n${qa}`)) {
    return { done: true, question: '', options: [], summary: `「${c}」と書いてくれました。いま、とてもつらい気持ちを抱えているのだと受け取りました。` };
  }
  if (over || spoken.length >= 2) return { done: true, question: '', options: [], summary };
  if (lastUnsure) {
    return { done: false, question: `最近「${c}」と感じた場面を、1 つ思い出せますか？`, options: ['きのうの夕方、', '会議が終わったあと', '週末に仕事を思い出したとき'], summary };
  }
  if (spoken.length === 0) {
    // 最初の問いは、すぐ上に見えている悩みの文を「」で引き直さない（本番の指示文と同じ・2026-11-18 ui-critic）。
    return { done: false, question: 'いま、いちばん引っかかっているのは、どんなところですか？', options: ['気づくと一日が終わっている', '大事なことほど後回しになる', '人に頼まれると断れない'], summary };
  }
  return { done: false, question: `「${demoQuote(spoken[0])}」とありましたが、本当は、どうなっていたいですか？`, options: ['夕方に自分の仕事を進めたい', '定時に帰れるようになりたい', '大事なことに集中したい'], summary };
}

// 📖 お試しの「この本で学べること」（2026-10-08）。本番と同じく、渡された「本の紹介」「目次」だけから書く。
//   目次がある本は項目名を『』で引き、無い本は章の名前を挙げない。&ai=fakechapter で目次に無い章を混ぜる（画面は消す）。
function bookBriefAnswer(userText) {
  const about = (userText.match(/===== 本の紹介（[^）]*） =====\n([\s\S]*?)\n===== 本の紹介ここまで/) || [])[1] || '';
  const toc = ((userText.match(/===== 目次（データ） =====\n([\s\S]*?)\n===== 目次ここまで/) || [])[1] || '')
    .split('\n').map((l) => l.replace(/^- /, '').trim()).filter(Boolean);
  const purpose = ((userText.match(/得たいこと: (.+)/) || [])[1] || '').replace('（未入力）', '').trim();
  const pick = (re) => toc.find((l) => re.test(l));
  const isLife = /100年|ステージ/.test(about + toc.join(''));
  // 見本の答えも本番の決まりどおり、紹介と目次に出てくる言葉だけで書く（材料に無い数字・例を足さない・2026-10-08 ui-critic）。
  if (isLife) {
    const asset = pick(/資産/);
    const scenario = pick(/シナリオ/);
    const stage = pick(/ステージ/);
    const time = pick(/時間/);
    return [
      '## 概要',
      '100年生きる時代には、「教育→仕事→引退」の3つのステージで考える人生設計は成り立たなくなる。お金に換えられない資産を育て、複数のステージを行き来する生き方が要になる。',
      '',
      '## 学べること',
      `- スキル・健康・人間関係を、お金に換えられない資産として育てる考え方${asset ? `（『${asset}』）` : ''}`,
      `- 複数のステージを行き来する生き方と、その準備のしかた${stage ? `（『${stage}』）` : ''}`,
      `- 具体的な人物のシナリオで人生設計を考える方法${scenario ? `（『${scenario}』）` : ''}`,
      `- 働き方・学び直し・家族との時間の使い方を見直す視点${time ? `（『${time}』）` : ''}`,
      ...(fakeChapterMode() ? ['- AI 時代の副業の始め方（『第9章 AI 時代の働き方』）', '- 5 年後のキャリアの描き方'] : []),
      '',
      '## 仮説の例',
      `- スキル・健康・人間関係を資産として書き出せば、${purpose ? 'これからの' : '次の'}働き方の選択肢が見えてくるのでは`,
      '- 学び直しの時間をつくれば、次のステージの準備が進むのでは',
      '- 家族との時間の使い方を見直せば、人生設計の考え方が変わるのでは',
    ].join('\n');
  }
  return [
    '## 概要',
    'いつもの場所からチーズが消えたとき、元に戻るのを待ち続けるより、変化をすぐに受け入れて動き出すほうがいい。',
    '',
    // 寓話の形をとった実用書なので「学べること」（「味わえること」は小説・物語・エッセイだけ＝本番の指示文と同じ）。
    '## 学べること',
    '- 変化にどう向き合うかを、短い寓話で考える',
    '- 変化をすぐに受け入れて動き出す者の考え方',
    '- 元に戻るのを待ち続ける者との違い',
    '',
    '## 仮説の例',
    '- 自分にとっての「チーズ」が消えたときに備えれば、変化をすぐに受け入れられるのでは',
    '- 元に戻るのを待ち続けずに動き出せば、変化への向き合い方が変わるのでは',
  ].join('\n');
}

function aiReply(store, payload, aiMode = '') {
  const last = [...(payload.messages || [])].reverse().find((m) => m.role === 'user');
  const userText = textOf(last?.content);
  const perBook = userText.match(/PERSPECTIVE_BOOKS_START =====\n([\s\S]*?)\n===== PERSPECTIVE_BOOKS_END/);
  // 行動を決める回は、本番と同じくアプリが質問の後ろに ACTION_REQUEST を付ける（ai.js の turnHint）。
  const decide = userText.includes('===== ACTION_REQUEST =====');
  if (perBook) return aiMode === 'broken' || aiMode === 'brokenfake' ? perBookBrokenAnswer(perBook[1], decide, aiMode === 'brokenfake') : perBookAnswer(perBook[1], decide, aiMode);
  const q = userText.match(/QUESTION_START =====\n([\s\S]*?)\n=====/);
  if (q) {
    // 本番は質問に近いメモを RELATED_MEMOS に分けて渡す（MEMOS からは外す）ので、両方を材料にする。
    const related = (userText.match(/RELATED_MEMOS_START =====\n([\s\S]*?)\n===== RELATED_MEMOS_END/) || [])[1] || '';
    const block = [
      (userText.match(/===== MEMOS_START =====\n([\s\S]*?)\n===== MEMOS_END/) || [])[1] || '',
      related,
    ].filter(Boolean).join('\n\n');
    // 1 回目の返事のあと（「聞き返すのはこれが最後」）・「もっと聞いて」のときは、もう 1 つ聞く（ai.js の turnHint・2026-10-08）。
    const askMore = !decide && (userText.includes('聞き返すのはこれが最後') || userText.includes('もっと聞いてほしい'));
    // 🔭 見方を変える頼み（本番の LENS・2026-10-08）。
    const lens = userText.includes('===== LENS =====') ? lensOf(q[1].trim()) : null;
    const answer = brainAnswer(store, q[1], block, aiMode, parseThread(userText), parseVoice(userText), decide, userText.includes('===== BOOK_LOOKUP ====='), related, askMore, lens);
    // 📕 積読から答える（本番の BRAIN_SYSTEM ルール 11・2026-10-11）: 積読を尋ねたときは、まだ読んでいない本の最初の 1 冊を
    //   結論のあとに 1 文で挙げる（中身は語らない・書誌の紹介の言葉だけ）。
    const unread = (userText.match(/===== UNREAD_BOOKS_START =====\n([\s\S]*?)\n===== UNREAD_BOOKS_END/) || [])[1] || '';
    const firstUnread = (unread.match(/◆『([^』]+)』/) || [])[1];
    // 続きの回（ここで答えと行動を）でも、会話のはじめに積読を尋ねていれば挙げる（塊の後ろ＝会話と質問に含まれるか）。
    if (firstUnread && /積読|読んでいない/.test(userText.split('===== UNREAD_BOOKS_END =====')[1] || '')) {
      return answer.replace(/【結論】\n([^\n]*)/, (m, line) => `【結論】\n${line}\n積読にある『${firstUnread}』が、この悩みに役立ちそうです。紹介を読むと、いまの状況に近い話を扱っています。`);
    }
    return answer;
  }
  // 📷 写真から書き起こし（本番と同じく、本文だけを返す）。
  //   &lpshot=1（LP・App Store の画像）は、実在の本の一節に見えない、自分で書いた付箋のような短い文にする（2026-10-08）。
  if (payload.purpose === 'ocr' && lpShotOn()) return '1on1 は、まず相手の話を最後まで聞く時間にする。自分が話すのは最後の 5 分だけ。';
  // 📚 本棚の写真から本を追加（2026-11-22）: 読めた本の行（見つかる本・近い本・見つからない本・本棚にある本を混ぜる）。
  //   &shelfscan=none は 1 冊も読めなかった。
  if (payload.purpose === 'shelf_scan') {
    if (new URLSearchParams(window.location.search).get('shelfscan') === 'none') return 'なし';
    // &lpshot=1（LP・App Store の画像・2026-11-23）: 書店で見つかる本だけ（「見つかりませんでした」を宣伝の画像に写さない）
    if (lpShotOn()) return ['考え方 ／ 稲盛和夫', '7つの習慣 ／ スティーブン・R・コヴィー', '影響力の武器 ／ ロバート・B・チャルディーニ', 'ファクトフルネス ／ ハンス・ロスリング', '伝え方が9割 ／ 佐々木圭一', '思考の整理学 ／ 外山滋比古', 'メモの魔力 ／ 前田裕二'].join('\n');
    return ['イシューからはじめよ ／ 安宅和人', '考え方 ／ 稲盛和夫', 'エッセンシャル思考 ／ グレッグ・マキューン', '嫌われる勇気 ／ 岸見一郎', '確率思考の戦略論 ／ 森岡毅', '7つの習慣 ／ スティーブン・R・コヴィー', 'チームの名前が読めない本 ／'].join('\n');
  }
  if (payload.purpose === 'ocr') return '成果を上げるには、まず自分の時間がどこに使われているかを知ることから始めなければならない。時間の記録をとり、ムダな仕事を捨て、まとまった時間をつくる。';
  const system = textOf(payload.system);
  // AI 選書: 聞き取り（1 回に問い 1 つ・前の言葉を引く・毎回まとめつき・2026-10-08）と、おすすめ（本番と同じ JSON ブロック）
  // 本を探す言葉（本番は聞き取りの AI が毎回出す・本の候補を集める・2026-11-17）
  if (system.includes('本を選ぶための聞き取り')) return JSON.stringify({ ...demoInterviewStep(userText), keywords: ['時間術', '集中', 'マネジャー'] });
  if (system.includes('RECOMMENDATIONS_START')) {
    // 「なぜあなたに」は、ヒアリングで実際に選んだ答え（「A. …」の行）だけを引く。選んでいない選択肢は言わない（2026-09-29）。
    const answers = userText.split('\n').filter((l) => l.startsWith('A. ')).join('\n');
    const chose = (opt) => answers.includes(opt);
    // 本人の直し（最優先）→ 最後の答え → 相談、の順に本人の言葉を「」で引く（本番の指示文と同じ・2026-10-08）。
    const fix = (userText.match(/【本人の直し（最優先）】\n([^\n]+)/) || [])[1] || '';
    const lastA = demoSpokenAnswers(userText).filter((a) => a !== '（まだ言葉にできない）').pop() || '';
    const said = demoQuote(fix || lastA || (userText.match(/【相談内容】\n([^\n]+)/) || [])[1] || '');
    // 引用した言葉に、この本のやり方がどう効くかを続けて書く（引用と結論をつなげる）。
    const saidWhy = !said ? ''
      : /断れ|頼まれ|任せ/.test(said) ? `「${said}」とありました。先に自分の時間を予定に入れておけば、頼まれても「その時間は埋まっています」と言えるようになります。`
        : /時間|一日|会議|メール/.test(said) ? `「${said}」とありました。邪魔の入らない時間を先に予定へ入れて守るやり方で、その時間を取り戻せます。`
          : `「${said}」とありました。大事なことに使う時間を先に押さえるやり方が、その手がかりになります。`;
    const delegate = ['人に任せられない', 'チームが自走する'].find(chose);
    const recs = [
      { title: '大事なことに集中する', author: 'カル・ニューポート',
        why: saidWhy ? saidWhy
          : chose('時間が足りない') ? '邪魔の入らない時間を先に確保するやり方が、「時間が足りない」にそのまま効きます。'
          : chose('大事な仕事に集中できる') ? '邪魔の入らない時間を先に確保するやり方で、「大事な仕事に集中できる」状態に近づけます。'
            : '邪魔の入らない時間を先に確保するやり方で、大事な仕事に使える時間が増えます。',
        core: '深い仕事の時間を、予定より先に押さえる。', focus: '第2部のルール1〜2', duration: '2週間で読了、1か月で実践' },
      { title: '時間術大全', author: 'ジェイク・ナップ',
        why: chose('優先順位が決められない') ? '毎日 1 つ「ハイライト」を決める習慣で、「優先順位が決められない」迷いが減ります。'
          : chose('定時で帰れる') ? '毎日 1 つ「ハイライト」を決める習慣で、やることが絞れて「定時で帰れる」日が増えます。'
            : '毎日 1 つ「ハイライト」を決める習慣で、何から手を付けるかに迷う時間が減ります。',
        core: '今日のハイライトを 1 つだけ決める。', focus: '「ハイライト」の章', duration: '1週間で読了、2週間で実践' },
      { title: 'プロフェッショナルマネジャー', author: 'ハロルド・ジェニーン',
        why: delegate ? `結果から逆算して任せる考え方が、「${delegate}」の手がかりになります。`
          : '結果から逆算して任せる考え方が、ひとりで抱え込まない手がかりになります。',
        core: '終わりから始めて、そこへ到達するためにできる限りのことをする。', focus: '第3章', duration: '3週間で読了、2か月で実践' },
      // &ai=mixedrec: 書名の欄に 2 冊を混ぜたカード（「A または B」）。画面は 1 冊ずつ確かめて、見つかった 1 冊のカードにする（2026-10-04）。
      ...(aiMode === 'mixedrec' ? [{ title: '7つの習慣 または やめる習慣', author: 'スティーブン・R・コヴィー',
        why: '自分で選んで動く「主体性」の考え方が、任せ方の土台になります。',
        core: '反応する前に、自分で選ぶ。', focus: '主体性の考え方', duration: '3週間で読了、1か月で実践' }] : []),
    ];
    // &ai=fakebook: 候補の外の、世の中に無い本（本番で起きた『ザ・マネジャー』・2026-11-17）。書誌に無いのでカードに出ない。
    if (aiMode === 'fakebook') {
      recs.splice(1, 0, { title: 'ザ・マネジャー', author: '架空太郎', why: '任せ方の型が分かります。', core: '結果で任せる。', focus: '任せ方', duration: '2週間で読了' });
    }
    // 📚 本の候補（本番はアプリが書店の検索で集めて渡す・2026-11-17）: 候補にある本は、その印（C1 など）を付ける。
    //   &verify=down|mixed|slow のときは付けない（1 冊ずつ確かめる形を確かめるため）。
    const candLines = [...userText.matchAll(/^(C\d+)『([^』]+)』/gm)];
    if (candLines.length && !new URLSearchParams(window.location.search).get('verify')) {
      for (const r of recs) {
        const hit = candLines.find((m) => m[2] === r.title);
        if (hit) r.key = hit[1];
      }
    }
    // &ai=allmixed: どのカードも 2 冊を混ぜた書名で、どれも確かめられない（出せるカードが 0 枚＝ErrorMessage の確認用・2026-10-04）
    if (aiMode === 'allmixed') {
      recs.splice(0, recs.length,
        { title: '時間の使い方の本 または 集中の本', author: '架空太郎', why: '時間の使い方が変わります。', core: '時間を先に押さえる。', focus: '時間の使い方', duration: '2週間で読了' },
        { title: '任せ方シリーズ', author: '架空花子', why: '任せ方が分かります。', core: '結果から任せる。', focus: '任せ方', duration: '3週間で読了' });
    }
    // 🗣 最近の相談（本番は先頭の参考ターンで渡す・ai.js の recentConsultsBlock・2026-10-11）。あれば、いちばん新しい相談を 1 か所だけ踏まえる。
    const allText = (payload.messages || []).map((m) => textOf(m.content)).join('\n');
    const recent = (allText.match(/【最近の相談[^】]*】\n・(.+?)の相談「([^」\n]+)」/) || []);
    const baseIntro = recent[2]
      ? `${recent[1]}の相談「${recent[2]}」も踏まえて、時間の使い方と任せ方の両方に効く本を選びました。`
      : 'お話を伺って、時間の使い方と任せ方の両方に効く本を選びました。';
    // &ai=tastefew: 本の選び方（名著・新しい本・いま話題）に合う本が少なかった回（前置きで一言・2026-11-19・lib/bookTaste.js）
    const tasteAsked = (allText.match(/【本の選び方】本人は「([^」]+)」を選んだ/) || [])[1];
    const intro = aiMode === 'tastefew' && tasteAsked
      ? `${tasteAsked}に当たる本は少なかったので、悩みに合うことを優先して選びました。${baseIntro.replace(/^お話を伺って、/, '')}`
      : baseIntro;
    return [
      '## 👋 はじめに', intro, '',
      '## 📚 おすすめの本', '', 'RECOMMENDATIONS_START', JSON.stringify(recs, null, 2), 'RECOMMENDATIONS_END', '',
      // 4 行目は JSON に無い架空の書名（本番で起きた漏れの再現・2026-09-30）。画面では lib/advisorProse.js が消し、番号も 1〜3 のまま。
      '## 📋 読む順番のおすすめ', '1. 『大事なことに集中する』 — 集中できる時間をつくる', '2. 『チームを動かす最強の時間術 ハイライト実践編』 — 仕上げに', '3. 『時間術大全』 — 毎日の 1 つを決める', '4. 『プロフェッショナルマネジャー』 — 結果から逆算して任せる', '',
      '## 💬 まとめ', '一冊ずつ、明日できる一歩に変えていきましょう。',
    ].join('\n');
  }
  // 📖 この本で学べること（2026-10-08）
  if (payload.purpose === 'book_brief') return bookBriefAnswer(userText);
  // 🔗 重なり（2026-11-25）: 本番は 2 つの記録だけから「共通・違い・問い」の 3 行。&overlap=fail は読めない答え。
  if (payload.purpose === 'overlap') {
    if (new URLSearchParams(window.location.search).get('overlap') === 'fail') return 'うまく書けませんでした。';
    return '共通: 答えを渡すより、問いで相手に考えてもらうと人が動くという見方\n違い: 片方は考え方として、もう片方は実際にやってみた場面として書いている\n問い: 次の 1on1 で、答えを言う前に何を聞いてみる？';
  }
  // 🧭 目標の深掘り・ロードマップ（2026-11-15・demoGoals.js）
  if (payload.purpose === 'goal_interview') return goalInterviewAnswer(userText);
  if (payload.purpose === 'goal_roadmap' && userText.includes('【最近のメモ')) return goalPhaseBooksAnswer();
  if (payload.purpose === 'goal_roadmap' && userText.includes('【いまのロードマップ】')) return goalRoadmapUpdateAnswer(userText, new URLSearchParams(window.location.search));
  if (payload.purpose === 'goal_roadmap') return goalRoadmapAnswer(userText);
  // 📖 読書計画シート（2026-10-02）: 本番と同じく、渡された「本の紹介」「目次」だけから概要と重点箇所を書く。
  if (system.includes('『読書計画シート』を作成')) return planSheetAnswer(userText);
  return [
    '## 💡 お試しモードの応答',
    'これはお試しモードの仮の応答です。本番では、ここに AI の回答が表示されます。',
    '',
    '- 画面の流れや文言の確認用に、固定の文章を返しています',
    '- 相談だけは、実際に入っているメモから答えます',
  ].join('\n');
}

// 本物の fetch と同じく、止める合図（AbortSignal）で待ちをやめて AbortError にする（2026-09-30）。
//   お試しモードで「止める」・画面を離れたときに、裏で答えが流れ続けないように。
const abortError = () => {
  try { return new DOMException('The operation was aborted.', 'AbortError'); } catch { const e = new Error('The operation was aborted.'); e.name = 'AbortError'; return e; }
};
function wait(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(abortError()); return; }
    const t = setTimeout(() => { signal?.removeEventListener?.('abort', onAbort); resolve(); }, ms);
    function onAbort() { clearTimeout(t); reject(abortError()); }
    signal?.addEventListener?.('abort', onAbort, { once: true });
  });
}

// stallAt: その文字数まで書いたところで長く止まる（書いている途中の画面を撮る &ai=stall 用）。
// extra: message_stop のあとに送る独自の枠（相談のトークンを返した知らせ orime_token_refund など）。
// signal: 止める合図。来たら流すのをやめてストリームをエラーにする（本物と同じ）。
function sseResponse(text, stopReason = 'end_turn', stallAt = -1, extra = null, signal = null) {
  const enc = new TextEncoder();
  const chunks = stallAt > 0
    ? [...(text.slice(0, stallAt).match(/[\s\S]{1,14}/g) || []), null, ...(text.slice(stallAt).match(/[\s\S]{1,14}/g) || [])]
    : (text.match(/[\s\S]{1,14}/g) || ['']);
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj) => controller.enqueue(enc.encode(`data: ${JSON.stringify(obj)}\n\n`));
      send({ type: 'message_start' });
      try {
        for (const c of chunks) {
          // eslint-disable-next-line no-await-in-loop
          if (c === null) { await wait(60000, signal); continue; }
          if (signal?.aborted) throw abortError();
          send({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: c } });
          // eslint-disable-next-line no-await-in-loop
          await wait(18, signal);
        }
      } catch (e) {
        try { controller.error(e); } catch { /* ignore */ }
        return;
      }
      send({ type: 'message_delta', delta: { stop_reason: stopReason } });
      send({ type: 'message_stop' });
      if (extra) controller.enqueue(enc.encode(`event: ${extra.type}\ndata: ${JSON.stringify(extra)}\n\n`));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

function googleBooks(url) {
  const q = decodeURIComponent((url.match(/[?&]q=([^&]*)/) || [])[1] || '').replace(/\+/g, ' ');
  const isbn = (q.match(/isbn:(\d+)/) || [])[1];
  const tokens = q.replace(/isbn:\d+/, '').split(/\s+/).filter(Boolean);
  const items = SEARCH_CATALOG
    .filter(([title, author, i]) =>
      (isbn ? i === isbn : tokens.some((t) => title.includes(t) || author.includes(t))))
    .map(([title, author, i, publisher, year]) => ({
      volumeInfo: {
        title, authors: [author], publisher, publishedDate: year, pageCount: 256,
        ...(realDemoCover(title) ? { imageLinks: { thumbnail: realDemoCover(title) } } : {}),
        industryIdentifiers: [{ type: 'ISBN_13', identifier: i }],
      },
    }));
  return json({ totalItems: items.length, items });
}

// 🧭 お試しモードの Jev（偽物）。悩みごとの言葉の手がかり（意味の近さのまね）で確率を決める。
const JEV_DEMO_PURPOSES = new Set(['memo_relevance', 'intent']);
const JEV_DEMO_CONCERNS = {
  人を動かす: /部下|メンバー|後輩|マネージャー|1on1|人に動いて|批判|命令|任せ/,
  抱えすぎ: /抱え|手が回ら|忙し|やらない|断る|持ち帰|バッファ|予定/,
  会議: /会議|結論|決めて|イシュー/,
  評価: /評価|承認|人の目|他人の課題|気にな/,
  忘れる: /忘れ|記憶|見返|アウトプット|話す/,
};
function demoJevResult(purpose, input) {
  if (purpose === 'memo_relevance') {
    // 相談の悩みごとの手がかり（意味の近さのまね）。「報告」のような語の重なりだけでは選ばない。
    const concernsOf = (text) => Object.entries(JEV_DEMO_CONCERNS).filter(([, re]) => re.test(String(text || ''))).map(([k]) => k);
    const q = concernsOf(input.question);
    const scores = {};
    for (const m of input.memos || []) scores[m.id] = concernsOf(m.text).some((t) => q.includes(t)) ? 0.82 : 0.08;
    return { scores };
  }
  return { intent: /どの本|何の本|なんの本|だっけ/.test(String(input.question || '')) ? 'lookup' : 'consult', confidence: 0.8, probabilities: null };
}

export function installDemoFetch(store) {
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input, init = {}) => {
    const url = typeof input === 'string' ? input : input?.url || '';
    const signal = init?.signal || (typeof input === 'object' ? input?.signal : null) || null;
    if (url.includes('/api/claude')) {
      if (signal?.aborted) throw abortError();
      let payload = {};
      try { payload = JSON.parse(init.body || '{}'); } catch { /* ignore */ }
      // &ai=fail: AI がエラーを返す（エラー表示の確認用）/ &ai=slow: 答えがなかなか返らない（読み込み中の確認用）
      // / &ai=cut: 答えが長さの上限で途中まで（stop_reason 'max_tokens'・途中切れの表示の確認用）
      // / &ai=stall: 書き始めてから、本ごとの答えなら 1 冊目の視点の途中（そのほかは 3 割ほど）で長く止まる
      //   （書いている途中の形の確認用）/ &ai=broken: 本ごとの答えの ◆ の形が崩れる（段落で見せる確認用）。
      const aiMode = new URLSearchParams(window.location.search).get('ai');
      if (aiMode === 'fail') {
        await wait(400, signal);
        return json({ error: { message: 'サーバーで問題が起きました。' } }, 500);
      }
      if (aiMode === 'slow') await wait(60000, signal);
      // 🧭 Jev（判断のモデル・?jev=1 のときだけアプリが送る）の見本: 言葉の手がかりで「はい」の確率を決める偽物。
      //   本番（api/_jevRelay.js）と同じく、いつも 200・トークンは数えない。&jev=down で「使えない」（{ jev: null }）。
      if (JEV_DEMO_PURPOSES.has(payload.purpose)) {
        await wait(250, signal); // 本番の Jev（約 70〜500ms）くらい
        if (new URLSearchParams(window.location.search).get('jev') === 'down') return json({ jev: null, reason: 'upstream' });
        return json({ jev: { result: demoJevResult(payload.purpose, payload.jev || {}), ms: 180 } });
      }
      // 本番（api/claude.js・api/_aiAccess.js）と同じ決まりをまねる:
      //   契約なし＝無料プラン: 相談（purpose 'consult'）とこの本で学べること（'book_brief'）だけ・毎月 30 トークン（'free-YYYY-MM'）。ほかは 402 plan_required
      //     🌱 アカウントを作った月（日本時間）だけ 60 トークン（本番はサーバーが auth の created_at で決める・2026-10-09）
      //   無料期間: 150 トークン（'trial-終わる日'）/ 有料: 毎月 800 トークン（'YYYY-MM'）→ 使い切ったら 429
      //   「最後の 1 回」: 使ったトークン（切り上げ）が上限未満なら始められる。
      const jstNow = new Date(Date.now() + 9 * 3600 * 1000);
      const month = jstNow.toISOString().slice(0, 7);
      const nextFirst = `${(jstNow.getUTCMonth() + 1) % 12 + 1}\u2060月\u20601\u2060日`;
      const sub = store.table('subscriptions').find((r) => r.status === 'active');
      const tier = !sub ? 'free' : sub.period_type === 'trial' ? 'trial' : 'paid';
      // 🧭 目標の深掘り・ロードマップの状態の確認（2026-11-15）: &goalai=fail＝失敗・&goalai=slow＝つくっている間のまま。
      const goalAi = new URLSearchParams(window.location.search).get('goalai');
      // 🔗 &overlap=slow: 重なりの AI が考えている間のまま（2026-11-25）。
      if (payload.purpose === 'overlap' && new URLSearchParams(window.location.search).get('overlap') === 'slow') await wait(60000, signal);
      if ((payload.purpose === 'goal_interview' || payload.purpose === 'goal_roadmap') && goalAi) {
        if (goalAi === 'slow' || (goalAi === 'slowmap' && payload.purpose === 'goal_roadmap')) await wait(60000, signal);
        if (goalAi === 'fail') return json({ error: { message: 'upstream error' } }, 500);
      }
      // 📷 無料プランの写真から書き起こし: 相談のトークンとは別に、毎月 10 回（'freeocr-YYYY-MM' の calls・2026-10-02）。
      if (tier === 'free' && (payload.purpose === 'ocr' || payload.purpose === 'shelf_scan')) {
        const rows = store.table('ai_usage');
        let row = rows.find((r) => r.period_month === `freeocr-${month}`);
        if (!row) { row = { user_id: store.session?.user?.id, period_month: `freeocr-${month}`, calls: 0, cost_mjpy: 0 }; rows.push(row); }
        if (row.calls >= 10) {
          return json({ error: { message: `今月の写真から書き起こしは、ここまでです。${nextFirst}に 10 回に戻ります。` }, error_code: 'free_ocr_limit_reached' }, 402);
        }
        row.calls += 1;
        await wait(900, signal);
        return json({ content: [{ type: 'text', text: aiReply(store, payload, aiMode) }], stop_reason: 'end_turn' });
      }
      // 📖 この本で学べること（book_brief）も無料プランで使える（相談と同じ無料のトークンから・2026-10-08）。
      if (tier === 'free' && !['consult', 'book_brief', 'goal_interview', 'goal_roadmap', 'overlap', 'advisor_interview', 'book_advisor'].includes(payload.purpose)) {
        return json({ error: { message: 'この AI 機能は、プランでご利用いただけます。' }, error_code: 'plan_required' }, 402);
      }
      const trialEnd = sub?.current_period_end ? new Date(Date.parse(sub.current_period_end) + 9 * 3600 * 1000) : null;
      const key = tier === 'free' ? `free-${month}` : tier === 'trial' ? `trial-${trialEnd ? trialEnd.toISOString().slice(0, 10) : month}` : month;
      const createdMonth = (() => {
        const t = Date.parse(store.session?.user?.created_at || '');
        return Number.isFinite(t) ? new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 7) : '';
      })();
      const allowance = tier === 'free' ? (createdMonth === month ? 60 : 30) : tier === 'trial' ? 150 : 800;
      const rows = store.table('ai_usage');
      let row = rows.find((r) => r.period_month === key);
      if (!row) { row = { user_id: store.session?.user?.id, period_month: key, calls: 0, cost_mjpy: 0 }; rows.push(row); }
      const used = Math.ceil((row.cost_mjpy || 0) / 300 - 1e-9);
      // 追加トークン（買い足し）: その月の分を使い切ったら、古いロットから使う（期限なし・supabase_ai_token_credits.sql と同じ）。
      const lots = store.table('ai_token_lots')
        .filter((l) => l.tokens_left > 0)
        .sort((a, b) => String(a.purchased_at).localeCompare(String(b.purchased_at)));
      const lotBalance = lots.reduce((n, l) => n + l.tokens_left, 0);
      // &freepool=out: 無料の AI の全体の予算が尽きた（api/_freePool.js・2026-11-26）。本人のトークンは残っている。
      if (tier === 'free' && new URLSearchParams(window.location.search).get('freepool') === 'out') {
        return json({ error: { message: `今月の無料の AI は、使う方がとても多く、ここまでになりました。${nextFirst}に戻ります。あなたのメモから探す答えは、いつでも使えます。` }, error_code: 'free_limit_reached', free_pool: true }, 402);
      }
      if (used >= allowance + (row.lot_tokens || 0) + lotBalance) {
        if (tier === 'free') {
          return json({ error: { message: `今月のトークンは、ここまでです。${nextFirst}に 30 トークンに戻ります。` }, error_code: 'free_limit_reached' }, 402);
        }
        const message = tier === 'trial'
          ? `無料期間のトークンは、ここまでです。無料期間が終わる${trialEnd.getUTCMonth() + 1}\u2060月\u2060${trialEnd.getUTCDate()}\u2060日から、毎月 800 トークン使えます。`
          : `今月のトークンは、ここまでです。${nextFirst}に 800 トークンに戻ります。`;
        return json({ error: { message }, error_code: 'monthly_budget_exceeded', ...(tier === 'trial' ? { trial: true } : null) }, 429);
      }
      // 使った量（目安）: 相談 約 3 トークン（Haiku 5.5 の実際＝ANSWER_TOKENS・2026-11-27 に約 9 から）・AI 選書 約 20・そのほか 約 3。
      row.calls += 1;
      const callMjpy = payload.purpose === 'consult' ? 840 : payload.purpose === 'book_brief' ? 420 : (payload.max_tokens || 0) >= 3000 ? 6000 : 900;
      row.cost_mjpy = (row.cost_mjpy || 0) + callMjpy;
      // 🪙📊 使い道の内訳（api/claude.js の add_ai_purpose_cost と同じ・関係するメモが無かった相談は下で戻す）。
      if (!(aiMode === 'noinfo' && payload.purpose === 'consult')) addDemoPurposeCost(row, payload.purpose, callMjpy);
      // その月の分を超えた分を、追加分から差し引く（settle_token_overflow）。
      let need = Math.max(0, Math.ceil(row.cost_mjpy / 300 - 1e-9) - allowance) - (row.lot_tokens || 0);
      if (need > 0) {
        row.lot_tokens = (row.lot_tokens || 0) + need;
        for (const l of lots) {
          if (need <= 0) break;
          const take = Math.min(l.tokens_left, need);
          l.tokens_left -= take;
          need -= take;
        }
      }
      await wait(500, signal);
      // &ai=noinfo: 関係するメモが無いと答え、トークンを返す（本番の api/claude.js と同じく message_stop のあとに
      //   orime_token_refund の枠を送る・相談の答えの下の「トークンは使っていません」の確認用）。
      const noInfo = aiMode === 'noinfo' && payload.purpose === 'consult';
      if (noInfo) { row.calls -= 1; row.cost_mjpy = Math.max(0, (row.cost_mjpy || 0) - 840); }
      const full = noInfo
        ? ['【結論】', 'あなたの読書記録には、このトピックに関する情報がまだありません。このテーマの本を読んだら、心が動いた一行をメモに残すと、ここで答えられるようになります。'].join('\n')
        : aiReply(store, payload, aiMode);
      const cut = aiMode === 'cut';
      // 途中切れ: 本文の前半だけ返す（文の途中で切れる）。
      const text = cut ? full.slice(0, Math.max(40, Math.floor(full.length * 0.6))) : full;
      const stopReason = cut ? 'max_tokens' : 'end_turn';
      if (payload.stream) {
        let stallAt = -1;
        if (aiMode === 'stall') {
          const v = text.indexOf('\n視点：');
          stallAt = v > 0 ? v + 40 : Math.floor(text.length * 0.3);
        }
        return sseResponse(text, stopReason, stallAt, noInfo ? { type: 'orime_token_refund', reason: 'no_info', tokens: 9 } : null, signal);
      }
      return json({ content: [{ type: 'text', text }], stop_reason: stopReason });
    }
    if (url.includes('/api/cover') && /[?&](library|libraries)=/.test(url)) {
      // 📚 図書館で借りる（カーリル・2026-12-01・本番は api/_library.js）。&library=off＝鍵なし（出さない）・fail＝つながらない・
      //   none＝どの図書館にも無い・slow＝調べている途中のまま。はじめは 1 回「調べています」を返してから答える（本番の continue と同じ）。
      const mode = new URLSearchParams(window.location.search).get('library');
      const u = new URL(url, window.location.origin).searchParams;
      if (mode === 'off') return json({ configured: false });
      if (u.get('library') === 'status') return json({ configured: true });
      await wait(mode === 'slow' ? 60000 : 500, signal);
      if (mode === 'fail') return json({ error: 'unavailable' }, 502);
      if (u.get('libraries') !== null) {
        const pref = u.get('libraries') || '';
        const cities = pref === '東京都' ? ['千代田区', '中央区', '港区', '新宿区', '文京区', '台東区', '墨田区', '江東区', '品川区', '目黒区', '大田区', '世田谷区', '渋谷区', '中野区', '杉並区', '練馬区']
          : ['中央市', '東市', '西市', '南町', '北村'];
        return json({ configured: true, systems: [
          { systemid: 'Demo_Pref', name: `${pref}立図書館`, city: '', libs: 2 },
          ...cities.map((c, i) => ({ systemid: `Demo_${i}`, name: `${pref}${c}`, city: c, libs: 3 + (i % 9) })),
        ] });
      }
      const ids = (u.get('systems') || '').split(',').filter(Boolean);
      if (!u.get('session')) return json({ configured: true, done: false, session: 'demo', systems: ids.map((systemid) => ({ systemid, status: 'running', reserveUrl: '', libs: [] })) });
      const sample = [
        [{ name: '中央図書館', state: '貸出可' }, { name: '経堂図書館', state: '貸出可' }, { name: '梅丘図書館', state: '貸出中' }],
        [{ name: '中央図書館', state: '貸出中' }, { name: '多摩図書館', state: '予約中' }],
        [{ name: '本館', state: '館内のみ' }],
      ];
      return json({ configured: true, done: true, session: 'demo', systems: ids.map((systemid, i) => ({
        systemid, status: 'ok', reserveUrl: 'https://calil.jp/',
        libs: mode === 'none' ? [] : sample[i % sample.length],
      })) });
    }
    if (url.includes('/api/cover') && /[?&]author_books=/.test(url)) {
      // ✍️ 著者の本（2026-11-25・本番は楽天の著者検索・発売日の新しい順）。お試しは「これから出る本」「最近の本」と見本の本。
      const mode = new URLSearchParams(window.location.search).get('authors');
      await wait(mode === 'slow' ? 60000 : 400, signal);
      if (mode === 'fail') return json({ error: 'unavailable', books: [] }, 502);
      // &authors=empty: 書店で、この著者の本が 1 冊も見つからない（2026-11-26）
      if (mode === 'empty') return json({ books: [] });
      const name = (() => { try { return new URL(url, window.location.origin).searchParams.get('author_books') || ''; } catch { return ''; } })();
      const day = (n) => { const d = new Date(appNow().getTime() + n * 86400000); return { iso: d.toISOString().slice(0, 10), ja: `${d.getFullYear()}年${String(d.getMonth() + 1).padStart(2, '0')}月${String(d.getDate()).padStart(2, '0')}日` }; };
      const up = day(24); const recent = day(-20);
      const seedBooks = DEMO_BOOKS.filter((b) => String(b[1] || '').includes(name)).map((b, i) => ({ title: b[0], author: b[1], isbn: b[2], pubdate: '2022年03月', release: '2022-03-31', cover: coverSvg(b[0], b[1], i), reissue: false }));
      return json({ books: [
        { title: `${name}の、これから出る本（お試し）`, author: name, isbn: '9784000990001', pubdate: up.ja, release: up.iso, cover: '', reissue: false },
        { title: `${name}の、最近の本（お試し）`, author: name, isbn: '9784000990002', pubdate: recent.ja, release: recent.iso, cover: '', reissue: false },
        ...seedBooks,
      ] });
    }
    if (url.includes('/api/cover') && /[?&]search=/.test(url)) {
      // 本の検索（2026-10-02・本番は楽天の売上順 → Google → NDL）。&search=fail は失敗（端末の検索に切り替わる）・
      //   &search=old は「サーバーの検索が無い」（直す前と同じく端末だけで探す・比べる用）。
      //   &search=slow は答えがなかなか返らない（読み込み中の形の確認用）。
      const mode = new URLSearchParams(window.location.search).get('search');
      await wait(mode === 'slow' ? 60000 : 300, signal);
      if (mode === 'fail') return json({ error: 'unavailable', results: [] }, 502);
      if (mode === 'old') return json({ error: 'お試しモードでは使えません' }, 503);
      const q = (() => { try { return new URL(url, window.location.origin).searchParams.get('search') || ''; } catch { return ''; } })();
      return json(demoServerSearch(q));
    }
    if (url.includes('/api/cover')) {
      // 見本の本の一覧にある本は「実在する」と答える（AI 選書の実在確認で全部が疑わしく見えないように）。
      const params = (() => { try { return new URL(url, window.location.origin).searchParams; } catch { return new URLSearchParams(); } })();
      const title = params.get('title') || '';
      // 🏷 本の分野（?fields=1・2026-10-11）: 本番はサーバーが書店のジャンル → AI → 言葉で決める。お試しは見本の紹介文と
      //   ジャンルを端末と同じ仕分けにかけ、AI で決めたものとして返す。&fieldsrv=down でつながらない（端末の仕分けだけ）。
      if (params.get('fields') === '1') {
        const srv = new URLSearchParams(window.location.search).get('fieldsrv');
        // &fieldsrv=down: つながらない（「分野を自動で選べませんでした。」）／&fieldsrv=slow: 見立てに 30 秒（待っている間の骨組み）
        if (srv === 'down') { await new Promise((r) => setTimeout(r, 600)); return json({ error: 'unavailable' }, 502); }
        if (srv === 'slow') await new Promise((r) => setTimeout(r, 30000));
        else await new Promise((r) => setTimeout(r, 800));
        const isbn = params.get('isbn') || '';
        // AI の見立ての見本（端末の言葉だけでは決めきれない本）
        if (DEMO_AI_FIELDS[isbn]) return json({ fields: DEMO_AI_FIELDS[isbn], source: 'ai', genreIds: DEMO_GENRES[isbn] || [], version: 2 });
        const base = DEMO_BOOK_INFO[isbn] || {};
        const r = classifyBookDetailed({ title: params.get('title') || '', description: base.description || '', toc: base.toc || [], genreIds: DEMO_GENRES[isbn] || [] });
        return json({ fields: r.fields, source: r.fields.length ? 'ai' : 'none', genreIds: DEMO_GENRES[isbn] || [], version: 1 });
      }
      if (params.get('fieldvote') === '1') return json({ ok: true });
      // 📖 この本について（?info=1・2026-10-02）: 見本の紹介文と目次。&info=none＝どの本も見つからない／&info=slow＝3 秒待つ。
      if (params.get('info') === '1') {
        const mode = new URLSearchParams(window.location.search).get('info');
        if (mode === 'slow') await new Promise((r) => setTimeout(r, 3000));
        //   &info=toconly＝目次だけ（楽天の商品説明の【目次】から）／&info=mixed＝紹介は出版社・目次は楽天（取得元が違う）。
        const base = DEMO_BOOK_INFO[params.get('isbn') || ''];
        const sampleToc = ['第1章 変化に気づく', '第2章 古いチーズを手放す', '第3章 新しいチーズを探す', '第4章 変化を楽しむ'];
        let hit = mode === 'none' ? null : base;
        if (base && mode === 'toconly') hit = { ...base, description: '', source: '', toc: base.toc.length ? base.toc : sampleToc, tocSource: 'rakuten' };
        // &info=thin＝紹介が短く目次も無い（この本で学べることを作れない本・2026-10-09）。
        if (base && mode === 'thin') hit = { ...base, description: base.description.slice(0, 20), toc: [] };
        if (base && mode === 'mixed') hit = { ...base, source: 'openbd', toc: base.toc.length ? base.toc : sampleToc, tocSource: 'rakuten' };
        // 楽天ブックスのジャンル（分野の手がかり・2026-10-11）。&info=none でも本番と同じくジャンルだけは返る本がある。
        const genreIds = DEMO_GENRES[params.get('isbn') || ''] || [];
        return json({ ...(hit || { description: '', toc: [], source: '', tocSource: '', pages: 0, pubdate: '', isbn: params.get('isbn') || '' }), genreIds });
      }
      // 実在の判定（?verify=1）は本番と同じく書名がまるごと同じ本だけを「実在」にする（2026-09-30）。
      if (params.get('verify') === '1') {
        // &verify=down: 検索元がどれも答えない（「確認できませんでした」の確認用）。
        const mode = new URLSearchParams(window.location.search).get('verify');
        if (mode === 'down') return json({ cover: '', isbn: '', candidates: [], verified: null }, 200);
        // &verify=slow: 確かめるのに 1 冊 3 秒かかる（確かめている途中の骨組みの確認用・2026-10-04）
        if (mode === 'slow') await new Promise((r) => setTimeout(r, 3000));
        // &verify=mixed: 1 冊目だけ確かめられない（カードごとの「確認できませんでした」の確認用）。
        if (mode === 'mixed' && title === '大事なことに集中する') return json({ cover: '', isbn: '', candidates: [], verified: null }, 200);
        const exact = title && SEARCH_CATALOG.find(([t]) => t === title);
        return json(exact ? { cover: realDemoCover(exact[0]), isbn: exact[2], candidates: [], verified: true } : { cover: '', isbn: '', candidates: [], verified: false });
      }
      const hit = title && SEARCH_CATALOG.find(([t]) => t === title || t.includes(title) || title.includes(t));
      return json(hit ? { cover: realDemoCover(hit[0]), isbn: hit[2] } : { cover: null });
    }
    // 自前の /api/ だけを止める（NDL の /api/opensearch まで止めると、該当なしが常にエラーに見える）。
    const isOwnApi = url.startsWith('/api/') || url.startsWith(`${window.location.origin}/api/`);
    if (isOwnApi) return json({ error: 'お試しモードでは使えません' }, 503);
    // &search=fail: 本の検索（Google Books・openBD・NDL）がすべて失敗する（検索のエラー表示の確認用）。
    const isBookSearch = url.includes('googleapis.com/books') || url.includes('api.openbd.jp')
      || url.includes('ndlsearch.ndl.go.jp') || url.includes('iss.ndl.go.jp');
    if (isBookSearch && new URLSearchParams(window.location.search).get('search') === 'fail') {
      await new Promise((r) => setTimeout(r, 300));
      return json({ error: 'unavailable' }, 503);
    }
    if (url.includes('googleapis.com/books')) return googleBooks(url);
    if (url.includes('api.openbd.jp')) {
      const n = ((url.match(/isbn=([^&]*)/) || [])[1] || '').split(',').length;
      return json(Array(n).fill(null));
    }
    if (url.includes('ndlsearch.ndl.go.jp') || url.includes('iss.ndl.go.jp')) {
      return new Response(demoNdlXml(url), {
        status: 200, headers: { 'Content-Type': 'application/xml' },
      });
    }
    return realFetch(input, init);
  };
}
