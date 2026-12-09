import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, setup } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([[1], [2], [3], [4]])('2人ともおすすめの手だけを選んでも、最後まで進む（シード %i）', (seed) => {
        const game = makeGame(seed, { target: 50 });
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

    it('ノックできる手札では、ノックを勧める', () => {
        const game = makeGame(3);
        setup(game, { hands: [['3S', '4S', '5S', '7H', '7D', '7C', '9C', 'TC', 'JC', 'QC', 'KD']] });
        expect(suggest(game, 0)).toEqual({ type: 'knock', card: 'KD' });
    });

    it('捨てるなら、デッドウッドの大きい札を勧める', () => {
        const game = makeGame(3);
        setup(game, { hands: [['3S', '4S', '5S', '7H', '7D', '7C', 'KC', '9H', '2D', '5D', 'AS']] });
        expect(suggest(game, 0)).toEqual({ type: 'discard', card: 'KC' });
    });
});
