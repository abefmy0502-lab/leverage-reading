#!/usr/bin/env node
// 📚 SNS の伸ばし方を、取り先のアカウント全部から自動で集めて学ぶ（Mac・2026-12-03）。
//   オーナー「時間をかけてもいいので、全てのアカウントからノウハウを取りに行きたい。自動的に情報を取りに行く仕組みを作って」。
//
//   流れ: company/research/sns-learning-sources.json の取り先ごとに、新しい投稿を集める
//     → Mac の Claude（claude -p・いつもの契約の中で動く＝別の料金なし）が、自分の言葉でノウハウにまとめる
//     → company/research/sns-knowhow/<取り先>.md と README.md を書き直して main に push
//     → クラウドの /mkt-week が 🆕 を読んで、SNS の進め方と週の投稿に反映する。
//   集めた投稿そのものは Mac の中だけ（marketing-out/reference/learn/・リポジトリに入れない）。
//
//   使い方（Mac）:
//     brew install gallery-dl yt-dlp       （はじめの 1 回・Instagram・X・TikTok を取る道具）
//     npm run mkt:learn-all -- --first     （はじめの 1 回・各取り先 80 本まで・ゆっくり＝1〜2 時間かかってよい）
//     npm run mkt:learn-all -- --install   （毎週 金曜 夜 9 時に自動で動かす。眠っていたら起きたときに 1 回）
//     npm run mkt:learn-all                （手で動かす・各取り先の新しい 25 本まで）
//     --only instagram（場か取り先の名前で絞る）・--no-push・--no-summary（集めるだけ）・--uninstall
//   Instagram・X は Chrome でログインしている状態を使う（ログインの情報は Mac の外に出ない）。
//   取りすぎるとアカウントが一時的に制限されることがあるので、1 本ごとに数秒あける。
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, appendFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  KNOWHOW_DIR, readSources, itemsFromGalleryDl, itemsFromYtDlp, itemsFromNoteList, htmlToText,
  matchesKeywords, newItems, buildSummaryPrompt, knowhowIndex, freshCount, launchdPlist, scrubKnowhow, syncMain, pushMain, notifyOwner,
} from './learnCore.js';

const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const opt = (f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : null; };
const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const LEARN = join('marketing-out', 'reference', 'learn');
const STATE = join(LEARN, 'state.json');
const PLIST = join(homedir(), 'Library', 'LaunchAgents', 'com.orime.learn-all.plist');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tool = (cmd) => spawnSync(cmd, ['--version'], { encoding: 'utf8' }).status === 0;
const log = (...a) => console.log(`[${new Date().toLocaleString('ja-JP')}]`, ...a);

// ── 自動で動かす設定 ───────────────────────────
if (has('--install') || has('--uninstall')) {
  if (process.platform !== 'darwin') { console.error('自動で動かす設定は Mac だけです。'); process.exit(1); }
  spawnSync('launchctl', ['unload', PLIST], { stdio: 'ignore' });
  if (has('--uninstall')) { rmSync(PLIST, { force: true }); console.log('✓ 毎週の自動の取りに行く設定を外しました。'); process.exit(0); }
  mkdirSync(join(homedir(), 'Library', 'LaunchAgents'), { recursive: true });
  writeFileSync(PLIST, launchdPlist({ repo: resolve('.') }));
  const r = spawnSync('launchctl', ['load', PLIST], { encoding: 'utf8' });
  if (r.status !== 0) { console.error(`launchctl が失敗しました: ${r.stderr}`); process.exit(1); }
  console.log(`✓ 毎週 金曜 夜 9 時 7 分に自動で動きます（${PLIST}）。記録は ${LEARN}/log.txt。外すときは npm run mkt:learn-all -- --uninstall`);
  process.exit(0);
}

// ── 準備 ───────────────────────────
mkdirSync(join(LEARN, 'raw'), { recursive: true });
mkdirSync(KNOWHOW_DIR, { recursive: true });
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : { seen: {} };
const { sources, skipped } = readSources(JSON.parse(readFileSync('company/research/sns-learning-sources.json', 'utf8')));
skipped.forEach((s) => log(`⚠ 取り先を飛ばしました: ${s}`));
const only = opt('--only');
const targets = only ? sources.filter((s) => s.platform === only || s.key === only || s.handle === only) : sources;
const limit = Number(opt('--count')) || (has('--first') ? 80 : 25);
const canSummary = !has('--no-summary') && tool('claude');
if (!has('--no-summary') && !canSummary) log('⚠ claude（Claude Code）が見つからないので、集めるだけにします。まとめは次に動いたときに作ります。');

