#!/usr/bin/env node
// 🪝 Claude Code の PostToolUse（Edit / Write）の後に、触ったファイルに応じて「忘れやすい次の一手」を返す（2026-10-22）。
// 何も止めない・何も書き換えない。標準入力の JSON（tool_input.file_path）を読み、該当があれば Claude に一言を渡すだけ（いつも exit 0）。
//
// 2026-12-01 に 2 つ足した:
//   - 画面の文（src/components/**・src/*.jsx）に GLOSSARY の「使わない表記」があれば行番号つきで知らせる（一覧は src/lib/glossaryNg.js）。
//   - `--test` で呼ぶと（.claude/settings.json の 2 つめの hook・時間の上限 60 秒）、触ったファイルと同じ名前のテスト
//     （X.js → X.test.js、または src/lib/X.test.js）だけを `npx vitest run` で回して 1 行で結果を返す。
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEST_MODE = process.argv.includes('--test');

function relPath(p) {
  if (!p) return '';
  const abs = path.isAbsolute(p) ? p : path.resolve(ROOT, p);
  const r = path.relative(ROOT, abs);
  if (r.startsWith('..')) return p.replace(/^.*?leverage-reading\//, '');
  return r.split(path.sep).join('/');
}

function emit(lines) {
  if (!lines.length) return;
  const text = lines.join('\n');
  // Claude に渡す（PostToolUse の additionalContext）。人の画面にも同じ文が残る。
  process.stdout.write(`${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: text } })}\n`);
}

function nextStepNotes(rel) {
  const notes = [];
  if (/^supabase_.*\.sql$/.test(rel)) notes.push('SQL を触った → `node scripts/sql-bundle.mjs` でまとめを作り直し、docs/sql-migrations.md の表に 1 行（scripts/sqlBundle.test.js・docsSync.test.js が確かめる）。');
  if (/^src\/components\/.*\.jsx$/.test(rel)) notes.push('画面を触った → `npm run ui:shots -- after <画面名>` で明暗を撮り、ui-critic で 16/20 以上。構成を変えたら SPEC.md、部品を変えたら DESIGN.md。');
  if (/^src\/lib\/(prompts|brainSystem|ai)\.js$/.test(rel) || /^api\/_aiRouting\.js$/.test(rel)) notes.push('AI の指示文・行き先を触った → docs/ai-routing.md と aiProcessors.js（同意の送り先）がずれていないか。`npx vitest run src/lib/aiConsentGate.test.js src/lib/aiProcessors.test.js`。');
  if (/^src\/(components|App\.jsx|hooks)/.test(rel) && !/\.test\./.test(rel)) notes.push('利用者に見える変更なら helpContent.js（ルール 1）と releaseNotes.js（ルール 5・ワクワクしない項目は quiet: true）。');
  if (/^src\/lib\/releaseNotes\.js$/.test(rel)) notes.push('`npx vitest run src/lib/releaseNotes.test.js`（GLOSSARY の言葉・60 字・技術用語なし）。');
  if (/^src\/pages\/(Landing|lpCopy)/.test(rel)) notes.push('LP を触った → `npm run ui:shots -- after lp`・言葉は `npm run mkt:drafts -- --check src/pages/lpCopy.js`・FAQ は 7 問まで。');
  if (/^api\/|^supabase_.*\.sql$|^src\/lib\/ai[^/]*\.js$/.test(rel) && !/\.test\./.test(rel)) notes.push('出す前に `security-reviewer` で差分を見る（high は直してから push）。');
  return notes.length ? [`[次の一手] ${notes.join(' / ')}`] : [];
}

async function glossaryLines(rel) {
  if (!/^src\/(components\/.*|[^/]+)\.jsx$/.test(rel) || /\.test\./.test(rel)) return [];
  try {
    const [{ GLOSSARY_NG_WORDS }, { findGlossaryNg }] = await Promise.all([
      import(path.join(ROOT, 'src/lib/glossaryNg.js')),
      import(path.join(ROOT, 'scripts/hooks/glossaryScan.mjs')),
    ]);
    const hits = findGlossaryNg(readFileSync(path.join(ROOT, rel), 'utf8'), GLOSSARY_NG_WORDS);
    if (!hits.length) return [];
    const shown = hits.slice(0, 5).map((h) => `${rel}:${h.line}「${h.word}」`).join('、');
    const more = hits.length > 5 ? ` ほか ${hits.length - 5} 件` : '';
    return [`[用語] 画面の文に GLOSSARY で使わない表記があります: ${shown}${more}。CLAUDE.md の用語の正典の言葉に直してください（例: タイトル→書名・ステータス→状態・アクション→行動）。`];
  } catch { return []; }
}

function siblingTest(rel) {
  const m = rel.match(/^(.*\/)?([^/]+?)(\.test)?\.(m?js|jsx)$/);
  if (!m || rel.startsWith('node_modules/')) return null;
  if (m[3]) return existsSync(path.join(ROOT, rel)) ? rel : null; // テストそのものを触った
  const dir = m[1] || '';
  const base = m[2];
  const candidates = [];
  for (const ext of ['js', 'jsx', 'mjs']) candidates.push(`${dir}${base}.test.${ext}`);
  candidates.push(`src/lib/${base}.test.js`);
  return candidates.find((c) => existsSync(path.join(ROOT, c))) || null;
}

function runTest(rel) {
  const test = siblingTest(rel);
  if (!test) return [];
  const r = spawnSync('npx', ['vitest', 'run', test], {
    cwd: ROOT, encoding: 'utf8', timeout: 55_000, env: { ...process.env, CI: '1', FORCE_COLOR: '0' },
  });
  // eslint-disable-next-line no-control-regex
  const out = `${r.stdout || ''}\n${r.stderr || ''}`.replace(/\x1b\[[0-9;]*m/g, '');
  if (r.error?.code === 'ETIMEDOUT' || r.signal) return [`[テスト] ${test} は 55 秒で終わりませんでした。\`npx vitest run ${test}\` を自分で回してください。`];
  const tests = out.match(/Tests\s+([^\n]+)/)?.[1]?.trim() || '';
  if (r.status === 0) return [`[テスト] ✓ ${test} は通りました（${tests || '成功'}）。`];
  const fails = [...new Set(out.split('\n').filter((l) => /^\s*(×|✗|FAIL)\s/.test(l)).map((l) => l.trim()))].slice(0, 5);
  return [`[テスト] ✗ ${test} が落ちました（${tests || `終了コード ${r.status}`}）。${fails.length ? ` ${fails.join(' / ')}。` : ''}直してから次へ。`];
}

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('end', async () => {
  try {
    let p = '';
    try { p = String(JSON.parse(raw || '{}')?.tool_input?.file_path || ''); } catch { /* 読めなければ黙る */ }
    const rel = relPath(p);
    if (!rel) return;
    if (TEST_MODE) emit(runTest(rel));
    else emit([...nextStepNotes(rel), ...(await glossaryLines(rel))]);
  } catch { /* 一言を出せなくても編集は止めない */ }
  process.exitCode = 0;
});
