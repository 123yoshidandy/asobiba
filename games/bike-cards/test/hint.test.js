import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';

describe('ヒント（おすすめの手）', () => {
    it('全員がおすすめの手だけを打っても、最後まで進む', () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }], { seed: 1, course: 'plain' });
        for (let i = 0; i < 200 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = game.commands.length;
            const command = suggest(game, seat);
            expect(game.commands.length).toBe(before);
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('決めたあとの席には出さない', () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }], { seed: 5 });
        game.applyCommand(0, suggest(game, 0));
        expect(suggest(game, 0)).toBe(null);
    });
});