// ── 取り方（場ごと） ───────────────────────────
function galleryDl(url, extra = []) {
  if (!tool('gallery-dl')) throw new Error('gallery-dl が要ります（brew install gallery-dl）');
  const r = spawnSync('gallery-dl', ['-j', '--cookies-from-browser', 'chrome', '--range', `1-${limit}`, '--sleep-request', '3-6', ...extra, url], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 60 * 60 * 1000 });
  try { return JSON.parse(r.stdout || '[]'); } catch { throw new Error(`gallery-dl の答えを読めませんでした（${(r.stderr || '').split('\n').filter(Boolean).slice(-1)[0] || r.status}）`); }
}

async function fetchThreads(handle) {
  const { chromium } = await import('playwright-core');
  const exe = process.env.PW_EXE || (existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : null);
  const browser = await chromium.launch(exe ? { executablePath: exe } : { channel: 'chrome' });
  try {
    const page = await browser.newPage({ locale: 'ja-JP', viewport: { width: 900, height: 1400 } });
    await page.goto(`https://www.threads.com/@${handle}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(4000);
    const found = new Map();
    for (let i = 0; i < Math.ceil(limit / 4) && found.size < limit; i += 1) {
      const rows = await page.evaluate((h) => {
        const out = [];
        for (const a of document.querySelectorAll(`a[href*="/@${h}/post/"]`)) {
          const id = (a.getAttribute('href').match(/\/post\/([^/?#]+)/) || [])[1];
          if (!id) continue;
          let box = a; for (let k = 0; k < 8 && box.parentElement; k += 1) { box = box.parentElement; if (box.matches?.('[data-pressable-container]')) break; }
          const time = box.querySelector('time')?.getAttribute('datetime') || '';
          out.push({ id, time, text: (box.innerText || '').trim() });
        }
        return out;
      }, handle);
      for (const r of rows) if (!found.has(r.id) || r.text.length > found.get(r.id).text.length) found.set(r.id, r);
      await page.mouse.wheel(0, 2400);
      await page.waitForTimeout(2500 + Math.random() * 1500);
    }
    return [...found.values()].slice(0, limit).map((r) => ({ id: r.id, url: `https://www.threads.com/@${handle}/post/${r.id}`, date: r.time.slice(0, 10), text: r.text, kind: '投稿' }));
  } finally { await browser.close(); }
}

async function fetchNote(src) {
  const items = [];
  for (let page = 1; items.length < limit && page <= 20; page += 1) {
    const res = await fetch(`https://note.com/api/v2/creators/${src.handle}/contents?kind=note&page=${page}`);
    if (!res.ok) throw new Error(`note の一覧が読めませんでした（${res.status}）`);
    const j = await res.json();
    items.push(...itemsFromNoteList(j));
    if (j?.data?.isLastPage !== false) break;
    await sleep(1500);
  }
  const fresh = newItems(items.slice(0, limit).filter((it) => matchesKeywords(it, src.keywords)), state.seen[src.key]);
  for (const it of fresh) {
    if (it.paid) continue; // 有料の記事の本文は読まない（題と冒頭だけ）
    try {
      const r = await fetch(`https://note.com/api/v3/notes/${it.id}`);
      if (r.ok) { const j = await r.json(); it.text = htmlToText(j?.data?.body || '') || it.text; }
    } catch { /* 冒頭だけで読む */ }
    await sleep(1500);
  }
  return fresh;
}

async function fetchWeb(src) {
  const res = await fetch(src.url, { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) orime-learn' } });
  if (!res.ok) throw new Error(`開けませんでした（${res.status}）`);
  const raw = await res.text();
  const text = /\.md($|\?)/.test(src.url) || /^#/.test(raw.trim()) ? raw : htmlToText(raw);
  const id = createHash('sha1').update(text.slice(0, 20000)).digest('hex').slice(0, 16); // 中身が変わったら新しく読む
  return [{ id, url: src.url, date: today, title: src.label, text: text.slice(0, 20000), kind: 'ページ' }];
}

async function collect(src) {
  if (src.platform === 'instagram') return itemsFromGalleryDl(galleryDl(`https://www.instagram.com/${src.handle}/`), 'instagram', src.handle);
  if (src.platform === 'x') return itemsFromGalleryDl(galleryDl(`https://x.com/${src.handle}`, ['-o', 'text-tweets=true', '-o', 'retweets=false', '-o', 'replies=false']), 'x', src.handle);
  if (src.platform === 'tiktok') {
    if (!tool('yt-dlp')) throw new Error('yt-dlp が要ります（brew install yt-dlp）');
    const r = spawnSync('yt-dlp', ['--cookies-from-browser', 'chrome', '--skip-download', '--dump-json', '--playlist-end', String(limit), '--sleep-requests', '2', `https://www.tiktok.com/@${src.handle}`], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 60 * 60 * 1000 });
    return itemsFromYtDlp(r.stdout);
  }
  if (src.platform === 'threads') return fetchThreads(src.handle);
  if (src.platform === 'note') return fetchNote(src);
  return fetchWeb(src);
}

function summarize(src, items) {
  const file = join(KNOWHOW_DIR, `${src.key}.md`);
  const existing = existsSync(file) ? scrubKnowhow(readFileSync(file, 'utf8')).md : '';
  const prompt = buildSummaryPrompt({ src, existing, items, today });
  // リポジトリの外の空の場所で動かす（CLAUDE.md などを読ませない・道具は使わせない）
  const cwd = mkdtempSync(join(tmpdir(), 'orime-learn-'));
  const r = spawnSync('claude', ['-p', '--output-format', 'text'], { cwd, input: prompt, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 15 * 60 * 1000 });
  rmSync(cwd, { recursive: true, force: true });
  const out = String(r.stdout || '').trim();
  if (r.status !== 0 || !out.startsWith('# ')) throw new Error(`まとめを作れませんでした（${(r.stderr || out).split('\n').filter(Boolean).slice(-1)[0] || r.status}）`);
  const clean = scrubKnowhow(out);
  if (clean.removed) log(`  （指示のように読める行・コードを ${clean.removed} か所外しました）`);
  writeFileSync(file, clean.md);
  return clean.md;
}

// ── 回す ───────────────────────────
log(`📚 ${targets.length} の取り先から集めます（各 ${limit} 本まで）`);
const rows = [];
for (const src of targets) {
  const row = { ...src, newCount: 0, freshCount: freshCount(existsSync(join(KNOWHOW_DIR, `${src.key}.md`)) ? readFileSync(join(KNOWHOW_DIR, `${src.key}.md`), 'utf8') : '') };
  rows.push(row);
  try {
    const all = await collect(src);
    const fresh = newItems(all.filter((it) => matchesKeywords(it, src.keywords)), state.seen[src.key]);
    row.newCount = fresh.length;
    log(`  ${src.key}: ${all.length} 本を見て、新しい ${fresh.length} 本`);
    if (!fresh.length) continue;
    appendFileSync(join(LEARN, 'raw', `${src.key}.jsonl`), fresh.map((it) => JSON.stringify({ ...it, got: today })).join('\n') + '\n');
    if (!canSummary) continue;
    const md = summarize(src, fresh);
    row.freshCount = freshCount(md);
    state.seen[src.key] = [...new Set([...(state.seen[src.key] || []), ...fresh.map((it) => it.id)])];
    writeFileSync(STATE, JSON.stringify(state, null, 2));
    log(`  ✓ ${KNOWHOW_DIR}/${src.key}.md（🆕 ${row.freshCount}）`);
  } catch (e) {
    log(`  ✗ ${src.key}: ${e.message}`);
  }
  await sleep(5000);
}

// 一覧は全部の取り先で書き直す（--only のときも、ほかの行は前のまま）
const allRows = sources.map((s) => rows.find((r) => r.key === s.key) || { ...s, newCount: 0, freshCount: freshCount(existsSync(join(KNOWHOW_DIR, `${s.key}.md`)) ? readFileSync(join(KNOWHOW_DIR, `${s.key}.md`), 'utf8') : '') });
writeFileSync(join(KNOWHOW_DIR, 'README.md'), knowhowIndex(allRows.map((r) => ({ ...r, hasFile: existsSync(join(KNOWHOW_DIR, `${r.key}.md`)) })), today));

// ── main へ（まとめだけ） ───────────────────────────
if (!has('--no-push')) {
  const git = (...a) => spawnSync('git', a, { encoding: 'utf8' });
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD').stdout.trim();
  const changed = git('status', '--porcelain', KNOWHOW_DIR).stdout.trim();
  if (!changed) log('（まとめに変わりがないので push しません）');
  else if (branch !== 'main') log(`⚠ いまのブランチが ${branch} なので push しません（main で動かすか、手で push してください）`);
  else {
    git('add', KNOWHOW_DIR);
    const c = git('commit', '-m', `docs(sns): SNS の伸ばし方のノウハウを自動で更新（${today}・mkt:learn-all）`, '--', KNOWHOW_DIR);
    const p = c.status === 0 ? pushMain(git) : { ok: false, why: 'コミットできない' };
    if (p.ok) log('✓ main に push しました');
    else { log(`⚠ push できませんでした: ${p.why}`); notifyOwner(spawnSync, `Mac のノウハウ集め（mkt:learn-all）が push できませんでした: ${p.why}`); }
  }
}
log('おわり');
