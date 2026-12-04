// 📸 LP の「すすめたい本は、リンク 1 つで。」の節の画面写真（2026-11-23 オーナー「本棚をシェアやフォローなどの機能は
//   LP に必ず入れてほしい・優秀な社会人は自分のおすすめな本を教えたりする」）。
//   公開のページ（api/_profilePage.js）を本物の描き方（renderBook / renderProfile）で、見本の人の本で描いて撮る。
//   表紙は外の画像を読まずに、公開のページと同じ書名の板（coverPlaceholder）で出す。
//
//   node scripts/lp-social-shots.mjs  → public/lp/social-book-<light|dark>-<390|780>.webp・social-shelf-…
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { renderBook, renderProfile, buildShelf } from '../api/_profilePage.js';

// 2026-11-29: 2 枚を同じ高さにしたとき、1 冊のページの下が空かないよう、まとめを実際の長さに近く（3 文）
const SUMMARY = '能力より先に、考え方の向きを整える。朝会では、「どうすればできるか」から話す。できない理由より先に、できる方法を探す。迷ったときは、まず考え方を確かめる。後輩には、最初にこの本を渡している。';
// 2026-11-29 オーナー「プレビューの世界線に」: 表紙を本物に（company/appstore-screenshots/covers・App Store のプレビューと同じ）。
//   公開のページが通す表紙の置き場（楽天の画像）の URL にして、撮るときだけ手元のファイルを返す。
const COVER_HOST = 'https://thumbnail.image.rakuten.co.jp/orime-demo-covers/';
const COVER_DIR = path.resolve('company/appstore-screenshots/covers');
const cv = (file) => COVER_HOST + encodeURIComponent(file);
const BOOKS = [
  { id: '11111111-1111-4111-8111-111111111111', title: '考え方', author: '稲盛和夫', status: 'done', rating: 5, leverage_memo: SUMMARY, cover: cv('考え方.jpg') },
  { id: '22222222-2222-4222-8222-222222222222', title: 'イシューからはじめよ', author: '安宅和人', status: 'done', rating: 5, leverage_memo: '解く前に、解くべき問いを選ぶ。', cover: cv('イシューからはじめよ.jpg') },
  { id: '33333333-3333-4333-8333-333333333333', title: '7つの習慣', author: 'スティーブン・R・コヴィー', status: 'done', rating: 4, leverage_memo: '重要だが緊急でないことに、先に時間を取る。', cover: cv('7つの習慣.jpg') },
  { id: '44444444-4444-4444-8444-444444444444', title: '1兆ドルコーチ', author: 'エリック・シュミット', status: 'done', rating: 4, cover: cv('1兆ドルコーチ.jpg') },
  { id: '55555555-5555-4555-8555-555555555555', title: '嫌われる勇気', author: '岸見一郎', status: 'reading', cover: cv('嫌われる勇気.jpg') },
  { id: '66666666-6666-4666-8666-666666666666', title: 'HIGH OUTPUT MANAGEMENT', author: 'アンドリュー・S・グローブ', status: 'reading', cover: cv('HIGH OUTPUT MANAGEMENT.jpg') },
  { id: '77777777-7777-4777-8777-777777777777', title: '伝え方が9割', author: '佐々木圭一', status: 'before', cover: cv('伝え方が9割.jpg') },
  { id: '88888888-8888-4888-8888-888888888888', title: '数値化の鬼', author: '安藤広大', status: 'want', cover: cv('数値化の鬼.jpg') },
];
const PROFILE = {
  nickname: 'みさき',
  bio: '営業 10 年目。後輩に、効いた本をすすめています。',
  // 好きな本・好きな言葉は入れない（名前・フォロー・本棚が 1 枚に入るように）
  avatar: '',
};
const PUBLIC_ID = 'sample0001';

const book = { ...BOOKS[0], summary: SUMMARY };
const pages = {
  book: renderBook(PROFILE, book, { publicId: PUBLIC_ID, showSummary: true, linkShelf: false }).html,
  shelf: renderProfile(PROFILE, { publicId: PUBLIC_ID, shelf: buildShelf(BOOKS, [], { summaries: true }), social: true }).html,
};

