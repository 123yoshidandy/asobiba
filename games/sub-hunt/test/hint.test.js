import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { versus } from './helpers.js';

describe('ヒント（おすすめの手）', () => {
    it('全員がおすすめの手だけを選んでも、最後まで進む', () => {
        const game = versus(2);
        for (let i = 0; i < 200 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            expect(game.applyCommand(seat, suggest(game, seat)), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('操作する番でない人には出さない', () => {
        const game = versus(3);
        expect(suggest(game, game.searcher)).toBe(null);
    });
});
