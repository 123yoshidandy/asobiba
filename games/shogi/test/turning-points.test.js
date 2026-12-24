import { describe, it, expect } from 'vitest';
import { judgeAt, turningInfo } from '../public/js/turning-judge.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { Position, FU, KI, OU, pieceOf, sqOf, makeDrop } from '../public/js/rules.js';

describe('分かれ目', () => {
    it('頭金の1手詰めを逃した手は、勝ちを逃した手になる。結果は毎回同じ', () => {
        const board = new Array(81).fill(0);
        board[sqOf(5, 1)] = pieceOf(1, OU);
        board[sqOf(5, 3)] = pieceOf(0, FU);
        board[sqOf(5, 9)] = pieceOf(0, OU);
        const hands = [new Array(8).fill(0), new Array(8).fill(0)];
        hands[0][KI] = 1;
        const lastMove = { from: sqOf(5, 9), to: sqOf(4, 9), drop: null, promote: false };
        const info = turningInfo({ board, hands, current: 0, variant: 'standard', upper: null, ply: 0 }, { lastMove });
        const result = judgeAt(info);
        expect(result).toMatchObject({ seat: 0, from: null, to: sqOf(5, 2) });
        expect(result.bestScore).toBeGreaterThan(50000);
        expect(result.score).toBeLessThan(50000);
        expect(judgeAt(info)).toEqual(result);
        const position = new Position();
        position.board = board;
        position.hands = hands;
        position.refresh();
        expect(position.legalMoves()).toContain(makeDrop(KI, sqOf(5, 2)));
    });

    it('どの盤でも、指した手を点にできる', () => {
        for (const options of [{}, { variant: 'mini' }, { variant: 'five' }, { variant: 'kyoto' }, { fog: true }, { annan: true }]) {
            const game = new Game([{ name: 'a' }, { name: 'b' }], options);
            const before = createGameView(game, null, { reveal: true });
            const move = game.legalMoves()[0];
            const command = { type: 'move', from: move & 127, to: (move >> 7) & 127, promote: false };
            expect(game.applyCommand(game.current, command)).toBe(true);
            const after = createGameView(game, null, { reveal: true });
            expect(judgeAt(turningInfo(before, after))).toMatchObject({ seat: 0 });
        }
    });
});
