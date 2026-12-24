import { test, expect } from 'vitest';
import { COOP_COLS, applyCoop, coopSummary, createCoop, stepCoop } from '../public/js/coop.js';
import { emptyStats, normalizeStats, recordGame, bestText } from '../public/js/stats.js';

const run = (game, frames) => {
    for (let i = 0; i < frames && (game.phase === 'play' || game.phase === 'countdown'); i++) stepCoop(game);
    return game;
};

test('広い盤に2つのブロックが左右に出て、重ならない', () => {
    const game = createCoop(1, 'marathon', { countdown: 0 });
    expect(game.board[0]).toHaveLength(COOP_COLS);
    const [a, b] = game.players.map(p => p.piece);
    expect(a.x).toBeLessThan(b.x);
    for (let i = 0; i < 20; i++) applyCoop(game, 0, { type: 'move', dir: 1 });
    expect(a.x).toBeLessThan(b.x);
});

test('相手の上に乗っただけでは固まらない', () => {
    const game = createCoop(1, 'marathon', { countdown: 0, queue: ['O', 'O'] });
    const [a, b] = game.players.map(p => p.piece);
    b.x = a.x;
    b.y = 20;
    applyCoop(game, 0, { type: 'hard' });
    expect(game.players[0].piece).toBe(a);
    expect(game.board.flat().some(Boolean)).toBe(false);
});

test('CPU どうしの自動対局が最後まで進み、列が消える。同じシードから同じ結果', () => {
    const play = () => run(createCoop(5, 'ultra', { countdown: 0, coop: 'cpu', bots: [true, true] }), 8000);
    const game = play();
    expect(['done', 'over']).toContain(game.phase);
    expect(game.lines).toBeGreaterThan(5);
    expect(play().board).toEqual(game.board);
});

test('協力の記録は、ふつうの記録と混ざらない', () => {
    const stats = emptyStats();
    recordGame(stats, { ...coopSummary(createCoop(1, 'marathon', { countdown: 0 })), score: 100, lines: 1 });
    expect(stats.marathon.played).toBe(0);
    expect(bestText(normalizeStats(stats), 'marathon', { coop: 'two' })).toBe('最高 100 点（1 列）');
});
