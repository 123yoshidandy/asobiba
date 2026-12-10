import { describe, it, expect } from 'vitest';
import { SPECIAL, applyMove, boardFromRows, createGame, findMoves, suggest, swapPlan } from '../public/js/game.js';

const fill = (rows) => {
    const board = boardFromRows(rows);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (!board[y][x]) board[y][x] = { c: 1 + ((x + 2 * y) % 5), s: 0 };
    return board;
};

describe('ヒント（suggest）', () => {
    it('動かせる手を返し、その手は実際に消える', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const game = createGame({ seed });
            const move = suggest(game);
            expect(move).not.toBeNull();
            expect(swapPlan(game.board, move.x1, move.y1, move.x2, move.y2)).not.toBeNull();
            expect(applyMove(game, move).ok).toBe(true);
        }
    });

    it('ゲームの状態を変えない（乱数も使わない）：ヒントを出しても出さなくても、同じ展開になる', () => {
        const a = createGame({ seed: 14 });
        const b = createGame({ seed: 14 });
        for (let i = 0; i < 15; i++) {
            suggest(a);
            suggest(a);
            const move = findMoves(a.board)[i % findMoves(a.board).length];
            applyMove(a, move);
            applyMove(b, move);
        }
        expect(JSON.stringify(a.board)).toBe(JSON.stringify(b.board));
        expect(a.score).toBe(b.score);
    });

    it('3 つより、5 つ並ぶ（レインボーができる）手を選ぶ', () => {
        const game = createGame({ seed: 1 });
        game.board = fill(['........', '........', '........', '........', '........', '00.00.00', '..0.....', '........']);
        // (2,5)(2,6) の入れ替えで 5 つ並ぶ。右の 0 0 は 2 つだけ
        expect(suggest(game)).toEqual({ x1: 2, y1: 5, x2: 2, y2: 6 });
    });

    it('レインボーが盤にあれば、それを動かす手を選ぶ（点が低くても）', () => {
        const game = createGame({ seed: 1 });
        game.board = fill(['........', '........', '........', '........', '........', '........', '........', '*.......']);
        const move = suggest(game);
        expect(move).not.toBeNull();
        expect(game.board[move.y1][move.x1].s === SPECIAL.RAINBOW || game.board[move.y2][move.x2].s === SPECIAL.RAINBOW).toBe(true);
    });

    it('終わったゲームには、手を返さない', () => {
        const game = createGame({ seed: 2 });
        game.over = true;
        expect(suggest(game)).toBeNull();
    });
});
