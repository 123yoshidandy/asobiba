import { describe, expect, it } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { MAX_MOVE_TURNS } from '../public/js/game.js';
import { newGame, setPosition, move } from './helpers.js';

describe('引き分けが近いことを知らせる値', () => {
    it('同じ局面の回数と、打ち切りまでの残りの番をビューに入れる', () => {
        const game = setPosition(newGame([false, false]), { a1: 1, c1: 1, e1: 1, a3: 1, a5: 2, c5: 2, e5: 2, e3: 2 });
        const first = game.current;
        const second = 1 - first;
        const [mine, theirs] = game.seatColor(first) === 1 ? [['a1', 'a2'], ['a5', 'a4']] : [['a5', 'a4'], ['a1', 'a2']];
        const roundTrip = () => {
            expect(move(game, first, mine[0], mine[1])).toBe(true);
            expect(move(game, second, theirs[0], theirs[1])).toBe(true);
            expect(move(game, first, mine[1], mine[0])).toBe(true);
            expect(move(game, second, theirs[1], theirs[0])).toBe(true);
        };
        roundTrip();
        expect(createGameView(game, first).repeat).toBeLessThan(2);
        expect(move(game, first, mine[0], mine[1])).toBe(true);
        expect(createGameView(game, second).repeat).toBe(2);
        expect(createGameView(game, second).movesLeft).toBe(MAX_MOVE_TURNS - 5);
    });
});
