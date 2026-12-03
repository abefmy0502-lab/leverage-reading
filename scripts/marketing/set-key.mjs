#!/usr/bin/env node
// 🔑 動画の声の鍵（OpenAI）を Mac のキーチェーンに入れる（2026-11-22・`security … -w` で 2 回貼る入れ方は見えないまま間違えた）。
//   npm run mkt:key
// 1 回だけ貼る（画面には出ない）→ 空白・改行・貼り付けの見えない印を取り除く → 形を確かめる → OpenAI で短い声を 1 回作って通るかを試す
// → 通ったときだけキーチェーン（サービス名 orime-openai-tts）に保存する。鍵の文字は画面にもファイルにも出さない。
import { spawnSync } from 'node:child_process';

const SERVICE = 'orime-openai-tts';

export function cleanKey(raw) {
  return String(raw || '')
    .replace(/\x1b\[20[01]~/g, '') // 貼り付けの印（bracketed paste）
    .replace(/[\s\u200b\u2060\ufeff]/g, ''); // 空白・改行・見えない文字
}
export function keyShapeProblem(key) {
  if (!key) return '何も貼られていません';
  if (!key.startsWith('sk-')) return '「sk-」で始まっていません（別の文字をコピーしていませんか）';
  if (key.length < 40) return `短すぎます（${key.length} 字）。途中で切れていませんか`;
  if (/[^\w-]/.test(key)) return '鍵に使われない文字が入っています（コピーの範囲を確かめる）';
  return null;
}

function readHidden(prompt) {
  return new Promise((resolve, reject) => {
    const { stdin, stdout } = process;
    if (!stdin.isTTY) { reject(new Error('ターミナルで動かしてください')); return; }
    stdout.write(prompt);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let buf = '';
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\u0003') { stdin.setRawMode(false); stdout.write('\n'); process.exit(130); }
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); stdout.write('\n');
          resolve(buf); return;
        }
        if (ch === '\u007f' || ch === '\b') { buf = buf.slice(0, -1); continue; }
        buf += ch;
      }
    };
    stdin.on('data', onData);
  });
}

async function tryKey(key) {
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: 'onyx', input: 'てすと', response_format: 'mp3' }),
  });
  if (res.ok) return null;
  let code = ''; let msg = '';
  try { const j = await res.json(); code = j?.error?.code || j?.error?.type || ''; msg = String(j?.error?.message || ''); } catch { /* 本文なし */ }
  if (/insufficient permissions|Missing scopes/i.test(msg)) return `鍵の権限が足りません（${res.status}）。OpenAI の API keys で、この鍵の Permissions を All に`;
  if (res.status === 401) return `OpenAI がこの鍵を受け付けません（401 ${code}）。取り消した鍵か、別の組織の鍵かもしれません。新しい鍵を作って、もう一度`;
  if (res.status === 429) return `残高か上限に届いています（429 ${code}）。OpenAI の Billing・Limits を確かめる`;
  return `OpenAI に断られました（${res.status} ${code}）`;
}

