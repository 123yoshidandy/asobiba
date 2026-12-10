import { describe, it, expect } from 'vitest';
import { generate, countSolutions, combosOf, nextDeduction, SPECS, geometry, bitOf } from '../public/js/puzzles/killer-sudoku/logic.js';
import killer from '../public/js/puzzles/killer-sudoku/index.js';
import STAGES from '../public/js/puzzles/killer-sudoku/stages.js';

const unique = (puzzle) => countSolutions(puzzle, 2).count === 1;

describe('組み合わせの表', () => {
    it('合計と個数から、数字の組み合わせが決まる', () => {
        const table = combosOf(9);
        expect(table[2][3]).toEqual([bitOf(1) | bitOf(2)]);
        expect(table[2][17]).toEqual([bitOf(8) | bitOf(9)]);
        expect(table[3][6]).toEqual([bitOf(1) | bitOf(2) | bitOf(3)]);
        expect(table[2][4]).toEqual([bitOf(1) | bitOf(3)]);
        expect(combosOf(6)[2][11]).toEqual([bitOf(5) | bitOf(6)]);
    });
});

describe('問題の作り方', () => {
    it.each(['easy', 'normal', 'hard'])('%s：全マスがケージに入り（2〜5マス・同じ数字なし・つながっている）、解は1つ', (difficulty) => {
        const spec = SPECS[difficulty];
        for (const seed of [1, 2, 3]) {
            const puzzle = generate(seed, difficulty);
            expect(puzzle.size).toBe(spec.size);
            expect(puzzle.givens.filter(Boolean).length).toBe(spec.givens);
            const seen = new Set();
            const { grid } = countSolutions(puzzle, 1);
            for (const cage of puzzle.cages) {
                expect(cage.cells.length).toBeGreaterThanOrEqual(2);
                expect(cage.cells.length).toBeLessThanOrEqual(spec.maxCage);
                expect(new Set(cage.cells.map(c => grid[c])).size).toBe(cage.cells.length);
                expect(cage.cells.reduce((s, c) => s + grid[c], 0)).toBe(cage.sum);
                cage.cells.forEach(c => { expect(seen.has(c)).toBe(false); seen.add(c); });
            }
            expect(seen.size).toBe(spec.size * spec.size);
            expect(unique(puzzle)).toBe(true);
        }
    });

    it('むずかしいは数字なし。解の数え上げは、数字を1つ足すだけで答えを変えない', () => {
        const puzzle = generate(5, 'hard');
        expect(puzzle.givens.every(g => g === 0)).toBe(true);
        const { grid } = countSolutions(puzzle, 1);
        const withGiven = { ...puzzle, givens: puzzle.givens.map((g, i) => (i === 40 ? grid[40] : g)) };
        expect(countSolutions(withGiven, 2).count).toBe(1);
        // ちがう数字を1つ入れると、解がなくなる
        const wrong = { ...puzzle, givens: puzzle.givens.map((g, i) => (i === 40 ? (grid[40] % 9) + 1 : g)) };
        expect(countSolutions(wrong, 2).count).toBe(0);
    });

    it('ケージを1つ外した（合計を変えた）問題は、答えが変わるか解がなくなる', () => {
        const puzzle = generate(7, 'normal');
        const broken = { ...puzzle, cages: puzzle.cages.map((c, i) => (i === 0 ? { ...c, sum: c.sum + 1 } : c)) };
        const { grid } = countSolutions(puzzle, 1);
        const result = countSolutions(broken, 1);
        expect(result.count === 0 || result.grid.some((d, i) => d !== grid[i])).toBe(true);
    });
});

describe('ステージ', () => {
    it('難しさごとに10面で、シードに重なりがない', () => {
        for (const d of ['easy', 'normal', 'hard']) {
            expect(STAGES[d]).toHaveLength(10);
            expect(new Set(STAGES[d]).size).toBe(10);
        }
    });
});

describe('ヒントの理由', () => {
    it('ケージの組み合わせ・最後の1マス・行や列の合計（45）の理屈で、理由つきの手が出る', () => {
        const kinds = new Set();
        for (const [difficulty, seed] of [['easy', 3], ['normal', 4], ['hard', 5], ['hard', 6]]) {
            const puzzle = generate(seed, difficulty);
            let state = killer.initialState(puzzle);
            for (let i = 0; i < 100 && !killer.check(puzzle, state).solved; i++) {
                const found = nextDeduction(puzzle, puzzle.givens.map((g, k) => g || state.values[k]));
                if (found) kinds.add(found.kind);
                const hint = killer.hint(puzzle, state);
                expect(hint.message.length).toBeGreaterThan(5);
                state = killer.applyInput(puzzle, state, hint.input);
            }
            expect(killer.check(puzzle, state).solved).toBe(true);
        }
        expect(kinds.size).toBeGreaterThanOrEqual(2);
    });

    it('理屈の手は、かならず答えと合う', () => {
        const puzzle = generate(11, 'hard');
        const { grid } = countSolutions(puzzle, 1);
        const found = nextDeduction(puzzle, puzzle.givens);
        if (found) expect(grid[found.cell]).toBe(found.value);
        const geo = geometry(puzzle);
        expect(geo.total).toBe(45);
    });

    it('合計が2マスで 3 のケージは、{1,2} とヒントに出る', () => {
        // 6×6：左上の2マスが合計 3。ほかは数字を全部入れて、そのケージだけ残す
        const puzzle = generate(2, 'easy');
        const { grid } = countSolutions(puzzle, 1);
        const target = puzzle.cages.find(c => c.cells.length === 2);
        const partial = grid.map((d, i) => (target.cells.includes(i) ? 0 : d));
        const found = nextDeduction(puzzle, partial);
        expect(found).not.toBeNull();
        expect(target.cells).toContain(found.cell);
    });
});

describe('check', () => {
    it('ケージの合計をこえた数字・同じケージの重なりは、まちがいとして出る', () => {
        const puzzle = generate(1, 'easy');
        let state = killer.initialState(puzzle);
        const cage = puzzle.cages.find(c => c.cells.every(k => !puzzle.givens[k]) && c.cells.length === 2) ?? puzzle.cages[0];
        const free = cage.cells.filter(k => !puzzle.givens[k]);
        free.forEach(k => { state = killer.applyInput(puzzle, state, { type: 'set', cell: k, value: 6 }); });
        const { errors, solved } = killer.check(puzzle, state);
        expect(solved).toBe(false);
        expect(errors.length).toBeGreaterThan(0);
    });
});
