#!/usr/bin/env node
// 🛑 Claude Code の PreToolUse（Edit / Write / MultiEdit / NotebookEdit / Bash）の関所（2026-12-01）。
//   - 書き出しで作るファイルを手で直そうとしたら止める（作り直すスクリプトの名前を返す）。
//   - `git add -A` / `git add .` のとき、リポジトリの一番上に git に入っていない画像があれば知らせる（止めない）。
// 読めない入力・思わぬ失敗では何もしない（いつも exit 0・止めるのは JSON の deny だけ）。
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// 書き出しで作るファイル → 作り直し方。
export const GENERATED = [
  { test: (r) => r === 'supabase_all_in_order.sql', how: '`node scripts/sql-bundle.mjs` が作るまとめです。元の supabase_*.sql を直して、このスクリプトで作り直してください（scripts/sqlBundle.test.js が古いまとめを見つけます）。' },
  { test: (r) => r === 'package-lock.json', how: '`npm install <パッケージ>`（または package.json を直して `npm install`）が書き直すファイルです。' },
  { test: (r) => r === 'public/guide' || r.startsWith('public/guide/'), how: '`node scripts/guide-site.mjs` が書き出すサイトです。下書き company/note/manual/NN-*.md を直して、このスクリプトで書き出し直してください（scripts/guideSite.test.js が食い違いを見つけます）。' },
];

export function relPath(p) {
  if (!p) return '';
  const abs = path.isAbsolute(p) ? p : path.resolve(ROOT, p);
  const r = path.relative(ROOT, abs);
  if (r.startsWith('..')) return '';
  return r.split(path.sep).join('/');
}

export function generatedReason(rel) {
  const hit = GENERATED.find((g) => g.test(rel));
  return hit ? `${rel} は手で直しません。${hit.how}` : '';
}

export function isBroadGitAdd(cmd) {
  return /\bgit\s+(?:-C\s+\S+\s+)?add\s+(?:[^;&|]*\s)?(?:-A|--all|\.)(?=\s|$|;|&|\|)/.test(String(cmd || ''));
}

function untrackedRootImages() {
  const r = spawnSync('git', ['ls-files', '--others', '--exclude-standard', '--directory', '--no-empty-directory'], { cwd: ROOT, encoding: 'utf8', timeout: 5000 });
  if (r.status !== 0) return [];
  return String(r.stdout || '').split('\n')
    .filter((f) => f && !f.includes('/') && /\.(png|jpe?g|webp|gif|heic|heif|avif|bmp|tiff?|mov|mp4)$/i.test(f));
}

function out(obj) { process.stdout.write(`${JSON.stringify(obj)}\n`); }

function main() {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (c) => { raw += c; });
  process.stdin.on('end', () => {
    try {
      const input = JSON.parse(raw || '{}');
      const tool = String(input?.tool_name || '');
      const ti = input?.tool_input || {};
      if (tool === 'Bash') {
        if (!isBroadGitAdd(ti.command)) return;
        const imgs = untrackedRootImages();
        if (!imgs.length) return;
        const list = imgs.slice(0, 5).join('、') + (imgs.length > 5 ? ` ほか ${imgs.length - 5} 件` : '');
        const msg = `[注意] リポジトリの一番上に git に入っていない画像があります（${list}）。\`git add -A\` / \`git add .\` だとこれも入ります。要らない画像なら消すか、入れるファイルを名前で git add してください。`;
        out({ systemMessage: msg, hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: msg } });
        return;
      }
      const reason = generatedReason(relPath(String(ti.file_path || ti.notebook_path || '')));
      if (!reason) return;
      out({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });
    } catch { /* 読めなければ通す */ }
  });
}

// テストから読み込んだときは標準入力を待たない。
function isDirectRun() {
  try { return !!process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
}
if (isDirectRun()) main();
