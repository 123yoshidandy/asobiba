import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';

describe('ヒント', () => {
    it('番の人だけに出し、おすすめの手だけで最後まで進む', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }, { name: 'c' }], { seed: 11 });
        for (let i = 0; i < 20000 && !game.isOver(); i++) {
            const seat = game.actor();
            expect(suggest(game, (seat + 1) % 3)).toBeNull();
            expect(game.applyCommand(seat, suggest(game, seat))).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });
});
