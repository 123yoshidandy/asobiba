import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([1, 2])('両方がおすすめの手だけを選んでも、最後まで進む（シード %i）', (seed) => {
        const game = makeGame(seed, { deals: 2 });
        for (let i = 0; i < 3000 && !game.isOver(); i++) {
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
        const seat = game.actors()[0];
        expect(suggest(game, 1 - seat)).toBe(null);
        expect(suggest(game, seat)).toBeTruthy();
    });

    it('交換のヒントは、エルダーなら1枚以上', () => {
        const game = makeGame(3);
        const command = suggest(game, game.elder);
        expect(command.type).toBe('exchange');
        expect(command.cards.length).toBeGreaterThanOrEqual(1);
        expect(command.cards.length).toBeLessThanOrEqual(5);
    });
});
