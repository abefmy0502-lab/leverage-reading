import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { RELEASES } from './src/lib/releaseNotes.js';
import { cspForMeta } from './scripts/cspMeta.mjs';
import { buildLlmsTxt, readNoteLinks } from './scripts/llmsTxt.mjs';

// 本番の sourcemap は出さない（build.sourcemap のコメント・2026-10-11）。

// 🏷️ ビルドした版を後から確実に特定するためのスタンプ。
// Vercel は VERCEL_GIT_COMMIT_SHA を自動で渡すのでそれを最優先し、
// ローカル等では git から取得、どちらも取れなければ 'dev' にフォールバック。
// これにより「配信されているのが新版か旧版か」を画面上で一目で判別できる
// （= デプロイ事故の早期発見）。失敗してもビルドは止めない（fail-open）。
function resolveBuildCommit() {
  const fromCI = process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA;
  if (fromCI) return fromCI.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
  } catch {
    return 'dev';
  }
}

const BUILD_COMMIT = resolveBuildCommit();
// 日付のみ（時刻まで出すとノイズなので YYYY-MM-DD に丸める）。
const BUILD_DATE = new Date().toISOString().slice(0, 10);

// 🔄 毎デプロイで dist/sw.js の SW_VERSION にビルド commit を焼き込むプラグイン。
// public/sw.js は静的コピーで define を通らないため、ビルド後に書き換える。
// これで「コード変更のみ（sw.js を手で bump しない）デプロイ」でも sw.js の
// バイト列が必ず変わり、ブラウザが新 SW を検出 → swUpdate.js の自動更新が走る。
function stampServiceWorkerVersion() {
  return {
    name: 'stamp-sw-version',
    apply: 'build',
    closeBundle() {
      try {
        const swPath = path.resolve('dist/sw.js');
        if (!fs.existsSync(swPath)) return;
        const src = fs.readFileSync(swPath, 'utf8');
        const stamped = src.replace(
          /const SW_VERSION = '([^']*)';/,
          (_m, base) => `const SW_VERSION = '${base}-${BUILD_COMMIT}';`,
        );
        if (stamped !== src) fs.writeFileSync(swPath, stamped);
      } catch {
        /* fail-open: スタンプ失敗でビルドは止めない */
      }
    },
  };
}

// 🌐 index.html の共有用 URL（og:url / og:image）を本番のドメインに差し替える。
// 既定は https://orime.vercel.app。VITE_SITE_URL（例 https://orime.jp）を設定すると、それに差し替わる。
function siteUrlInHtml() {
  const site = (process.env.VITE_SITE_URL || '').replace(/\/+$/, '');
  return {
    name: 'site-url-in-html',
    transformIndexHtml(html) {
      return site ? html.replaceAll('https://orime.vercel.app', site) : html;
    },
  };
}

// 📱 iPhone の Safari で LP を開いた人に、画面上部の「App Store で入手」バナー（Smart App Banner）を出す。
// VITE_APP_STORE_URL（…/id1234567890）が入っているときだけ、その ID で <meta name="apple-itunes-app"> を足す。
//   値は Vercel の環境変数か .env.production（Vite が読む config.env）のどちらでも効く（2026-11-24 公開）。
function smartAppBanner() {
  let appId = null;
  return {
    name: 'smart-app-banner',
    configResolved(config) {
      const m = /id(\d{6,})/.exec(process.env.VITE_APP_STORE_URL || config.env?.VITE_APP_STORE_URL || '');
      appId = m ? m[1] : null;
    },
    transformIndexHtml(html) {
      if (!appId) return html;
      return html.replace('</head>', `  <meta name="apple-itunes-app" content="app-id=${appId}" />\n</head>`);
    },
  };
}

