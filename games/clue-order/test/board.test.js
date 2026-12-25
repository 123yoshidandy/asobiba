import { test, expect } from 'vitest';
import { info, renderActions } from '../public/js/board.js';

test('自由に書いた言葉に数字があるときは、決められない理由を出す', () => {
    const view = { phase: 'clue', freeText: true, words: [] };
    expect(renderActions({ view, sel: { text: '3びき' }, hint: null, covered: false })).toContain('数字は使えません');
    expect(renderActions({ view, sel: {}, hint: null, covered: false })).toContain('言葉を選んでください');
});

test('次のお題へのボタンは、決めるボタンの二度押しを受け付けない印を持つ', () => {
    const html = renderActions({ view: { phase: 'reveal' }, sel: {}, hint: null, covered: false });
    expect(html).toContain('data-result-guard');
});

test('上の帯は、狭い幅で切れない短さで題とライフを出す', () => {
    expect(info({ round: 2, rounds: 5, lives: 3, maxLives: 3 })).toBe('2/5題 ♥3');
});
