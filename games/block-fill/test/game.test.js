import { describe, it, expect } from 'vitest';
import { SIZE, SHAPES, DIFFICULTIES, emptyBoard, createGame, applyCommand, canPlace, placeOn, playable, dealFor, restore } from '../public/js/game.js';
import { autoPlay } from './helpers.js';

const square = SHAPES.findIndex(s => s.cells.length === 9);

describe('ブロック詰めのルール', () => {
    it('盤の外と、埋まったマスには置けない。断った操作は状態を変えない', () => {
        const game = createGame(1);
        const before = JSON.stringify(game);
        expect(applyCommand(game, { type: 'place', slot: 0, row: 8, col: 0 })).toBe(false);
        expect(applyCommand(game, { type: 'place', slot: 5, row: 0, col: 0 })).toBe(false);
        expect(JSON.stringify(game)).toBe(before);
        expect(canPlace(emptyBoard(), square, 6, 0)).toBe(false);
    });

    it('埋まった行と列が同時に消える', () => {
        const board = emptyBoard();
        for (let i = 1; i < SIZE; i++) {
            board[i] = 1;
            board[i * SIZE] = 1;
        }
        const result = placeOn(board, 0, 0, 0);
        expect([result.rows, result.cols]).toEqual([[0], [0]]);
        expect(result.board.every(v => v === 0)).toBe(true);
    });

    it('置き切れない組は出さない', () => {
        const board = emptyBoard().map((_, i) => ((Math.floor(i / SIZE) + i) % 2 ? 1 : 0));
        expect(playable(board, [square, 0, 0])).toBe(false);
        for (let deal = 0; deal < 20; deal++) expect(playable(board, dealFor(3, deal, board, 'hard'))).toBe(true);
    });

    it('どの難しさでも、置けなくなるまで遊べる（手数の上限まで）', () => {
        for (const { id } of DIFFICULTIES) {
            const game = autoPlay(5, id, 200);
            expect(game.phase === 'over' || game.placed === 200).toBe(true);
        }
    });

    it('終わった局と壊れた保存は、続きにしない', () => {
        expect(restore(null)).toBeNull();
        expect(restore({ v: 1, seed: 1, difficulty: 'normal', log: [[0, 9, 9]] })).toBeNull();
    });
});
