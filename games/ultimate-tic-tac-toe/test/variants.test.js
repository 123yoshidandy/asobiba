import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { squareOf, weightedBoards } from '../public/js/rules.js';
import { players, newGame, playSquares } from './helpers.js';

describe('取った盤にも置ける', () => {
    it('取った小盤に送られたら、そこにも置けて、持ち主は変わらない', () => {
        const game = newGame([false, false], { rule: 'open' });
        game.cells[squareOf(0, 0)] = game.cells[squareOf(0, 1)] = game.cells[squareOf(0, 2)] = 1;
        game.owners[0] = 1;
        playSquares(game, [squareOf(1, 0)]);
        expect(game.forced).toBe(-1);
        expect(game.moves()).toContain(squareOf(0, 5));
        expect(game.moves()).toContain(squareOf(4, 4));
        expect(game.applyCommand(game.current, { type: 'place', sq: squareOf(0, 5) })).toBe(true);
        expect(game.owners[0]).toBe(1);
    });
});

describe('真ん中は2枚分', () => {
    it('数えるときは、真ん中が2枚', () => {
        expect(weightedBoards([0, 0, 0, 0, 1, 2, 0, 0, 0])).toEqual({ 1: 2, 2: 1 });
    });
});

for (const rule of ['open', 'heavy']) {
    describe(`${rule} の対局`, () => {
        it('CPU の3つの強さで最後まで進み、記録から同じ状態になる', () => {
            const game = new Game(players([true, true]), { rule });
            const levels = ['easy', 'normal', 'strong'];
            let n = 0;
            while (!game.isOver() && n < 100) {
                game.players[game.current].cpuLevel = levels[n++ % 3];
                expect(runCpuStep(game)).toBe(true);
            }
            expect(game.isOver()).toBe(true);
            const { players: list, options, commands } = game.persist();
            expect(Game.replay(list, options, commands).owners).toEqual(game.owners);
        });
    });
}

describe('部屋の設定', () => {
    it('ないときは、ふつう', () => {
        const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings, firstSeat: 0 });
        expect(createGameView(create(undefined), 0).rule).toBeUndefined();
        expect(createGameView(create({ rule: 'open' }), 0).rule).toBe('open');
    });
});
