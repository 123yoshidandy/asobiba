import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView, keepStacks } from '../public/js/game-view.js';

const players = Array.from({ length: 3 }, (_, i) => ({ name: `P${i}`, isCPU: i > 0 }));

describe('結果を見せる間に残す山', () => {
    it('ほかの人の山は、めくられた札だけ', () => {
        const game = new Game(players, { seed: 1 });
        for (const p of game.players) game.applyCommand(p.id, { type: 'place', disc: 'F' });
        const first = game.current;
        game.applyCommand(first, { type: 'challenge', bid: 1 });
        while (game.phase === 'bid') game.applyCommand(game.current, { type: 'pass' });
        const viewer = (first + 1) % 3;
        const prev = createGameView(game, viewer);
        game.applyCommand(first, { type: 'flip', target: first });
        const view = createGameView(game, viewer, { since: prev.eventSeq });
        const kept = keepStacks(prev, view, view.events);
        expect(kept.players[first]).toEqual({ stackCount: 1, revealed: ['F'] });
        expect(kept.players[(first + 2) % 3]).toEqual({ stackCount: 1, revealed: [] });
        expect(kept.myStack).toEqual(['F']);
    });

    it('決着していない手では残さない', () => {
        const game = new Game(players, { seed: 1 });
        const view = createGameView(game, 0);
        expect(keepStacks(view, view, view.events)).toBeNull();
    });
});
