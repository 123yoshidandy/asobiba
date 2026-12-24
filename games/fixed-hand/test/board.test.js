import { test, expect } from 'vitest';
import { hintSelection, onTap, renderActions, renderTable } from '../public/js/board.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';

const makeView = () => createGameView(new Game([{ name: 'a' }, { name: 'b' }, { name: 'c' }], { seed: 1 }), 0);

test('ヒントが「取る」のときも、「やめる」で出し方の選びに戻れる', () => {
    const view = { ...makeView(), phase: 'play', table: [1], actors: [0] };
    const hint = { type: 'scout', end: 'left', at: 0, flip: false, both: false };
    const sel = hintSelection(hint);
    expect(renderActions({ view, sel, hint })).toContain('やめる');
    onTap({ dataset: { tap: 'cancel' } }, { view, sel });
    expect(renderActions({ view, sel, hint })).not.toContain('やめる');
});

test('終わったあとの盤には、最後の回の点の内訳が出る', () => {
    const view = {
        ...makeView(), phase: 'end',
        lastRound: { round: 3, reason: 'empty', seat: 0, rows: [0, 1, 2].map(() => ({ captured: 2, chips: 1, left: 0, score: 3 })) }
    };
    const html = renderTable({ view, can: false, sel: {}, hint: null, who: (seat) => `席${seat}` });
    expect(html).toContain('第3回の点');
});
