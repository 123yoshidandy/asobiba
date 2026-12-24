import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { morrisOf } from '../public/js/rules.js';
import definition from '../server/src/game-definition.js';
import { players, place } from './helpers.js';

describe('駒の数', () => {
    it('6 は16点・8本のミルで、飛べない。12 は斜めもミル', () => {
        expect(morrisOf(6).points.length).toBe(16);
        expect(morrisOf(6).mills.length).toBe(8);
        expect(morrisOf(6).flying).toBe(false);
        const game = new Game(players([false, false]), { men: 12 });
        ['a7', 'a1', 'b6', 'g1', 'c5'].forEach((name, i) => place(game, i % 2, name));
        expect(game.step()).toBe('remove');
    });

    it('6 では、真ん中の正方形の点に置けない', () => {
        const game = new Game(players([false, false]), { men: 6 });
        expect(place(game, 0, 'b6')).toBe(false);
        expect(game.hand).toEqual([6, 6]);
    });

    for (const men of [6, 12]) {
        it(`CPU の3つの強さで最後まで進み、記録から同じ状態になる（${men}）`, () => {
            const game = new Game(players([true, true]), { men });
            const levels = ['easy', 'normal', 'strong'];
            let n = 0;
            while (!game.isOver() && n < 600) {
                game.players[game.current].cpuLevel = levels[n++ % 3];
                expect(runCpuStep(game)).toBe(true);
            }
            expect(game.isOver()).toBe(true);
            const { players: list, options, commands } = game.persist();
            expect(Game.replay(list, options, commands).board).toEqual(game.board);
        });
    }

    it('部屋の設定がないときは 9', () => {
        const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings, firstSeat: 0 });
        expect(createGameView(create(undefined), 0).men).toBeUndefined();
        expect(create({ men: '6' }).hand).toEqual([6, 6]);
    });
});
