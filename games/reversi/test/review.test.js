import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { reviewMoves, reviewView, rivalFlips, passedSeat } from '../public/js/review.js';

const newGame = (options = {}) => new Game([{ name: 'a' }, { name: 'b' }], options);
const step = (game) => game.applyCommand(game.turnSeat(), { type: 'move', sq: game.moves()[0] });

describe('手順の見直し', () => {
    it.each([{}, { size: 6 }, { holes: true, seed: 7 }])('最後の盤から逆にたどった盤が、打ったときの盤と同じ（%o）', (options) => {
        const game = newGame(options);
        const boards = [[...game.board]];
        while (!game.isOver()) {
            expect(reviewMoves(createGameView(game, 0))).toBe(null);
            step(game);
            boards.push([...game.board]);
        }
        const view = createGameView(game, 0);
        expect(reviewMoves(view)).toHaveLength(boards.length - 1);
        boards.forEach((board, i) => expect(reviewView(view, i).board, `${i}手目`).toEqual(board));
        expect(reviewView(view, null)).toBe(view);
        expect(game.board).toEqual(boards.at(-1));
    });
});

describe('相手が返した石とパス', () => {
    it('相手の手で返った石だけを、自分が打つまで示す', () => {
        const game = newGame();
        step(game);
        const flips = game.lastMove.flips;
        expect([...rivalFlips(createGameView(game, 1))]).toEqual(flips);
        expect(rivalFlips(createGameView(game, 0)).size).toBe(0);
    });

    it('パスした側は、次の手まで示す', () => {
        const view = { over: false, events: [{ type: 'move', seat: 0, flips: [] }, { type: 'pass', seat: 1 }] };
        expect(passedSeat(view)).toBe(1);
        expect(passedSeat({ ...view, events: [...view.events, { type: 'move', seat: 0, flips: [] }] })).toBe(null);
        expect(passedSeat({ ...view, over: true })).toBe(null);
    });
});
