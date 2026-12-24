import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, frontier, walked, replay, undo, variantKey, LEVEL_IDS, PATH_MINES } from '../public/js/game.js';
import { suggest } from '../public/js/hint.js';
import { emptyStats, recordGame, normalizeStats, statsRow } from '../public/js/stats.js';
import adapter from '../public/js/race-adapter.js';
import { createRandom } from '../public/js/random.js';

// ヒントのとおりに開けて、最後まで進む
const solve = (game) => {
    while (game.status === 'playing') {
        const hint = suggest(game);
        if (hint.kind !== 'safe') break;
        expect(applyCommand(game, { type: 'open', i: hint.cell }).ok).toBe(true);
    }
    return game;
};

describe('道をたどる盤', () => {
    it('どの難しさも、当てずっぽうなしで右下まで進める', () => {
        for (const level of LEVEL_IDS) {
            const game = createGame({ seed: 3, level, path: true });
            const goal = game.cols * game.rows - 1;
            expect(game.mines.filter(Boolean).length).toBe(PATH_MINES[level]);
            expect([game.opened[0], game.opened[goal], walked(game)[goal]]).toEqual([1, 1, 0]);
            expect(solve(game).status).toBe('won');
            expect(walked(game)[goal]).toBe(1);
        }
    });

    it('道のとなりだけを開けられ、戻しても同じ盤', () => {
        const game = createGame({ seed: 5, path: true });
        const next = frontier(game);
        const far = game.opened.findIndex((open, i) => !open && !next.has(i));
        expect(applyCommand(game, { type: 'open', i: far }).ok).toBe(false);
        const safe = [...next].find(i => !game.mines[i]);
        expect(applyCommand(game, { type: 'open', i: safe }).ok).toBe(true);
        expect(undo(game).opened).toEqual(createGame({ seed: 5, path: true }).opened);
        expect(replay({ seed: 5, path: true, commands: game.commands }).opened).toEqual(game.opened);
    });

    it('記録と部屋の設定は、ほかの盤と分ける', () => {
        const stats = emptyStats();
        recordGame(stats, 'beginner', { won: true, ms: 1000, variant: variantKey({ path: true }) });
        expect(statsRow(normalizeStats(stats), 'beginner', 'path').bestMs).toBe(1000);
        expect(statsRow(stats, 'beginner').played).toBe(0);
        const settings = { level: 'beginner', minutes: 3, path: 'on' };
        expect(adapter.create({ seed: 9, settings }).path).toBe(true);
        expect(adapter.create({ seed: 9, settings: { level: 'beginner', minutes: 3 } }).path).toBe(false);
        expect(() => adapter.settings.validate({ ...settings, hex: 'on' })).toThrow();
    });

    it('CPU は道のとなりを開けて、終わりまで進む', () => {
        const game = adapter.create({ seed: 9, settings: { level: 'beginner', minutes: 3, path: 'on' } });
        const random = createRandom(1);
        while (game.status === 'playing') expect(adapter.cpu.step(game, { level: 'strong', random })).toBe(true);
        expect(['won', 'lost']).toContain(game.status);
    });
});
