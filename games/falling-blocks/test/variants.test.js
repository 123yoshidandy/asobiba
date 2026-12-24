import { describe, it, expect } from 'vitest';
import { createSeededRandom } from 'netplay-kit/server/testing.js';
import { FADE_FRAMES, PENTA_COLS, SHOW_FRAMES, applyCommand, cellAlpha, createGame, replay, step, summary } from '../public/js/game.js';
import { CELLS, PENTAS } from '../public/js/pieces.js';
import adapter from '../public/js/race-adapter.js';
import { bestText, emptyStats, normalizeStats, recordGame } from '../public/js/stats.js';

const playCpu = (settings, seed, steps, level = 'normal') => {
    const game = adapter.create({ seed, settings });
    const random = createSeededRandom(seed);
    for (let i = 0; i < steps; i++) if (adapter.cpu.step(game, { level, random }) === false) break;
    return game;
};

describe('5マスのブロック', () => {
    it('18 種で、どの向きも 5 マス。盤は 12 列で、18 種が 1 つずつ出る', () => {
        expect(PENTAS).toHaveLength(18);
        for (const type of PENTAS) for (let rot = 0; rot < 4; rot++) expect(CELLS[type][rot]).toHaveLength(5);
        const game = createGame(1, 'marathon', { countdown: 0, penta: true });
        expect(game.board[0]).toHaveLength(PENTA_COLS);
        expect(new Set([game.piece.type, ...game.queue.slice(0, 17)]).size).toBe(18);
    });

    it('CPU の自動対局が最後まで進み、列が消え、記録から同じ局面になる', () => {
        for (const settings of [{ penta: true }, { penta: true, invisible: true }]) {
            const game = playCpu(settings, 3, 400, 'strong');
            expect(['over', 'done']).toContain(game.phase);
            expect(game.lines).toBeGreaterThan(5);
            const again = adapter.replay({ seed: 3, settings, log: adapter.logOf(game) });
            expect(again.board).toEqual(game.board);
            expect(again.score).toBe(game.score);
        }
    });
});

describe('見えないブロック', () => {
    it('固まって少したつと見えなくなり、終わると全部見える', () => {
        const game = createGame(2, 'marathon', { countdown: 0, invisible: true, queue: ['O'] });
        applyCommand(game, { type: 'hard' });
        const x = game.board[21].findIndex(Boolean);
        expect(cellAlpha(game, x, 21)).toBe(1);
        for (let i = 0; i < SHOW_FRAMES + FADE_FRAMES; i++) step(game);
        expect(cellAlpha(game, x, 21)).toBe(0);
        game.phase = 'over';
        expect(cellAlpha(game, x, 21)).toBe(1);
        expect(summary(game).invisible).toBe(true);
        expect(replay(2, 'marathon', game.log, { countdown: 0, invisible: true, queue: ['O'], maxFrames: game.frame }).lockedAt).toEqual(game.lockedAt);
    });
});

describe('遊び方ごとの記録', () => {
    it('ふつうの記録と混ざらない。読み直しても残る', () => {
        const stats = emptyStats();
        recordGame(stats, { mode: 'marathon', score: 500, lines: 3, penta: true });
        expect(stats.marathon.played).toBe(0);
        expect(bestText(stats, 'marathon', { penta: true })).toBe('最高 500 点（3 列）');
        expect(bestText(stats, 'marathon')).toBe('まだ遊んでいません');
        expect(bestText(stats, 'marathon', { invisible: true })).toBe('まだ遊んでいません');
        expect(normalizeStats(JSON.parse(JSON.stringify(stats)))).toEqual(stats);
        expect(normalizeStats({ marathon: { played: 1 } }).variants).toBeUndefined();
    });
});