const OUT = path.resolve('public/lp');
// スマホでも中の文字がほぼ実寸で読めるよう、狭い幅で上の大事な所だけ（2026-11-23 ui-critic round 7）
const W = 320;
const H0 = 660;
// 2 枚の高さ（どちらも区切りの良い所＝1 冊はまとめの下・本棚は読書中の段の下で切ると 475〜493。高いほうにそろえる・押せる形＝戻るのリンク・状態のチップ・ボタンは写さない）
const SAME_H = 493;
// ブラウザの住所の行（リンクで開く Web のページだと分かるように・LP の部品に見せない）
const tmp = mkdtempSync(path.join(tmpdir(), 'lp-social-'));
const browser = await chromium.launch();
try {
  for (const scheme of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: W, height: H0 }, deviceScaleFactor: 3, colorScheme: scheme });
    const p = await ctx.newPage();
    await p.route(`${COVER_HOST}**`, (route) => {
      const file = decodeURIComponent(route.request().url().slice(COVER_HOST.length));
      route.fulfill({ status: 200, contentType: /\.png$/i.test(file) ? 'image/png' : 'image/jpeg', body: readFileSync(path.join(COVER_DIR, file)) });
    });
    for (const [name, html] of Object.entries(pages)) {
      await p.setContent(html, { waitUntil: 'load' });
      await p.evaluate(() => Promise.all([...document.images].map((im) => { im.loading = 'eager'; return im.complete ? 0 : new Promise((r) => { im.onload = im.onerror = r; }); })));
      // 2026-11-29 オーナー「謎の URL みたいのは不要」: 住所の行はやめた（上の余白だけ）
      // 札の下に出る通報と注記は、見本の画面には要らない（2026-11-29 オーナー「もっと細かいところを」）
      await p.evaluate(() => {
        document.querySelector('main').style.paddingTop = '16px';
        document.querySelectorAll('details, .foot, .tl, .cta, .cta + .note, nav.filters').forEach((el) => { el.style.display = 'none'; }); // 押せないリンク（Amazon・楽天）と塗りのボタン（読みたいに追加・フォロー）も見本には写さない＝押せない絵が画面でいちばん強く見えていた（ui-critic）
        // 状態のチップは右の端で切れて見えるので、収まる 3 つまで
        document.querySelectorAll('.chip:nth-of-type(n+4)').forEach((el) => { el.style.display = 'none'; });
      });
      await p.waitForTimeout(200);
      // 区切りの良い所で切る（下をふわっと消さない・札の 4 辺を閉じる・2026-11-23 ui-critic round 8）:
      //   1 冊のページは Amazon／楽天ブックスの行の下 16、本棚のページは最初の段（読書中）の本の行の下 16
      const clipY = 0;
      const cutH = await p.evaluate((n) => {
        const el = n === 'book' ? document.querySelector('.sum') : document.querySelector('.shelfgrp');
        return el ? Math.ceil(el.getBoundingClientRect().bottom + window.scrollY + 16) : 0;
      }, name);
      // 2026-11-29 オーナー「縦の長さが違う」: 2 枚を同じ高さに（高いほうに合わせ、短いページは下の地をそのまま）
      const H = Math.max(cutH || H0, SAME_H);
      console.log(name, scheme, 'height', H);
      const png = path.join(tmp, `${name}-${scheme}.png`);
      await p.screenshot({ path: png, clip: { x: 0, y: clipY, width: W, height: H }, fullPage: true });
      // 2026-12-04 ui-critic「文字がにじみ、表紙の輪郭がぼやける」: 3 倍で撮り、1170（960 幅＝3 倍の画面）も書き出す・文字が多いので質は 90
      for (const [w, src] of [[390, 320], [780, 640], [1170, 960]]) {
        execFileSync('convert', [png, '-resize', `${src}x`, '-quality', '90', '-define', 'webp:method=6', path.join(OUT, `social-${name}-${scheme}-${w}.webp`)]);
      }
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
console.log('done');
