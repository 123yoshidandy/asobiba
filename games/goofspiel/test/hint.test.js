import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, players, bid } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([[2, 1], [3, 2], [4, 3]])('おすすめの札だけを出し続けても、最後まで進む（%i人・シード %i）', (count, seed) => {
        const game = new Game(players(count), { seed });
        for (let i = 0; i < 200 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = state(game);
            const command = suggest(game, seat);
            expect(state(game)).toBe(before); // 求めるだけでは状態を変えない
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('まだ出していない人にだけ出す。出し終えた人・終わったあとには出さない', () => {
        const game = makeGame(3, 2);
        expect(suggest(game, 0)).toMatchObject({ type: 'bid' });
        bid(game, 0, suggest(game, 0).card);
        expect(suggest(game, 0)).toBe(null);
        expect(suggest(game, 1)).toMatchObject({ type: 'bid' });
        for (let i = 0; i < 100 && !game.isOver(); i++) runCpuStep(game, game.actors()[0], PROFILES.strong);
        expect(suggest(game, 0)).toBe(null);
        expect(cpuActors(game)).toEqual([]);
    });

    it('選んだ CPU の強さには左右されない', () => {
        const a = makeGame(5, 2);
        const b = makeGame(5, 2);
        b.options.cpuLevel = 'easy';
        expect(suggest(a, 0)).toEqual(suggest(b, 0));
    });

    it('ほかの人が伏せた札を見て決めない（ほかの人の札が違っても、同じ答え）', () => {
        const a = makeGame(8, 3);
        const b = makeGame(8, 3);
        bid(a, 1, 13);
        bid(b, 1, 2);
        expect(suggest(a, 0)).toEqual(suggest(b, 0));
    });
});
