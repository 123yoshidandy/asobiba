import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, setup } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([[1], [2], [3], [4]])('2人ともおすすめの手だけを選んでも、最後まで進む（シード %i）', (seed) => {
        const game = makeGame(seed, { target: 1500 });
        for (let i = 0; i < 6000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = state(game);
            const command = suggest(game, seat);
            expect(state(game)).toBe(before); // 求めるだけでは状態を変えない
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('操作する番でない人には出さない', () => {
        const game = makeGame(3);
        expect(suggest(game, 1)).toBe(null);
        expect(suggest(game, 0)).not.toBe(null);
    });

    it('組が出せる手札では、組を勧める。出せなければ、1枚捨てるのを勧める', () => {
        const game = makeGame(3);
        setup(game, { hands: [['KS0', 'KH0', 'KD0', 'AS0', 'AH0', 'AD0', '4S0', '9C0', 'QD0']] });
        expect(suggest(game, 0).type).toBe('meld');
        setup(game, { hands: [['KS0', '5H0', 'QD0', '7S0', '9H0', '4S0']] });
        expect(suggest(game, 0).type).toBe('discard');
    });
});
