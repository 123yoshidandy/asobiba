import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { LEVELS, runCpuStep, chooseCommand, suggest } from '../public/js/cpu-player.js';

function wins(games, a, b) {
    let total = 0;
    for (let i = 0; i < games; i++) {
        const seat = i % 4;
        const players = Array.from({ length: 4 }, (_, s) => ({ name: `p${s}`, isCPU: true, cpuLevel: s === seat ? a : b }));
        const game = new Game(players, { seed: 500 + Math.floor(i / 4) });
        while (!game.isOver()) if (!runCpuStep(game)) throw new Error('CPU が進みません');
        if (game.winners.includes(seat)) total += 1 / game.winners.length;
    }
    return total / games;
}

describe('CPU', () => {
    it('強さは3段階', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
    });

    it('同じ局面では同じ手を選び、ヒントは出せる手を返す', () => {
        const game = new Game([{ name: 'a' }, { name: 'b', isCPU: true }, { name: 'c', isCPU: true }, { name: 'd', isCPU: true }], { seed: 9 });
        const seat = game.turn;
        expect(chooseCommand(game, seat, 'strong')).toEqual(chooseCommand(game, seat, 'strong'));
        expect(game.applyCommand(seat, suggest(game, seat))).toBe(true);
    });

    it('ふつうは、やさしいより勝つ', () => {
        expect(wins(40, 'normal', 'easy')).toBeGreaterThan(0.35);
    });

    it('つよいは、ふつうを相手に公平な割合を上回る', () => {
        expect(wins(12, 'strong', 'normal')).toBeGreaterThan(0.26);
    }, 60000);
});
