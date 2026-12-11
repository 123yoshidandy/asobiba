import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame, setup } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([[1], [2], [3], [4]])('全員がおすすめの手だけを選んでも、最後まで進む（シード %i）', (seed) => {
        const game = makeGame(seed, 2 + (seed % 3));
        for (let i = 0; i < 2000 && !game.isOver(); i++) {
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
        expect(suggest(game, (game.turn + 1) % 3)).toBe(null);
        expect(suggest(game, game.turn)).not.toBe(null);
    });

    it('31点にできるなら、その交換を勧める', () => {
        const game = makeGame(3);
        setup(game, { hands: [['AS', 'KS', '7H'], ['KD', 'QH', 'JC'], ['7C', '8C', '9D']], table: ['QS', '8H', '9H'] });
        expect(suggest(game, 0)).toEqual({ type: 'swap', hand: '7H', table: 'QS' });
    });

    it('選んだ強さに左右されない（同じ関数）', () => {
        const a = makeGame(8);
        const b = makeGame(8);
        expect(suggest(a, a.turn)).toEqual(suggest(b, b.turn));
    });
});
