import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, replay, slide, canMove, canCombine, threeValue, nextValue, legalDirs } from '../public/js/game.js';
import { suggest } from '../public/js/hint.js';
import { emptyStats, normalizeStats, recordProgress, createRecorder } from '../public/js/stats.js';
import adapter from '../public/js/race-adapter.js';

const row = (cells) => slide([...cells, ...new Array(12).fill(0)], 4, 'left', 'three').board.slice(0, 4);

describe('3の倍数', () => {
    it('足せるのは 1 と 2、または 3 以上の同じ数', () => {
        expect([canCombine(1, 2), canCombine(2, 1), canCombine(3, 3), canCombine(6, 6)]).toEqual([true, true, true, true]);
        expect([canCombine(1, 1), canCombine(2, 2), canCombine(3, 6), canCombine(0, 3)]).toEqual([false, false, false, false]);
    });

    it('1回の操作で、動けるタイルは1マスだけ動く', () => {
        expect(row([0, 0, 0, 3])).toEqual([0, 0, 3, 0]);
        expect(row([1, 2, 3, 3])).toEqual([3, 3, 3, 0]);
        expect(row([3, 3, 3, 3])).toEqual([6, 3, 3, 0]);
        expect(row([6, 0, 1, 2])).toEqual([6, 1, 2, 0]);
        expect(row([1, 1, 2, 2])).toEqual([1, 3, 2, 0]);
        expect(row([1, 1, 1, 1])).toEqual([1, 1, 1, 1]);
    });

    it('新しいタイルは、見せた数で、動いた列のうしろの端に現れる', () => {
        const game = createGame({ seed: 7, variant: 'three' });
        expect(game.board.filter(Boolean)).toHaveLength(6);
        for (let n = 0; n < 30 && !game.over; n++) {
            const next = nextValue(game);
            const dir = legalDirs(game.board, 4, 'three')[0];
            const result = applyCommand(game, { type: 'move', dir });
            expect(result.spawn.value).toBe(next);
            const edge = { left: result.spawn.i % 4 === 3, right: result.spawn.i % 4 === 0, up: result.spawn.i >= 12, down: result.spawn.i < 4 };
            expect(edge[dir]).toBe(true);
        }
        const bag = Array.from({ length: 12 }, (_, n) => threeValue(7, n)).sort();
        expect(bag).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3]);
    });

    it('ヒントの手で最後まで進み、記録から同じ局面になる（1手戻すも）', () => {
        const game = createGame({ seed: 3, level: 'hard', variant: 'three' });
        for (let n = 0; n < 3000 && !game.over; n++) {
            if (n === 5) applyCommand(game, { type: 'undo' });
            expect(applyCommand(game, { type: 'move', dir: suggest(game, { depth: 1 }).dir }).ok).toBe(true);
        }
        expect(game.over).toBe(true);
        expect(canMove(game.board, 3, 'three')).toBe(false);
        const again = replay({ seed: 3, level: 'hard', variant: 'three', commands: game.commands });
        expect(again.board).toEqual(game.board);
        expect(again.score).toBe(game.score);
    });

    it('記録は 2048 と分ける。今までの保存・控え・部屋は 2048 として読む', () => {
        const stats = normalizeStats({ normal: { played: 1, won: 1, bestScore: 100, bestTile: 64 } });
        recordProgress(stats, 'normal', { score: 999, tile: 96, variant: 'three' });
        expect(stats.normal.bestScore).toBe(100);
        expect(stats['three-normal'].bestScore).toBe(999);
        expect(createGame({ seed: 1 }).variant).toBe('classic');

        const saved = { pending: { seed: 4, level: 'normal' } };
        const reports = [];
        createRecorder({ stats: emptyStats(), load: (k) => saved[k], save: (k, v) => { saved[k] = v; }, report: (r) => reports.push(r) }).settle();
        expect(reports).toEqual([{ seed: 4, level: 'normal', won: false }]);

        expect(adapter.create({ seed: 2, settings: { level: 'normal', minutes: 3 } }).variant).toBe('classic');
        const settings = { level: 'normal', minutes: 3, variant: 'three' };
        const game = adapter.create({ seed: 2, settings });
        for (let n = 0; n < 40; n++) adapter.cpu.step(game, { level: 'normal', random: () => 0.9 });
        expect(adapter.replay({ seed: 2, settings, log: adapter.logOf(game) }).board).toEqual(game.board);
    });
});
