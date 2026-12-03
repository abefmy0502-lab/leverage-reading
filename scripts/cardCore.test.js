// 🖼 アプリなしで作れる 1 枚（/card）の計算（public/card/cardCore.js・2026-12-03）
import { describe, it, expect } from 'vitest';
import { cleanTitle, wrapText, shareText, missing, fileName } from '../public/card/cardCore.js';

const byChar = (t) => [...t].length * 10; // 1 字 10 の幅として測る

describe('/card の計算', () => {
  it('書名の『』「」と改行・制御文字を外す', () => {
    expect(cleanTitle('『エッセンシャル思考』')).toBe('エッセンシャル思考');
    expect(cleanTitle('「7つの習慣」\n')).toBe('7つの習慣');
  });
  it('幅で折り返し、句読点・閉じかっこを行頭に置かない', () => {
    const lines = wrapText('あいうえお、かきくけこ', 50, byChar);
    expect(lines[0]).toBe('あいうえお、');
    expect(lines.every((l) => !/^[、。」』]/.test(l))).toBe(true);
  });
  it('開きかっこを行末に残さない・行数の上限で … を付ける', () => {
    const lines = wrapText('あいうえ「かきくけこ」', 50, byChar);
    expect(lines.every((l) => !/[「『]$/.test(l))).toBe(true);
    const cut = wrapText('あ'.repeat(30), 50, byChar, 2);
    expect(cut).toHaveLength(2);
    expect(cut[1].endsWith('…')).toBe(true);
  });
  it('今年の一冊の共有の文は、書名・著者・一行・タグ・リンク（URL は画像に入れない）', () => {
    const t = shareText('year', { title: 'エッセンシャル思考', author: 'グレッグ・マキューン', line: 'より少なく、しかしより良く' }, new Date('2026-12-08T09:00:00+09:00'));
    expect(t).toContain('2026年の一冊は『エッセンシャル思考』（グレッグ・マキューン）。');
    expect(t).toContain('「より少なく、しかしより良く」');
    expect(t).toContain('#今年の一冊 #今年の一行');
    expect(t).toContain('https://orime.vercel.app/card?utm_source=card&utm_campaign=year');
    expect(t).not.toMatch(/\n\n\n/);
  });
  it('一行が無くても空行を重ねない', () => {
    const t = shareText('year', { title: 'イシューからはじめよ' }, new Date('2026-12-08T09:00:00+09:00'));
    expect(t).not.toMatch(/\n\n\n/);
    expect(t.startsWith('2026年の一冊は『イシューからはじめよ』。')).toBe(true);
  });
  it('5 選は番号つきの書名とタグ', () => {
    const t = shareText('five', { titles: ['A', '', 'B'] });
    expect(t).toContain('#名刺代わりのビジネス書5選');
    expect(t).toContain('1. 『A』\n2. 『B』');
    expect(t).toContain('utm_campaign=five');
  });
  it('足りないときの文・ファイル名', () => {
    expect(missing('year', { title: '' })).toBe('書名を入れてください。');
    expect(missing('year', { title: 'x' })).toBe('');
    expect(missing('five', { titles: ['', ''] })).toBe('書名を 1 冊以上入れてください。');
    expect(fileName('five', new Date('2026-12-08T09:00:00+09:00'))).toBe('orime-5books-20261208.png');
  });
});
