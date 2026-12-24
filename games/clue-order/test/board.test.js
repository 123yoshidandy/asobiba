import { test, expect } from 'vitest';
import { renderActions } from '../public/js/board.js';

test('自由に書いた言葉に数字があるときは、決められない理由を出す', () => {
    const view = { phase: 'clue', freeText: true, words: [] };
    expect(renderActions({ view, sel: { text: '3びき' }, hint: null, covered: false })).toContain('数字は使えません');
    expect(renderActions({ view, sel: {}, hint: null, covered: false })).toContain('言葉を選んでください');
});
