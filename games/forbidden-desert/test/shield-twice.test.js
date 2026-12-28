import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { GEAR_CARDS } from '../public/js/data.js';

const players = [{ name: 'A' }, { name: 'B' }];

describe('日よけを2枚使う', () => {
    it('先に広げた日よけは、次の自分の手番まで残る', () => {
        const game = new Game(players, { seed: 5 });
        const [a, b] = GEAR_CARDS.map((k, i) => (k === 'shield' ? i : -1)).filter(i => i >= 0);
        game.players[0].gear = [a, b];
        const first = game.players[0].tile;
        expect(game.applyCommand(0, { type: 'gear', card: a })).toBe(true);
        game.players[0].tile = game.grid.find(id => id !== null && id !== first);
        expect(game.applyCommand(0, { type: 'gear', card: b })).toBe(true);
        expect(game.shielded(first)).toBe(true);
    });
});
