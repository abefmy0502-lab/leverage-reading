#!/usr/bin/env node
// 🤖 Mac の毎週の自動の仕事（2026-12-03 SNS の自動運転・オーナー「投稿頻度を増やすため・私の負荷を下げるため」）。
//   土曜の朝、クラウドの「土曜の投稿キット」が来週のキット（文・台本・印）を main に置く → この道具が Mac で:
//     1. git pull（main）
//     2. 来週のキットの動画を作る（npm run mkt:videos -- <名前…>・声・効果音・音楽・字幕）
//     3. 公開の置き場へ上げる（npm run mkt:media）→ company/weekly/media/<月曜>.json を main に push
//     4. iCloud Drive の「orime SNS」にも写す（手で出すときのため）
//   予約は、毎晩のクラウドのスケジュールされたタスク「SNS の予約」が、承認（company/weekly/approved.json）を見てから行う。
//   使い方（Mac）: npm run mkt:week-auto（手で）／ npm run mkt:week-auto -- --install（毎週 土曜 10 時 17 分に自動）／ --uninstall
import { readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { parseKit } from './postKit.js';
import { kitVideoNames } from './snsPublish.js';
import { launchdPlist } from './learnCore.js';

const argv = process.argv.slice(2);
const PLIST = join(homedir(), 'Library', 'LaunchAgents', 'com.orime.week-auto.plist');
const log = (...a) => console.log(`[${new Date().toLocaleString('ja-JP')}]`, ...a);
const run = (cmd, args) => { log(`$ ${cmd} ${args.join(' ')}`); const r = spawnSync(cmd, args, { stdio: 'inherit' }); return r.status === 0; };

if (argv.includes('--install') || argv.includes('--uninstall')) {
  if (process.platform !== 'darwin') { console.error('Mac だけです。'); process.exit(1); }
  spawnSync('launchctl', ['unload', PLIST], { stdio: 'ignore' });
  if (argv.includes('--uninstall')) { rmSync(PLIST, { force: true }); console.log('✓ 毎週の自動の動画づくりを外しました。'); process.exit(0); }
  mkdirSync(join(homedir(), 'Library', 'LaunchAgents'), { recursive: true });
  writeFileSync(PLIST, launchdPlist({ label: 'com.orime.week-auto', repo: resolve('.'), weekday: 6, hour: 10, minute: 17, script: 'mkt:week-auto', log: 'marketing-out/week-auto.log' }));
  const r = spawnSync('launchctl', ['load', PLIST], { encoding: 'utf8' });
  if (r.status !== 0) { console.error(`launchctl が失敗しました: ${r.stderr}`); process.exit(1); }
  console.log(`✓ 毎週 土曜 10 時 17 分に自動で動きます（${PLIST}）。記録は marketing-out/week-auto.log。`);
  process.exit(0);
}

const branch = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
if (branch !== 'main') { log(`⚠ いまのブランチが ${branch} です。main で動かしてください（git checkout main）`); process.exit(1); }
if (!run('git', ['pull', '--ff-only', '--quiet'])) { log('⚠ git pull できませんでした（手元に直したファイルが無いか確かめる）'); process.exit(1); }

// 来週のキット（いちばん新しい月曜）
const K = 'company/weekly';
const kitFile = readdirSync(K).filter((f) => /^\d{4}-\d{2}-\d{2}(-[a-z]+)?\.md$/.test(f)).sort().pop();
const monday = kitFile.slice(0, 10);
const names = kitVideoNames(parseKit(readFileSync(join(K, kitFile), 'utf8')));
log(`来週のキット ${kitFile}・動画 ${names.length} 本: ${names.join(' ')}`);
if (names.length && !run('npm', ['run', 'mkt:videos', '--', ...names])) log('⚠ 動画づくりで止まった所があります（作れた分で続けます）');
run('npm', ['run', 'mkt:media', '--', join(K, kitFile)]);
run('node', ['scripts/marketing/week-media.mjs', join(K, kitFile)]);

const changed = spawnSync('git', ['status', '--porcelain', join(K, 'media')], { encoding: 'utf8' }).stdout.trim();
if (changed) {
  run('git', ['add', join(K, 'media')]);
  run('git', ['commit', '-m', `chore(sns): 来週の動画を置き場へ（${monday}・mkt:week-auto）`, '--', join(K, 'media')]);
  if (!run('git', ['push', 'origin', 'HEAD:main'])) log('⚠ push できませんでした（次の回に）');
}
log('おわり');
