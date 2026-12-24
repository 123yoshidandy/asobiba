import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

describe('ヒント（おすすめの手）', () => {
    it('全員がおすすめの手だけを選んでも、最後まで進む', () => {
        const game = makeGame(2);
        for (let i = 0; i < 1000 && !game.isOver(); i++) {
            const before = game.commands.length;
            const command = suggest(game, game.actors()[0]);
            expect(game.commands.length).toBe(before);
            expect(game.applyCommand(game.actors()[0], command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('操作する番でない人には出さない', () => {
        const game = makeGame(3);
        expect(suggest(game, (game.declarer + 1) % 4)).toBe(null);
        expect(suggest(game, game.declarer).type).toBe('contract');
    });
});
