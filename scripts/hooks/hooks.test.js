import { describe, it, expect } from 'vitest';
import { stripComments, findGlossaryNg } from './glossaryScan.mjs';
import { generatedReason, isBroadGitAdd } from './pre-tool-guard.mjs';
import { GLOSSARY_NG_WORDS, NG_WORDS, UI_PART_NG_WORDS } from '../../src/lib/glossaryNg.js';

// Claude Code の hook（.claude/settings.json）が使う小さな関数（2026-12-01）。

describe('glossaryScan（画面の文の使わない表記）', () => {
  it('コメントの中は見ない・文字列と JSX の文は見る（行番号は元のまま）', () => {
    const src = [
      '// タイトル はコメント',
      "const a = 'タイトルを入れる'; /* ステータス */",
      'const r = /a\'b/g; const t = `チャット${x}`;',
      '{/* アクション */}',
      '<p>タスクを追加</p>',
      "const u = 'https://x'; // ノート",
    ].join('\n');
    const hits = findGlossaryNg(src, GLOSSARY_NG_WORDS).map((h) => `${h.line}:${h.word}`);
    expect(hits).toEqual(['2:タイトル', '3:チャット', '5:タスク']);
    expect(stripComments(src).split('\n')).toHaveLength(6);
  });

  it('「もう一度お試しください」・Kindle の「ノートブック」は使ってよい', () => {
    expect(findGlossaryNg("toast.error('もう一度お試しください。');\n<p>Kindle のノートブック</p>", GLOSSARY_NG_WORDS)).toEqual([]);
    expect(findGlossaryNg("<p>お試しで使う</p>", GLOSSARY_NG_WORDS).map((h) => h.word)).toEqual(['お試し']);
  });

  it('一覧は 1 か所（GLOSSARY＋画面の部品の名前）', () => {
    expect(NG_WORDS).toEqual([...GLOSSARY_NG_WORDS, ...UI_PART_NG_WORDS]);
    expect(GLOSSARY_NG_WORDS).toContain('タイトル');
  });
});

describe('pre-tool-guard（書き出しで作るファイルを手で直さない）', () => {
  it('まとめの SQL・package-lock.json・public/guide は止め、作り直すスクリプトを言う', () => {
    expect(generatedReason('supabase_all_in_order.sql')).toContain('scripts/sql-bundle.mjs');
    expect(generatedReason('package-lock.json')).toContain('npm install');
    expect(generatedReason('public/guide/memo.html')).toContain('scripts/guide-site.mjs');
    expect(generatedReason('public/guide/img/00-header.webp')).toContain('scripts/guide-site.mjs');
  });

  it('ほかのファイルは止めない', () => {
    for (const r of ['supabase_profiles.sql', 'package.json', 'public/guidebook.html', 'src/App.jsx', '']) expect(generatedReason(r), r).toBe('');
  });

  it('git add -A / git add . / --all だけを広い add とみなす', () => {
    for (const c of ['git add -A', 'git add .', 'git add . && git commit -m x', 'git add --all', 'git -C x add -A']) expect(isBroadGitAdd(c), c).toBe(true);
    for (const c of ['git add ./src', 'git add src/a.js', 'git add -p', 'git status', '']) expect(isBroadGitAdd(c), c).toBe(false);
  });
});
