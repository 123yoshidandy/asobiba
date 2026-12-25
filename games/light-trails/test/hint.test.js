import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';

describe('ヒント（おすすめの向き）', () => {
    it('全員がおすすめどおりに選んでも、最後まで進む', () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }], { seed: 4, wins: 1 });
        for (let i = 0; i < 2000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = JSON.stringify(game.persist());
            const command = suggest(game, seat);
            expect(JSON.stringify(game.persist())).toBe(before);
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('選び終えた人には出さない', () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }], { seed: 4 });
        game.applyCommand(0, suggest(game, 0));
        expect(suggest(game, 0)).toBe(null);
    });
});
