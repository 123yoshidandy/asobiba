import { describe, it, expect } from 'vitest';
import Game, { initialPiles } from '../public/js/game.js';
import { isWinning, winningMoves, totalStones } from '../public/js/nim-math.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

const players = [{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }];

describe('奇数で勝ち', () => {
    it('石の総数は奇数になる', () => {
        for (let seed = 1; seed <= 30; seed++) {
            for (const layout of ['standard', 'random']) {
                for (const piles of [3, 4, 5]) expect(totalStones(initialPiles({ piles, layout, maxStones: 5, rule: 'odd' }, seed)) % 2).toBe(1);
            }
        }
    });

    it('最後の1個を取る人でなく、取った数が奇数の人が勝つ。記録から再現できる', () => {
        const game = new Game(players, { seed: 1, rule: 'odd' });    // 3・4・6
        [[0, 3], [1, 4], [2, 6]].forEach(([pile, count], i) => expect(game.applyCommand(i % 2, { type: 'take', pile, count })).toBe(true));
        expect(game.players.map(p => p.taken)).toEqual([9, 4]);
        expect(game.winners).toEqual([0]);
        expect(Game.replay(game.players, game.persist().options, game.commands).winners).toEqual([0]);
    });

    it('勝てる局面の「つよい」どうしは、先手が勝つ', () => {
        const game = new Game(players, { seed: 1, rule: 'odd', piles: 4, limit: 3 });
        const first = isWinning(game.piles, { odd: true, parity: 0, limit: 3 });
        expect(winningMoves(game.piles, { odd: true, parity: 0, limit: 3 }).length > 0).toBe(first);
        while (!game.isOver()) expect(runCpuStep(game, game.turn, PROFILES.strong)).toBe(true);
        expect(game.winners).toEqual([first ? 0 : 1]);
    });
});
