import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

describe('ヒント（おすすめの手）', () => {
    it('全員がおすすめの手だけを選んでも、最後まで進む。状態は変えない', () => {
        const game = makeGame(2, { treasures: 'short' });
        for (let i = 0; i < 1000 && !game.isOver(); i++) {
            const before = game.commands.length;
            const command = suggest(game, game.turn);
            expect(game.commands.length).toBe(before);
            expect(game.applyCommand(game.turn, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('番でない人には出さない', () => {
        const game = makeGame(3);
        expect(suggest(game, (game.turn + 1) % 2)).toBe(null);
    });
});
