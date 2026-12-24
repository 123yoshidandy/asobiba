import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}` }));

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 5], [2, 7]])('全員がおすすめの手だけを打っても、最後まで進む（シード %i・%i人）', (seed, count) => {
        const game = new Game(players(count), { seed });
        for (let i = 0; i < 600 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = game.commands.length;
            const command = suggest(game, seat);
            expect(game.commands.length).toBe(before);
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('打つ番でない席には出さない', () => {
        const game = new Game(players(5), { seed: 5 });
        expect(suggest(game, (game.leader + 1) % 5)).toBe(null);
    });
});
