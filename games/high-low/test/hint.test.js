import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { makeGame, players } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 1], [2, 2], [3, 3]])('おすすめの手だけを打ち続けても、最後まで進む（%i人・シード %i）', (count, seed) => {
        const game = new Game(players(count), { seed });
        for (let i = 0; i < 2000 && !game.isOver(); i++) {
            const seat = game.turn;
            const before = state(game);
            const command = suggest(game, seat);
            expect(state(game)).toBe(before); // 求めるだけでは状態を変えない
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('今の番の人にだけ出す。ほかの人・終わったあとには出さない', () => {
        const game = makeGame(3, 2);
        expect(suggest(game, 0)).toMatchObject({ type: 'guess' });
        expect(suggest(game, 1)).toBe(null);
        for (let i = 0; i < 500 && !game.isOver(); i++) runCpuStep(game, game.turn, PROFILES.strong);
        expect(suggest(game, 0)).toBe(null);
    });

    it('選んだ CPU の強さには左右されない（残りの札を数えた選び方で決まる）', () => {
        const a = makeGame(5, 2);
        const b = makeGame(5, 2);
        b.options.cpuLevel = 'easy';
        expect(suggest(a, 0)).toEqual(suggest(b, 0));
    });
});