// 🎙 ElevenLabs（2026-12-03 オーナー「音声もレベル高く」）: npm run mkt:key -- --elevenlabs
//   鍵（サービス名 orime-elevenlabs）と、Voice Library で選んだ声の ID（orime-elevenlabs-voice）を、試して通ったときだけ保存する。
export function elevenKeyShapeProblem(key) {
  if (!key) return '何も貼られていません';
  if (key.length < 20) return `短すぎます（${key.length} 字）。途中で切れていませんか`;
  if (/[^\w-]/.test(key)) return '鍵に使われない文字が入っています（コピーの範囲を確かめる）';
  return null;
}
export function voiceIdShapeProblem(id) {
  if (!id) return '何も貼られていません';
  if (!/^[A-Za-z0-9]{16,40}$/.test(id)) return '声の ID の形ではありません（Voice Library の声の「…」→「Copy voice ID」の文字）';
  return null;
}
async function tryEleven(key, voice) {
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: 'てすと', model_id: 'eleven_multilingual_v2' }),
  });
  if (res.ok) return null;
  if (res.status === 401) return 'ElevenLabs がこの鍵を受け付けません（401）。鍵を作り直して、もう一度';
  if (res.status === 404) return '声が見つかりません（404）。Voice Library で声を「Add to my voices」してから、その ID を';
  return `ElevenLabs に断られました（${res.status}）`;
}
const save = (service, value) => {
  const quoted = value.replace(/(["\\])/g, '\\$1');
  const r = spawnSync('security', ['-i'], { input: `add-generic-password -U -a orime -s ${service} -w "${quoted}"\n`, encoding: 'utf8' });
  return r.status === 0;
};

if (process.argv[1] && process.argv[1].endsWith('set-key.mjs') && process.argv.includes('--elevenlabs')) {
  if (process.platform !== 'darwin') { console.error('Mac で動かしてください（キーチェーンに入れるため）'); process.exit(1); }
  console.log('ElevenLabs の鍵を、⌘V で 1 回だけ貼って Enter（画面には出ません）。');
  const key = cleanKey(await readHidden('鍵: '));
  const s1 = elevenKeyShapeProblem(key);
  if (s1) { console.error(`✗ 保存しませんでした: ${s1}`); process.exit(1); }
  console.log('次に、使う声の ID を貼って Enter（Voice Library で選んだ声の「Copy voice ID」）。');
  const voice = cleanKey(await readHidden('声の ID: '));
  const s2 = voiceIdShapeProblem(voice);
  if (s2) { console.error(`✗ 保存しませんでした: ${s2}`); process.exit(1); }
  console.log('ElevenLabs で試しています…');
  const bad = await tryEleven(key, voice);
  if (bad) { console.error(`✗ 保存しませんでした: ${bad}`); process.exit(1); }
  if (!save('orime-elevenlabs', key) || !save('orime-elevenlabs-voice', voice)) { console.error('✗ キーチェーンに保存できませんでした'); process.exit(1); }
  console.log('✓ 保存しました。次から npm run mkt:videos の声は ElevenLabs になります（OpenAI に戻すときは --openai）。');
  process.exit(0);
}

// 🔌 orime の接続キー（2026-12-03 SNS の自動運転・Mac が動画を置き場に上げる）: npm run mkt:key -- --mcp
//   アプリの 設定 →「Claude・ChatGPT とつなぐ」で作った接続キー（orime_mcp_…・管理者のアカウント）を、試して通ったときだけ orime-mcp に保存する。
export const mcpKeyShapeProblem = (key) => (!key ? '何も貼られていません' : !key.startsWith('orime_mcp_') ? '「orime_mcp_」で始まっていません（アプリの「接続キーを作る」で出た文字を）' : key.length < 20 ? '短すぎます' : null);
if (process.argv[1] && process.argv[1].endsWith('set-key.mjs') && process.argv.includes('--mcp')) {
  if (process.platform !== 'darwin') { console.error('Mac で動かしてください（キーチェーンに入れるため）'); process.exit(1); }
  console.log('orime の接続キー（orime_mcp_…）を、⌘V で 1 回だけ貼って Enter（画面には出ません）。');
  const key = cleanKey(await readHidden('接続キー: '));
  const bad = mcpKeyShapeProblem(key);
  if (bad) { console.error(`✗ 保存しませんでした: ${bad}`); process.exit(1); }
  const r = spawnSync('node', ['scripts/ops-mcp.mjs', 'ops_post', '{"action":"status"}'], { env: { ...process.env, ORIME_MCP_TOKEN: key }, encoding: 'utf8' });
  if (r.status !== 0) { console.error(`✗ 保存しませんでした: orime が受け付けません（${(r.stderr || '').trim().split('\n').slice(-1)[0]}）。管理者のアカウントで作った接続キーか確かめる`); process.exit(1); }
  if (!save('orime-mcp', key)) { console.error('✗ キーチェーンに保存できませんでした'); process.exit(1); }
  console.log('✓ 保存しました。npm run mkt:media（動画を置き場に上げる）が使います。');
  process.exit(0);
}

if (process.argv[1] && process.argv[1].endsWith('set-key.mjs')) {
  if (process.platform !== 'darwin') { console.error('Mac で動かしてください（キーチェーンに入れるため）'); process.exit(1); }
  console.log('OpenAI の鍵を、⌘V で 1 回だけ貼って Enter（画面には出ません）。');
  const key = cleanKey(await readHidden('鍵: '));
  const shape = keyShapeProblem(key);
  if (shape) { console.error(`✗ 保存しませんでした: ${shape}`); process.exit(1); }
  console.log(`形は合っています（${key.length} 字）。OpenAI で試しています…`);
  const bad = await tryKey(key);
  if (bad) { console.error(`✗ 保存しませんでした: ${bad}`); process.exit(1); }
  // 鍵を引数に出さない（ほかのプロセスから見えないように）: security -i に標準入力で渡す
  const quoted = key.replace(/(["\\])/g, '\\$1');
  const r = spawnSync('security', ['-i'], { input: `add-generic-password -U -a orime -s ${SERVICE} -w "${quoted}"\n`, encoding: 'utf8' });
  if (r.status !== 0) { console.error('✗ キーチェーンに保存できませんでした'); process.exit(1); }
  console.log('✓ 保存しました。次は npm run mkt:videos（7 本を声入りで作ります）');
}
