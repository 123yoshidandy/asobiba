import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { chooseCpuCommand, runCpuStep, bestPlacement } from '../public/js/cpu-player.js';
import { runLeveledCpuStep } from '../public/js/cpu-level.js';
import { chooseStrongCommand } from '../public/js/strong-player.js';

const CPUS = (count) => Array.from({ length: count }, (_, i) => ({ name: `CPU${i + 1}`, isCPU: true }));

describe('CPU', () => {
    it.each([2, 3, 4])('%i人のCPUだけで、最後まで進む', (count) => {
        for (let seed = 1; seed <= 20; seed++) {
            const game = new Game(CPUS(count), { seed });
            let steps = 0;
            while (game.phase === 'play' && steps < 1000) {
                expect(runCpuStep(game)).toBe(true);
                steps++;
            }
            expect(game.phase).toBe('end');
            expect(game.result.winnerIds.length).toBeGreaterThan(0);
        }
    });

    it('庭が埋まる手があれば選ぶ', () => {
        const game = new Game(CPUS(2), { seed: 1 });
        game.currentPlayerIndex = 0;
        game.players[0].garden = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, null]];
        game.table = [3, 19];
        expect(chooseCpuCommand(game)).toEqual({ type: 'take', index: 1 });
        game.applyCommand(0, { type: 'take', index: 1 });
        expect(chooseCpuCommand(game)).toEqual({ type: 'place', row: 3, col: 3 });
    });

    it('置けないタイルを引いたら場に出す', () => {
        const game = new Game(CPUS(2), { seed: 1 });
        game.currentPlayerIndex = 0;
        // 3 は同じ3との入れ替えか、目安から遠ざかる入れ替えしかできず、庭が良くならない
        game.players[0].garden = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, null]];
        game.holding = { number: 3, from: 'pool' };
        expect(bestPlacement(game.players[0].garden, 3).gain).toBeLessThan(0.5);
        expect(chooseCpuCommand(game)).toEqual({ type: 'discard' });
    });

    it.each([2, 4])('%i人：つよい CPU だけで、最後まで進む', (count) => {
        const game = new Game(CPUS(count), { seed: count });
        for (let steps = 0; steps < 1000 && game.phase === 'play'; steps++) {
            expect(runLeveledCpuStep(game, 'strong'), game.lastError).toBe(true);
        }
        expect(game.phase).toBe('end');
    });

    it('つよい CPU は、山札の並びを見ない', () => {
        const game = new Game(CPUS(3), { seed: 9 });
        for (let steps = 0; steps < 30 && game.phase === 'play'; steps++) {
            const command = chooseStrongCommand(game);
            const order = game.pool.slice();
            game.pool.reverse();
            expect(chooseStrongCommand(game)).toEqual(command);
            game.pool = order;
            expect(game.applyCommand(game.currentPlayerIndex, command)).toBe(true);
        }
    });

    it('つよい CPU は、場から取ったタイルを同じ数字の上にしか置けなくても、置いて進める', () => {
        // 人が場から取ったまま部屋を抜けて、CPU が代わりに打つときに起きる
        const game = new Game(CPUS(2), { seed: 1 });
        game.currentPlayerIndex = 0;
        game.players[0].garden = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, null]];
        game.holding = { number: 1, from: 'table' };
        expect(chooseStrongCommand(game)).toEqual({ type: 'place', row: 0, col: 0 });
        expect(runLeveledCpuStep(game, 'strong'), game.lastError).toBe(true);
    });

    it('つよい CPU は、庭が埋まる手があれば選ぶ', () => {
        const game = new Game(CPUS(2), { seed: 1 });
        game.currentPlayerIndex = 0;
        game.players[0].garden = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, null]];
        game.table = [3, 19];
        expect(chooseStrongCommand(game)).toEqual({ type: 'take', index: 1 });
        game.applyCommand(0, { type: 'take', index: 1 });
        expect(chooseStrongCommand(game)).toEqual({ type: 'place', row: 3, col: 3 });
    });
});
