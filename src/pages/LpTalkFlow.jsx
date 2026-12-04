// 💬 使い方＝実際の 1 つの相談を、チャットの形で（2026-11-11 オーナー「もっとわかりやすく。LINE のチャットみたいな感じで」）。
//   右＝自分の吹き出し（--accent-soft）、左＝本の丸いアイコン＋吹き出し（--surface）。上から順に 1 本の会話。
//   本の吹き出しの中に、根拠のメモ（小さく・左に栗色の線）。最後の「明日からできる一歩」も本からの吹き出し＋塗りの「行動に追加」の形。
//   文はオーナーの実際の相談そのまま（lpCopy.js の TALK）。色・余白・角丸はトークンだけ。
//   2026-11-22 オーナー「LP の UI が悪い・特にこのチャットの場面」: 本の吹き出しをアイコンの列から外して全幅に（狭くて語の途中で割れていた）、
//   アイコンと名前は吹き出しの上の 1 行に。「相談する本」は会話の上の 1 行へ。答え・根拠・問いを区切り、文は文節でだけ折り返す（Phrases＋.lp-wbr・数と単位も割らない＝語の途中で割れるのがオーナーの不満の本体だった）。
import { BookOpen, Target, Circle } from 'lucide-react';
import { TALK as T } from './lpCopy';
import Phrases from './LpPhrases';

export function Me({ children }) {
  return (
    <li className="lp-chat-row is-me">
      <div className="lp-chat-bubble">
        <p className="lp-chat-text lp-wbr"><Phrases phrase>{children}</Phrases></p>
      </div>
    </li>
  );
}

export function Book({ from, children }) {
  return (
    <li className="lp-chat-row is-book">
      {/* 同じ本の 2 回目からは名前の行を出さない（左寄せのカードで本だと分かる・読み上げには書名） */}
      {from ? (
        <p className="lp-chat-from">
          <span className="lp-chat-avatar" aria-hidden="true"><BookOpen size="1em" /></span>
          {from}
        </p>
      ) : <span className="lp-sr">稲盛和夫『考え方』</span>}
      <div className="lp-chat-bubble">{children}</div>
    </li>
  );
}

export default function LpTalkFlow() {
  const [ask, answer] = T.steps;
  // 2026-12-04 オーナー「文字が多すぎて敬遠されそう。どんな世界に連れていけるのかを伝えたい」:
  //   会話は 3 つだけ＝悩み → 答えの最初の 1 文と、もとになった自分のメモ → 明日の一歩（行動リストに入る）。
  //   聞き返し・返事・一歩の説明の段落はやめた（答えの文は実際の画面のまま・最初の 1 文だけ）
  const answerFirst = `${String(answer.answer).split('。')[0]}。`;
  return (
    <div className="lp-chat-wrap">
      <ol className="lp-chat" aria-label="相談の流れの見本">
        <Me>{ask.ask}</Me>
        <Book from={answer.from}>
          <div className="lp-chat-answer">
            <p className="lp-chat-text is-read lp-wbr"><Phrases phrase>{answerFirst}</Phrases></p>
            {answer.memo && (
              <figure className="lp-chat-memo">
                <blockquote className="lp-wbr"><Phrases phrase>{answer.memo}</Phrases></blockquote>
                <figcaption>{answer.memoMeta}</figcaption>
              </figure>
            )}
          </div>
        </Book>
        {/* 答え → 一歩 の間で「なぜ商談？」が飛ばないよう、返事の最初の 1 文だけ戻す（言い換えない・2026-12-04 ui-critic） */}
        <Me>{`${String(T.reply).split('。')[0]}。`}</Me>
        <li className="lp-chat-row is-result">
          <div className="lp-chat-result">
            <p className="lp-chat-result-lead"><Target size="1.1em" aria-hidden="true" /> 明日からできる一歩</p>
            <div className="lp-chat-todo" aria-label="行動リストに入った例">
              <Circle size="1.25em" strokeWidth={1.5} aria-hidden="true" />
              <div>
                <p className="lp-chat-todo-text lp-wbr">{T.todo.map((t) => <span key={t}><Phrases phrase>{t}</Phrases></span>)}</p>
                <p className="lp-chat-todo-meta">{T.todoMeta}</p>
              </div>
            </div>
          </div>
        </li>
      </ol>
    </div>
  );
}
