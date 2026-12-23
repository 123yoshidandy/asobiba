import { describe, it, expect } from 'vitest';
import { solveLine, runsOf, generate, SIZES } from '../public/js/puzzles/nonogram/logic.js';
import nonogram from '../public/js/puzzles/nonogram/index.js';

describe('お絵かきロジックのロジック', () => {
    it('1行の解き方：数字から、どの並べ方でも同じになるマスが決まる', () => {
        expect(solveLine([3], [-1, -1, -1, -1])).toEqual([-1, 1, 1, -1]);
        expect(solveLine([1, 1], [-1, -1, -1])).toEqual([1, 0, 1]);
        expect(solveLine([], [-1, -1])).toEqual([0, 0]);
        expect(solveLine([2], [1, 0, -1])).toBeNull();
    });

    it('塗ったマスの塊の長さ', () => {
        expect(runsOf([1, 1, 0, 1, 0, 0, 1, 1, 1])).toEqual([2, 1, 3]);
        expect(runsOf([0, 0])).toEqual([]);
    });

    it('難しさごとの大きさで問題を作る', () => {
        for (const [difficulty, size] of Object.entries(SIZES)) {
            const puzzle = generate(3, difficulty);
            expect(puzzle.width).toBe(size);
            expect(puzzle.rows).toHaveLength(size);
            expect(puzzle.cols).toHaveLength(size);
        }
    });

    it('ヒント：最後まで、根拠の数字を示す理由で進み、左右に詰めて重なる理由も使う', () => {
        const puzzle = generate(3, 'normal');
        const { solution } = nonogram.solve(puzzle);
        let state = nonogram.initialState(puzzle);
        let overlap = 0;
        for (let i = 0; i < 200 && !nonogram.check(puzzle, state).solved; i++) {
            const { input, cells, message } = nonogram.hint(puzzle, state);
            for (const cell of input.cells) expect(input.value === 1).toBe(solution.cells[cell] === 1);
            expect(message).toMatch(/^(上から|左から)\d+(行目|列目)/);
            expect(cells.some(x => x.k === 'row' || x.k === 'col')).toBe(true);
            if (message.includes('詰めても')) overlap++;
            state = nonogram.applyInput(puzzle, state, input);
        }
        expect(nonogram.check(puzzle, state).solved).toBe(true);
        expect(overlap).toBeGreaterThan(0);
    });
});