// 🛡 iOS アプリ用の CSP（2026-10-11 リリース前点検 低10）。Web は vercel.json のヘッダーで守っているが、
// iOS アプリは capacitor://localhost から端末の中のファイルを開くのでヘッダーが付かない。ビルドのときだけ、
// vercel.json と同じ許可の範囲を <meta http-equiv="Content-Security-Policy"> で index.html に入れる。
//   - iOS の 'self' は capacitor://localhost なので、自前の API（/api/*）と表紙の中継の絶対 URL
//     （VITE_SITE_URL・既定 https://orime.vercel.app＝lib/apiUrl.js）を connect-src と img-src に足す
//   - meta では効かない frame-ancestors は外す（Web はヘッダーで効く）
//   - 開発中（npm run dev / npm run demo）は入れない（Vite の HMR とインラインのスクリプトが要るため）
function cspMeta() {
  return {
    name: 'csp-meta',
    apply: 'build',
    transformIndexHtml(html) {
      try {
        const vercel = JSON.parse(fs.readFileSync(path.resolve('vercel.json'), 'utf8'));
        const header = (vercel.headers || []).flatMap((h) => h.headers || []).find((h) => h.key === 'Content-Security-Policy');
        if (!header) return html;
        const site = (process.env.VITE_SITE_URL || 'https://orime.vercel.app').replace(/\/+$/, '');
        const content = cspForMeta(header.value, site).replace(/"/g, '&quot;');
        return html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n  <meta http-equiv="Content-Security-Policy" content="${content}" />`);
      } catch {
        return html; // 読めなければ入れない（ビルドは止めない・Web はヘッダーで守られている）
      }
    },
  };
}

// ⚡ アプリ（mainApp）と LP・規約（mainStatic）の両方が起動に使う部品（React など）を、index.html で先に読ませる
// （2026-11-29・読み込み時間を短くする）。入口の main.jsx は道を決めてから動的に import するので、ふだんは
// 「HTML → 入口の JS → その中身を見てやっと React を読みに行く」と 1 往復ぶん待っていた。どちらの道でも使う部品だけを
// 入れる（アプリだけ・LP だけの部品は入れない＝LP の訪問者にアプリ本体を読ませない）。
export function sharedStartChunks(bundle) {
  const chunks = Object.values(bundle || {}).filter((c) => c && c.type === 'chunk');
  const byFile = new Map(chunks.map((c) => [c.fileName, c]));
  // mainApp は Rollup がほかの部品とまとめると facadeModuleId が空になるので、中のモジュールで探す。
  const norm = (id) => String(id || '').replace(/\\/g, '/');
  const entryOf = (suffix) => chunks.find((c) => norm(c.facadeModuleId).endsWith(suffix))
    || chunks.find((c) => c.isDynamicEntry && Object.keys(c.modules || {}).some((id) => norm(id).endsWith(suffix)));
  const closure = (chunk) => {
    const seen = new Set();
    const stack = [...(chunk?.imports || [])];
    while (stack.length) {
      const f = stack.pop();
      if (seen.has(f)) continue;
      seen.add(f);
      stack.push(...(byFile.get(f)?.imports || []));
    }
    return seen;
  };
  const app = entryOf('src/mainApp.jsx');
  const lp = entryOf('src/mainStatic.jsx');
  if (!app || !lp) return [];
  const html = chunks.find((c) => c.isEntry);
  const already = html ? closure(html) : new Set(); // 入口がもう静的に読むもの（Vite が入れる）は重ねない
  if (html) already.add(html.fileName);
  const inLp = closure(lp);
  return [...closure(app)].filter((f) => inLp.has(f) && !already.has(f)).sort();
}
function preloadSharedStart() {
  let base = '/';
  return {
    name: 'preload-shared-start',
    apply: 'build',
    configResolved(config) { base = config.base || '/'; },
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        try {
          const files = sharedStartChunks(ctx.bundle);
          if (!files.length) return html;
          const links = files.map((f) => `<link rel="modulepreload" crossorigin href="${base}${f}">`).join('\n    ');
          return html.replace('</head>', `    ${links}\n  </head>`);
        } catch {
          return html; // 分からなければ入れない（ビルドは止めない・入れなくても動く）
        }
      },
    },
  };
}

// ⚡ LP（/lp）を、ビルドのときに HTML に書き出す（2026-11-29・読み込み時間を短くする）。
// LP は React で描くので、前は「HTML（中は空）→ 入口の JS → React → LP の JS」を待ってから、やっと最初の文字が
// 出ていた。dist/lp.html に LP の中身を入れておき（vercel.json で /lp をここへ）、CSS と JS は head で先に読ませる。
// JS が届いたら、同じ LP を描き直して動くようにする（mainStatic.jsx の mount・data-prerendered）。
// アプリの index.html（iPhone のアプリも使う）は変えない。書き出せなければ何もしない（/lp は今までどおり動く）。
export function lpAssetsFromBundle(bundle) {
  const chunks = Object.values(bundle || {}).filter((c) => c && c.type === 'chunk');
  const norm = (id) => String(id || '').replace(/\\/g, '/');
  const find = (suffix) => chunks.find((c) => norm(c.facadeModuleId).endsWith(suffix))
    || chunks.find((c) => Object.keys(c.modules || {}).some((id) => norm(id).endsWith(suffix)));
  const landing = find('src/pages/Landing.jsx');
  const entry = find('src/mainStatic.jsx');
  if (!landing || !entry) return null;
  const byFile = new Map(chunks.map((c) => [c.fileName, c]));
  const js = new Set();
  const css = new Set();
  const walk = (c) => {
    if (!c || js.has(c.fileName)) return;
    js.add(c.fileName);
    for (const f of c.viteMetadata?.importedCss || []) css.add(f);
    for (const f of c.imports || []) walk(byFile.get(f));
  };
  walk(entry);
  walk(landing);
  return { js: [...js].sort(), css: [...css].sort() };
}
export function lpHtml(indexHtml, appHtml, assets, base = '/') {
  if (!indexHtml.includes('<div id="root"></div>')) return null;
  const fresh = (f) => !indexHtml.includes(`"${base}${f}"`); // index.html がもう読むものは重ねない
  const head = [
    ...assets.css.filter(fresh).map((f) => `<link rel="stylesheet" crossorigin href="${base}${f}">`),
    ...assets.js.filter(fresh).map((f) => `<link rel="modulepreload" crossorigin href="${base}${f}">`),
  ].join('\n    ');
  // LP の画面は、アプリの外枠（高さを画面に固定してスクロールさせない）をやめてふつうのページにする。Landing.jsx が
  //   JS で付けるのと同じ印と形を、はじめから付けておく（無いと JS が届くまでスクロールできなかった）。
  const page = 'class="lp-active" style="overflow:auto;height:auto"';
  return indexHtml
    .replace(/<html(\s)/, `<html ${page}$1`)
    .replace(/<body>/, `<body ${page}>`)
    .replace('</head>', `    ${head}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root" data-prerendered="lp" class="lp-active" style="overflow:visible;height:auto;display:block">${appHtml}</div>`);
}
function prerenderLp() {
  let config = null;
  let assets = null;
  return {
    name: 'prerender-lp',
    apply: 'build',
    configResolved(c) { config = c; },
    generateBundle(_, bundle) { assets = lpAssetsFromBundle(bundle); },
    async closeBundle() {
      if (!assets || config.build.ssr || process.env.ORIME_PRERENDER === 'off') return;
      const outDir = path.resolve(config.root, config.build.outDir);
      let server = null;
      try {
        const indexHtml = fs.readFileSync(path.join(outDir, 'index.html'), 'utf8');
        const { createServer } = await import('vite');
        const { createRequire } = await import('node:module');
        const req = createRequire(path.join(config.root, 'package.json'));
        const React = req('react');
        const { renderToString } = req('react-dom/server');
        server = await createServer({
          root: config.root, mode: config.mode, configFile: false, logLevel: 'error',
          define: config.define, envDir: config.envDir, envPrefix: config.envPrefix,
          esbuild: { jsx: 'automatic' },
          server: { middlewareMode: true, hmr: false }, appType: 'custom',
        });
        const { default: Landing } = await server.ssrLoadModule('/src/pages/Landing.jsx');
        const appHtml = renderToString(React.createElement(Landing));
        // Vite は CSS だけの部品の JS をあとで消すので、実際に書き出されたファイルだけを先に読ませる。
        const exists = (f) => fs.existsSync(path.join(outDir, f));
        const real = { js: assets.js.filter(exists), css: assets.css.filter(exists) };
        const html = lpHtml(indexHtml, appHtml, real, config.base || '/');
        if (html && appHtml.includes('lp-root')) fs.writeFileSync(path.join(outDir, 'lp.html'), html);
      } catch (e) {
        console.warn('[prerender-lp] skipped:', e?.message || e);
      } finally {
        await server?.close();
      }
    },
  };
}

// 🆕 「新しくなったこと」（src/lib/releaseNotes.js）を /release-notes.json として書き出す（2026-10-05）。
// Web の「アプリの新しい版があります」は古いコードのまま動いているので、新しい版の中身はこの JSON を
// network-first で読んで見せる（lib/whatsNew.js の fetchUpcomingReleases）。開発中は同じ URL で今のファイルを返す。
function releaseNotesJson() {
  const payload = (releases) => JSON.stringify({ version: 1, releases });
  return {
    name: 'release-notes-json',
    configureServer(server) {
      server.middlewares.use('/release-notes.json', async (_req, res) => {
        try {
          const mod = await server.ssrLoadModule('/src/lib/releaseNotes.js');
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(payload(mod.RELEASES));
        } catch {
          res.statusCode = 500;
          res.end('{}');
        }
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'release-notes.json', source: payload(RELEASES) });
    },
  };
}

// 📘 note の説明書（public/note-links.json）を読む（無い・壊れていれば空）。
function noteLinksFile() {
  try { return JSON.parse(fs.readFileSync(path.resolve('public/note-links.json'), 'utf8')); } catch { return null; }
}

function guideIndexFile() {
  try { return JSON.parse(fs.readFileSync(path.resolve('public/guide/guide.json'), 'utf8')); } catch { return []; }
}

// 🤖 /llms.txt（AI の検索・回答エンジン向けの orime の説明・2026-11-25）。note の記事があれば出典として並べる。サイトの説明書（/guide/・2026-11-29）も並べる。
function llmsTxt() {
  let site = (process.env.VITE_SITE_URL || 'https://orime.vercel.app').replace(/\/+$/, '');
  return {
    name: 'llms-txt',
    // .env.production に書いた VITE_SITE_URL も使う（smartAppBanner と同じ・2026-11-26 点検）。
    configResolved(config) {
      const v = config.env?.VITE_SITE_URL;
      if (v) site = String(v).replace(/\/+$/, '');
    },
    configureServer(server) {
      server.middlewares.use('/llms.txt', (_req, res) => {
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end(buildLlmsTxt({ site, note: noteLinksFile(), guide: guideIndexFile() }));
      });
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'llms.txt', source: buildLlmsTxt({ site, note: noteLinksFile(), guide: guideIndexFile() }) });
    },
  };
}

// 🖼 LP のイラスト（public/lp/<名前>-<light|dark>-<390|780|1560>.webp）のうち、3 つの幅がそろっているものの一覧を
// ビルドのときに焼き込む（2026-10-11・開いた画面で画像を探しに行かない＝無い絵の 404 を出さない）。
// 値は '<名前>-<light|dark>' の配列（例 'hero-illust-light'）。絵を置いたら公開し直せば替わる（src/pages/LpArt.jsx）。
function lpArtList() {
  const dir = path.resolve('public/lp');
  if (!fs.existsSync(dir)) return [];
  const keys = new Set();
  for (const f of fs.readdirSync(dir)) {
    const m = f.match(/^(.+-(?:light|dark))-780\.webp$/);
    if (m && [390, 1560].every((w) => fs.existsSync(path.join(dir, `${m[1]}-${w}.webp`)))) keys.add(m[1]);
  }
  return [...keys].sort();
}

export default defineConfig({
  plugins: [react(), stampServiceWorkerVersion(), siteUrlInHtml(), smartAppBanner(), releaseNotesJson(), llmsTxt(), cspMeta(), preloadSharedStart(), prerenderLp()],
  resolve: {
    alias: [
      // ⚡ Realtime は使っていないので、supabase-js が起動時に作る RealtimeClient を空の部品に替える
      // （realtime-js + phoenix ≈ 14KB gzip を全員の起動時から外す）。Realtime を使い始めるときはこの行を消す。
      { find: /^@supabase\/realtime-js$/, replacement: path.resolve('src/lib/realtimeStub.js') },
    ],
  },
  define: {
    __BUILD_COMMIT__: JSON.stringify(BUILD_COMMIT),
    __BUILD_DATE__: JSON.stringify(BUILD_DATE),
    // 🆕 いまの版の id だけを焼き込む（新しくなったことの本体＝releaseNotes.js は必要なときに読む・2026-10-11）。
    __CURRENT_RELEASE_ID__: JSON.stringify(RELEASES[0]?.id || ''),
    __LP_ART__: JSON.stringify(lpArtList()),
    // 📘 LP のフッターと JSON-LD（sameAs）に出す note の説明書（クローラーが JS なしでも読めるよう焼き込む）。
    __NOTE_LINKS__: JSON.stringify(readNoteLinks(noteLinksFile())),
  },
  build: {
    // 本番は .map を作らない（2026-10-11 リリース前点検 中2）。dist は Vercel の公開と iOS（cap sync）の
    // 両方にそのまま入るので、作ると元のソースが誰でも読める。Sentry 等へ上げる仕組みはまだ無いので
    // 'hidden' ではなく false。上げる仕組みを足すときは 'hidden' にして、上げたあと dist から消す。
    sourcemap: false,
    // 800KB 超の単一バンドルを「滅多に変わらない vendor」と「アプリ本体」に分割。
    // vendor はデプロイ間でハッシュが変わらず長期キャッシュが効くので、更新時の
    // 再ダウンロード量が激減し、初回も並列ロードで体感が速くなる。
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          // ZXing(バーコード)・Sentry・RevenueCat(IAP・native ガード内の遅延 import
          // のみ)・browser-image-compression(写真アップロード時のみ) は vendor に
          // 巻き込むと全員が初回に DL してしまうので、専用の動的チャンクに残す
          // （undefined を返す＝ Rollup の動的 import 境界どおりに分割させる）。
          if (id.includes('@zxing')) return undefined;
          if (id.includes('@sentry')) return undefined;
          if (id.includes('@revenuecat')) return undefined;
          if (id.includes('iceberg-js')) return undefined;
          if (id.includes('ts-custom-error')) return undefined;
          if (id.includes('browser-image-compression')) return undefined;
          // three.js は LP ヒーローの 3D（Hero3D.jsx）専用。アプリ利用者に読ませない。
          if (/[\\/]three[\\/]/.test(id)) return undefined;
          if (/[\\/]react(-dom)?[\\/]|[\\/]scheduler[\\/]/.test(id)) return 'vendor-react';
          if (id.includes('@supabase')) return 'vendor-supabase';
          // Capacitor の土台（LP とアプリの両方が使う小さな共通部分）だけを vendor にまとめる。
          if (/[\\/]@capacitor[\\/](core|synapse)[\\/]/.test(id)) return 'vendor';
          // それ以外（lucide のアイコン・QR コード＝LP 専用・budoux＝アプリ専用・Capacitor の
          // 各プラグイン＝使うときに動的 import・@vercel/analytics＝LP 専用など）は、以前は
          // vendor / vendor-icons にまとめていたため、あとから読む画面の分まで LP でもアプリでも
          // 起動時に全部読まれていた（2026-09-29）。Rollup の import 境界どおりに、使う側の
          // チャンクへ置かせる（アイコンは 1 つずつ別モジュールなので、使う画面と一緒に届く）。
          return undefined;
        },
      },
    },
    chunkSizeWarningLimit: 700,
  },
});
