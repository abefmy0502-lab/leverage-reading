// 枚ごとの中身（2026-11-29・ui-critic の 1 回目の指摘で作り直し）。
// 画面は元の画面（ui-shots/appstore-raw/<shot>.png・1320 幅）の [x0, x1) × [from, to) を、きれいな線で切り取って角丸のカードにする
// （下へはみ出させない＝文や箱の途中で切らない）。カードの幅・左・上は枚ごとに変えて、同じ配置を並べない。
const FRAMES = {
  2: { h: '本棚を撮るだけで、<br>まとめて登録', s: '背表紙から読み取って、何冊も入れられます。', shot: 'shelf-scan', from: 406, to: 2140, w: 1096, left: 112, top: 1270 },
  3: { h: '話しながら、<br>明日の一歩を決める', s: '相談の答えが、明日の行動につながります。', shot: 'action', from: 392, to: 1905, w: 1192, left: 64, top: 1080 },
  4: { h: '答えのもとは、<br>あなたのメモ', s: '心に残った一文、これまでの相談、目標まで。<br>積み重ねるほど、あなただけの相談相手に。', shot: 'sources', from: 388, to: 1345, x0: 56, x1: 1266, w: 1192, left: 64, top: 1560 },
  5: { h: '次に読む 1 冊も、<br>AI と探す', s: 'あなたに合う本を、読む順番まで。<br>1 冊ごとの読書計画も作れます。', shot: 'advisor', from: 700, to: 2458, w: 1096, left: 112, top: 1300 },
  6: { h: '1 年後の目標から、<br>読む本を決める', s: '目標から、いまの課題と取り組むことを分けて、<br>読む本と順番を決めます。', shot: 'goal', from: 180, to: 2036, w: 1096, left: 112, top: 1230 },
  8: { h: '読書仲間の本棚を、<br>のぞいてみる', s: 'フォローした人の本棚とまとめから、<br>次に読む本のヒントを。', shot: 'follow', from: 406, to: 2280, w: 1096, left: 112, top: 1170 },
};
const n = document.documentElement.dataset.n;
const c = FRAMES[n];
document.querySelector('.h').innerHTML = c.h;
document.querySelector('.s').innerHTML = c.s;
const ph = new Image();
ph.onload = () => { document.querySelector('.photo').style.backgroundImage = `url(../photos/P${n}.webp)`; };
ph.src = `../photos/P${n}.webp`;
const x0 = c.x0 || 0, x1 = c.x1 || 1320;
const k = c.w / (x1 - x0);
const scr = document.querySelector('.scr');
Object.assign(scr.style, { left: `${c.left}px`, top: `${c.top}px`, width: `${c.w}px`, height: `${Math.round((c.to - c.from) * k)}px` });
const img = scr.querySelector('img');
img.src = `../../../ui-shots/appstore-raw/${c.shot}.png`;
Object.assign(img.style, { width: `${1320 * k}px`, maxWidth: 'none', marginLeft: `${-x0 * k}px`, marginTop: `${-c.from * k}px` });
