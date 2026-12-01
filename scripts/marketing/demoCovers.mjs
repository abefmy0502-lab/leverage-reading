// 📚 SNS の動画を撮るときも、お試しモードの本に本物の表紙を付ける（2026-12-01 オーナー「Claude が作った画面の本は実際の画像が入っていないので、微妙な動画になる」）。
//   表紙は App Store のプレビューと同じ company/appstore-screenshots/covers/<書名>.jpg（オーナーが用意した画像・2026-11-29）。
//   お試しモードは window.__ORIME_DEMO_COVERS（src/demo/seed.js の realDemoCover）に書名 → URL があれば、描いた表紙の代わりにそれを使う。
//   アプリは表紙を https の URL のときだけ使うので、決まった https の URL を渡し、撮るブラウザが手元のファイルで答える（外には取りに行かない）。
//   無い書名は今までどおり描いた表紙。足すときは covers/ に「書名.jpg」を置くだけ（書名はお試しモードの書名と同じ字で）。
import { existsSync, readdirSync, readFileSync } from 'node:fs';

export const COVERS_DIR = 'company/appstore-screenshots/covers';
const COVER_HOST = 'https://thumbnail.image.rakuten.co.jp/orime-demo-covers/'; // 配信元の許可リストにある所。実際には取りに行かない

export const coverFiles = () => (existsSync(COVERS_DIR) ? readdirSync(COVERS_DIR).filter((f) => /\.(jpe?g|png|webp)$/i.test(f)) : []);
export const coverTitles = () => coverFiles().map((f) => f.replace(/\.[^.]+$/, ''));

/** 撮るブラウザの箱（context）に表紙を渡す。iframe の中のお試しモードにも効く。返すのは表紙のある書名の数。 */
export async function useRealCovers(ctx) {
  if (process.env.MKT_DRAWN_COVERS === '1') return 0; // 描いた表紙で撮りたいとき
  const files = coverFiles();
  if (!files.length) return 0;
  const map = Object.fromEntries(files.map((f) => [f.replace(/\.[^.]+$/, ''), `${COVER_HOST}${encodeURIComponent(f)}`]));
  await ctx.addInitScript((m) => { window.__ORIME_DEMO_COVERS = m; }, map);
  await ctx.route(`${COVER_HOST}**`, (r) => {
    const f = decodeURIComponent(r.request().url().slice(COVER_HOST.length).split('?')[0]);
    const type = /png$/i.test(f) ? 'image/png' : /webp$/i.test(f) ? 'image/webp' : 'image/jpeg';
    return files.includes(f) ? r.fulfill({ contentType: type, body: readFileSync(`${COVERS_DIR}/${f}`) }) : r.fulfill({ status: 404, body: '' });
  });
  return files.length;
}
