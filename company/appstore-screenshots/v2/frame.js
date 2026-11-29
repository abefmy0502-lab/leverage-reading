// 枚ごとの中身（見出し・下の 1 行・画面・切り取りの上端（元の画面の px）・左右）
const FRAMES = {
  2: { h: '本棚を撮るだけで、<br>何冊も', s: '背表紙から読み取って、まとめて入れます。', shot: 'shelf-scan', from: 405, side: 'r' },
  3: { h: '話しながら、<br>明日の一歩を決める', s: '相談の答えが、そのまま行動に。', shot: 'action', from: 370, side: 'r' },
  4: { h: '答えのもとは、<br>あなたのメモ', s: 'どの本の何ページかまで、見られます。', shot: 'sources', from: 360, side: 'l' },
  5: { h: '次に読む 1 冊も、<br>AI と探す', s: '悩みを話すと、実在する本から選びます。', shot: 'advisor', from: 620, side: 'r' },
  6: { h: '1 年後の目標から、<br>読む本を', s: '目標から、読む本と順番を決めます。', shot: 'goal', from: 120, side: 'l' },
  8: { h: '読書仲間の本棚を、<br>のぞいてみる', s: 'フォローした人の本棚と、まとめが見られます。', shot: 'follow', from: 400, side: 'r' },
};
const n = document.documentElement.dataset.n;
const c = FRAMES[n];
document.querySelector('.h').innerHTML = c.h;
document.querySelector('.s').textContent = c.s;
const ph = new Image();
ph.onload = () => { document.querySelector('.photo').style.backgroundImage = `url(../photos/P${n}.webp)`; };
ph.src = `../photos/P${n}.webp`;
const scr = document.querySelector('.scr');
scr.classList.add(c.side);
const img = scr.querySelector('img');
img.src = `../../../ui-shots/appstore-raw/${c.shot}.png`;
img.style.marginTop = `${-c.from * (1192 / 1320)}px`;
