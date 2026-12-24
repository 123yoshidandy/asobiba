import { test, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';

test('おすすめの手だけで、最後まで進む', () => {
    const game = new Game([{ name: 'A' }, { name: 'B' }], { seed: 2 });
    for (let i = 0; i < 300 && !game.isOver(); i++) {
        const seat = game.actor();
        expect(game.applyCommand(seat, suggest(game, seat)), game.lastError).toBe(true);
    }
    expect(game.isOver()).toBe(true);
});
