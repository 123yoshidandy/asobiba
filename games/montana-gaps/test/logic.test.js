import { describe, it, expect } from 'vitest';
import gaps from '../public/js/puzzles/montana-gaps/index.js';
import DEALS from '../public/js/puzzles/montana-gaps/deals.js';
import { GAP, canMove, redealCells, prefixOf, autoMoves, playedState, applyMove, isDone } from '../public/js/puzzles/montana-gaps/logic.js';

// 2段・2〜5 の小さな盤（1〜4 が ♠、14〜17 が ♥）
const small = (cells) => ({ ranks: 5, cells });

describe('すき間の決まり', () => {
    const cells = [14, GAP, 3, 2, 4, GAP, 16, 15, 1, 17];

    it('左どなりと同じマークの、1つ大きい札だけが入る', () => {
        expect(canMove(5, cells, 7, 1)).toBe(true);  // ♥2 の後ろに ♥3
        expect(canMove(5, cells, 3, 1)).toBe(false); // ♠3 ではない
    });

    it('先頭のすき間には、どの 2 でも入り、ほかの札は入らない', () => {
        expect(canMove(5, cells, 8, 5)).toBe(true);
        expect(canMove(5, cells, 7, 5)).toBe(false);
    });

    it('いちばん大きい札と、すき間の後ろには何も入らない', () => {
        const dead = [1, 2, 3, 4, GAP, GAP, GAP, 14, 15, 16];
        for (let from = 0; from < dead.length; from++) {
            expect(canMove(5, dead, from, 4)).toBe(false);
            expect(canMove(5, dead, from, 6)).toBe(false);
        }
    });
});

describe('配り直し', () => {
    const cells = [14, 15, 3, GAP, 2, 4, 16, GAP, 1, 17];

    it('先頭からそろった札は残り、そのすぐ後ろが空く。札は増えも減りもしない', () => {
        const next = redealCells(5, cells, 0);
        expect(next.slice(0, 3)).toEqual([14, 15, GAP]);
        expect(next[5]).toBe(GAP);
        expect([...next].sort((a, b) => a - b)).toEqual([...cells].sort((a, b) => a - b));
        expect(prefixOf(5, next, 0)).toBeGreaterThanOrEqual(2);
        expect(redealCells(5, cells, 0)).toEqual(next);
    });

    it('2回まで。3回目は断る', () => {
        const puzzle = small(cells);
        let state = { moves: '' };
        state = applyMove(puzzle, state, { redeal: true });
        state = applyMove(puzzle, state, { redeal: true });
        expect(playedState(puzzle, state).used).toBe(2);
        expect(applyMove(puzzle, state, { redeal: true })).toBe(state);
        expect(playedState(puzzle, { moves: '------' })).toBeNull();
    });
});

describe('残りを自動で', () => {
    it('並びを伸ばすだけで上がれるときに、まとめて送る', () => {
        const puzzle = small([1, 2, 3, GAP, 4, 14, 15, GAP, 16, 17]);
        expect(autoMoves(5, puzzle.cells)).not.toBeNull();
        const state = applyMove(puzzle, { moves: '' }, { auto: true });
        expect(isDone(5, playedState(puzzle, state).cells)).toBe(true);
    });

    it('伸ばすだけでは上がれないときは、何もしない', () => {
        const puzzle = small([1, 2, 4, 3, GAP, 14, 15, 16, 17, GAP]);
        const state = { moves: '' };
        expect(applyMove(puzzle, state, { auto: true })).toBe(state);
    });
});

describe('同梱の番号', () => {
    it.each(['easy', 'normal', 'hard'])('%s は重なりがなく、ヒントの手順で上がれる（抜き取り）', (difficulty) => {
        expect(new Set(DEALS[difficulty]).size).toBe(DEALS[difficulty].length);
        for (const seed of [0, 50, DEALS[difficulty].length - 1]) {
            const puzzle = gaps.generate(seed, difficulty);
            expect(gaps.check(puzzle, gaps.solve(puzzle).solution).solved).toBe(true);
        }
    });
});
