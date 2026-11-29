// ⚡ 起動の本体（mainApp）に重い部品を戻さない（2026-11-29・読み込み時間を短くする）。
//   App.jsx と、起動のときに必ず読むフック・状態は、次の部品を静的に import しない（使うときに import() で読む）。
//   ・lib/ai.js（相談・AI 選書の組み立て一式）と lib/streamClaude.js → 起動で使う小さな部品は lib/aiLite.js
//   ・lib/bookSearch.js（本の検索と並べ替え）・lib/bookRef.js（AI 選書の候補の検索ごと）
//   ・components/Onboarding.jsx（新しい人だけ）→ 見終えたかは lib/onboardingState.js
//   ・本の詳細だけの部品（BookFields・ReadingTimeCard・DoneReflection）→ components/lazyParts.jsx
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { sharedStartChunks } from '../../vite.config.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const staticImports = (src) => [...src.matchAll(/^import\s[^;]*?from\s+['"]([^'"]+)['"]/gms)].map((m) => m[1]);

const STARTUP = ['App.jsx', 'hooks/useBooks.js', 'state/AppDataCache.jsx', 'lib/coverAutoRetry.js'];
const HEAVY = [/\/lib\/ai$/, /\/streamClaude$/, /\/bookSearch$/, /\/bookRef$/, /\/components\/Onboarding$/, /^\.\/Onboarding$/,
  /\/components\/BookFields$/, /\/components\/ReadingTimeCard$/, /\/components\/DoneReflection$/];

describe('起動の本体に重い部品を戻さない', () => {
  for (const file of STARTUP) {
    it(`${file} は重い部品を静的に import しない`, () => {
      const hits = staticImports(read(file)).filter((spec) => HEAVY.some((re) => re.test(spec)));
      expect(hits).toEqual([]);
    });
  }

  it('ai.js は小さな部品を aiLite.js から出し直す（ほかの画面の import はそのまま動く）', () => {
    const ai = read('lib/ai.js');
    expect(ai).toMatch(/export \{ sanitizeForPrompt, nudgeConsultCache \}/);
    expect(ai).toMatch(/registerKnowledgeInvalidator\(invalidateKnowledgeCache\)/);
  });
});

describe('sharedStartChunks（index.html で先に読ませる部品）', () => {
  const chunk = (fileName, extra = {}) => ({ type: 'chunk', fileName, imports: [], modules: {}, ...extra });
  const bundle = {
    'assets/index.js': chunk('assets/index.js', { isEntry: true }),
    'assets/mainApp.js': chunk('assets/mainApp.js', { isDynamicEntry: true, facadeModuleId: null, modules: { '/r/src/mainApp.jsx': {} }, imports: ['assets/vendor-react.js', 'assets/vendor-supabase.js', 'assets/shared.js'] }),
    'assets/mainStatic.js': chunk('assets/mainStatic.js', { isDynamicEntry: true, facadeModuleId: '/r/src/mainStatic.jsx', imports: ['assets/shared.js', 'assets/lp-only.js'] }),
    'assets/shared.js': chunk('assets/shared.js', { imports: ['assets/vendor-react.js'] }),
    'assets/vendor-react.js': chunk('assets/vendor-react.js'),
    'assets/vendor-supabase.js': chunk('assets/vendor-supabase.js'),
    'assets/lp-only.js': chunk('assets/lp-only.js'),
    'index.html': { type: 'asset', fileName: 'index.html' },
  };

  it('アプリと LP の両方が読む部品だけ（片方だけの部品は入れない）', () => {
    expect(sharedStartChunks(bundle)).toEqual(['assets/shared.js', 'assets/vendor-react.js']);
  });

  it('入口がすでに静的に読む部品は重ねない', () => {
    const b = { ...bundle, 'assets/index.js': chunk('assets/index.js', { isEntry: true, imports: ['assets/vendor-react.js'] }) };
    expect(sharedStartChunks(b)).toEqual(['assets/shared.js']);
  });

  it('アプリか LP の入口が見つからなければ何も入れない', () => {
    const { 'assets/mainStatic.js': _drop, ...b } = bundle;
    expect(sharedStartChunks(b)).toEqual([]);
    expect(sharedStartChunks(undefined)).toEqual([]);
  });
});
