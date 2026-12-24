import { describe, it, expect } from 'vitest';
import Game, { COURSES, moveOf, slipstream, exhausted, resolve } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: true }));
const riders = (...list) => list.map(([pos, lane = 0], i) => ({ seat: i, type: 'r', pos, lane }));
const autoPlay = (game, level = 'normal') => {
    for (let i = 0; i < 1000 && !game.isOver(); i++) expect(runCpuStep(game, game.actors()[0], level), game.lastError).toBe(true);
    return game;
};

describe('坂と追い風', () => {
    it('上り坂では5まで。手前からは、坂の前で止まるか5進む', () => {
        expect(moveOf('uuuuuuuuuuuu', 0, 9)).toBe(5);
        expect(moveOf('fffffffuuuuuuu', 0, 9)).toBe(6);
        expect(moveOf('fffuuuuuuuuuuu', 0, 9)).toBe(5);
        expect(moveOf('ffffffffffff', 0, 9)).toBe(9);
        expect(moveOf('ddddddffffff', 0, 2)).toBe(5);
        expect(moveOf('ddddddffffff', 0, 'x')).toBe(5);
    });

    it('1マスには2台まで', () => {
        const list = riders([5, 0], [5, 1], [3, 0]);
        resolve('f'.repeat(20), list, [3, 3, 5]);
        expect(list[2].pos).toBe(7);
    });

    it('1マス空きなら後ろの集団が進み、くり返す。上り坂では使えない', () => {
        const list = riders([0], [2], [4]);
        slipstream('f'.repeat(10), list);
        expect(list.map(r => r.pos)).toEqual([2, 3, 4]);
        expect(exhausted(list).map(r => r.pos)).toEqual([4]);
        const hill = riders([0], [2]);
        slipstream('ffuuuu', hill);
        expect(hill.map(r => r.pos)).toEqual([0, 2]);
    });
});

describe('進行', () => {
    it.each(Object.keys(COURSES))('コース %s で、CPU だけのレースが終わる', (course) => {
        const game = autoPlay(new Game(players(4), { seed: 3, course }));
        expect(game.isOver()).toBe(true);
        expect(game.winners.length).toBe(1);
    });

    it('ほかの人の手札と、そろう前の札は、ビューに入らない', () => {
        const game = new Game(players(3), { seed: 1 });
        game.applyCommand(0, { type: 'play', r: game.hands[0].r[0], s: game.hands[0].s[0] });
        const view = createGameView(game, 1);
        expect(view.chosen).toBe(null);
        expect(view.done).toEqual([true, false, false]);
        expect(view.hand).toEqual(game.hands[1]);
        expect(view.lastRound).toBe(null);
        expect(JSON.stringify(view)).not.toContain('seed');
        expect(createGameView(game, null).hand).toBe(null);
    });

    it('記録からの再現', () => {
        const game = autoPlay(new Game(players(2), { seed: 9, course: 'pass' }), 'strong');
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(again.riders).toEqual(game.riders);
        expect(again.winners).toEqual(game.winners);
    });
});
