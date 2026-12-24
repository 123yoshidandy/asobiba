import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: false }));

describe('ヒント（おすすめの手）', () => {
    it.each([[1, 2], [2, 4]])('全員がおすすめの手だけを打っても、最後まで進む（シード %i・%i人）', (seed, count) => {
        const game = new Game(players(count), { seed });
        for (let i = 0; i < 2000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const before = JSON.stringify(game.commands);
            const command = suggest(game, seat);
            expect(JSON.stringify(game.commands)).toBe(before);
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('打つ番でない席には出さない', () => {
        const game = new Game(players(3), { seed: 5 });
        const idle = [0, 1, 2].find(seat => !game.actors().includes(seat));
        if (idle !== undefined) expect(suggest(game, idle)).toBe(null);
        expect(suggest(game, game.actors()[0])).toBeTruthy();
    });
});
