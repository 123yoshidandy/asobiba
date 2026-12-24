import { describe, it, expect } from 'vitest';
import { slide, createGame, applyCommand, replay, canMove, canFib, legalDirs } from '../public/js/game.js';
import { suggest } from '../public/js/hint.js';
import { tileClass } from '../public/js/art.js';
import { statsKey } from '../public/js/stats.js';
import adapter from '../public/js/race-adapter.js';

describe('フィボナッチ', () => {
    it('1と1、数列の隣どうしだけが足せる', () => {
        expect([canFib(1, 1), canFib(1, 2), canFib(3, 2), canFib(3, 3), canFib(2, 2), canFib(2, 5), canFib(1, 3)]).toEqual([true, true, true, false, false, false, false]);
        const board = [1, 1, 2, 3, 3, 3, 0, 0, 8, 5, 0, 0, 0, 0, 0, 0];
        const result = slide(board, 4, 'left', 'fib');
        expect(result.board.slice(0, 12)).toEqual([2, 5, 0, 0, 3, 3, 0, 0, 13, 0, 0, 0]);
        expect(result.gained).toBe(20);
        expect(canMove([3, 3, 3, 3], 2, 'fib')).toBe(false);
    });

    it('タイルは 1 と 2 が出て、記録から再現でき、ヒントで目標まで遊べる', () => {
        const game = createGame({ seed: 5, level: 'hard', variant: 'fib' });
        expect(game.board.filter(v => v > 0).every(v => v === 1 || v === 2)).toBe(true);
        expect(game.target).toBe(89);
        for (let i = 0; i < 80 && !game.over; i++) expect(applyCommand(game, { type: 'move', dir: suggest(game, { depth: 1 }).dir }).ok).toBe(true);
        expect(replay({ seed: 5, level: 'hard', variant: 'fib', commands: game.commands }).board).toEqual(game.board);
    });

    it('色と記録の鍵と対戦の設定', () => {
        expect(tileClass(5, 'fib')).toBe('tile lv4 d1');
        expect(statsKey('normal', 'fib')).toBe('fib-normal');
        const settings = adapter.settings.validate({ level: 'normal', minutes: 3, variant: 'fib' });
        const game = adapter.create({ seed: 2, settings });
        expect(adapter.cpu.step(game, { level: 'strong', random: () => 0.5 })).toBe(true);
        expect(adapter.replay({ seed: 2, settings, log: adapter.logOf(game) }).board).toEqual(game.board);
        expect(legalDirs(game.board, game.size, 'fib').length).toBeGreaterThan(0);
    });
});
