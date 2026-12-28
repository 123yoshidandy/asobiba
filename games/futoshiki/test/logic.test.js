import { describe, it, expect } from 'vitest';
import {
    generate, countSolutions, solveByLogic, randomLatinSquare, neighborPairs, violations, geometry, nextDeduction, filledGrid, SPECS
} from '../public/js/puzzles/futoshiki/logic.js';
import { createRandom } from '../public/js/random.js';
import { errorReason } from '../public/js/puzzles/futoshiki/logic.js';
import futoshiki from '../public/js/puzzles/futoshiki/index.js';
import STAGES from '../public/js/puzzles/futoshiki/stages.js';

describe('フトシキのロジック', () => {
    it('難しさごとの大きさで問題を作る（やさしい4×4・ふつう5×5・むずかしい6×6）', () => {
        expect(Object.fromEntries(Object.entries(SPECS).map(([k, v]) => [k, v.size]))).toEqual({ easy: 4, normal: 5, hard: 6 });
        for (const [difficulty, spec] of Object.entries(SPECS)) {
            const puzzle = generate(3, difficulty);
            expect(puzzle.size).toBe(spec.size);
            expect(puzzle.givens).toHaveLength(spec.size * spec.size);
        }
    });

    it('ラテン方陣：どの行・列にも 1〜N が1つずつある', () => {
        for (const size of [4, 5, 6]) {
            const square = randomLatinSquare(size, createRandom(size));
            for (const unit of geometry(size).units) expect(unit.cells.map(c => square[c]).sort()).toEqual(Array.from({ length: size }, (_, i) => i + 1));
        }
    });

    it('どの問題も、解は1つで、理屈（行・列と不等号）だけで解ける。不等号は隣りあうマスの組', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3, 4]) {
                const puzzle = generate(seed, difficulty);
                expect(countSolutions(puzzle, 2).count).toBe(1);
                const byLogic = solveByLogic(puzzle);
                expect(byLogic).not.toBeNull();
                expect(byLogic).toEqual(countSolutions(puzzle, 1).grid);
                const pairs = neighborPairs(puzzle.size).map(p => p.join());
                for (const [a, b] of puzzle.lt) expect(pairs).toContain([Math.min(a, b), Math.max(a, b)].join());
            }
        }
    });

    it('どの数字・不等号も、もう1つ外すと理屈では解けない（必要なものだけが残る）', () => {
        const puzzle = generate(9, 'normal');
        puzzle.givens.forEach((g, i) => {
            if (!g) return;
            const trial = { ...puzzle, givens: puzzle.givens.map((x, j) => (j === i ? 0 : x)) };
            expect(solveByLogic(trial)).toBeNull();
        });
        puzzle.lt.forEach((_, i) => {
            expect(solveByLogic({ ...puzzle, lt: puzzle.lt.filter((__, j) => j !== i) })).toBeNull();
        });
    });

    it('むずかしいは、数字が少なく不等号に頼る', () => {
        const avg = (difficulty, pick) => [1, 2, 3, 4, 5, 6].reduce((sum, seed) => sum + pick(generate(seed, difficulty)), 0) / 6;
        expect(avg('hard', p => p.givens.filter(Boolean).length)).toBeLessThan(avg('hard', p => p.lt.length));
    });

    it('不等号に反する数字と、同じ行・列の重なりを、まちがいとして示す', () => {
        const puzzle = { size: 4, givens: new Array(16).fill(0), lt: [[0, 1]] };
        let state = futoshiki.initialState(puzzle);
        state = futoshiki.applyInput(puzzle, state, { type: 'set', cell: 0, value: 3 });
        state = futoshiki.applyInput(puzzle, state, { type: 'set', cell: 1, value: 2 });
        expect(violations(puzzle, filledGrid(puzzle, state.values))).toEqual([[0, 1]]);
        expect(futoshiki.check(puzzle, state).errors).toEqual([0, 1]);
        state = futoshiki.applyInput(puzzle, state, { type: 'set', cell: 1, value: 4 });
        expect(futoshiki.check(puzzle, state).errors).toEqual([]);
        state = futoshiki.applyInput(puzzle, state, { type: 'set', cell: 4, value: 3 });
        expect(futoshiki.check(puzzle, state).errors).toEqual([0, 4]);
    });

    it('メモは数字を書いたマスに付かず、書いた数字は同じ行・列のメモから外れる', () => {
        const puzzle = generate(5, 'easy');
        const empty = puzzle.givens.indexOf(0);
        const peer = geometry(puzzle.size).peers[empty].find(cell => !puzzle.givens[cell]);
        let state = futoshiki.initialState(puzzle);
        state = futoshiki.applyInput(puzzle, state, { type: 'note', cell: peer, value: 2 });
        expect(state.notes[peer]).toBe(1 << 2);
        state = futoshiki.applyInput(puzzle, state, { type: 'set', cell: empty, value: 2 });
        expect(state.notes[peer]).toBe(0);
        expect(futoshiki.applyInput(puzzle, state, { type: 'note', cell: empty, value: 3 })).toBe(state);
    });

    it('ヒントは、理由の文つきで、決まるマスを示す（行・列と不等号の言葉が入る）', () => {
        const puzzle = { size: 4, givens: [0, 0, 3, 0, ...new Array(12).fill(0)], lt: [[0, 1], [1, 2]] };
        const { placement, events } = nextDeduction(puzzle, puzzle.givens);
        expect(events.length).toBeGreaterThan(0);
        expect(placement).not.toBeNull();
        let seenSigns = false;
        for (const difficulty of ['easy', 'normal', 'hard']) {
            for (const seed of [1, 2, 3]) {
                const p = generate(seed, difficulty);
                const hint = futoshiki.hint(p, futoshiki.initialState(p));
                expect(hint.message).toMatch(/。|です|ます/);
                if (/不等号|より(小さい|大きい)/.test(hint.message)) seenSigns = true;
            }
        }
        expect(seenSigns).toBe(true);
    });

    it('まちがった数字があれば、ヒントはそれを消すよう言う', () => {
        const puzzle = generate(2, 'normal');
        const answer = countSolutions(puzzle, 1).grid;
        const empty = puzzle.givens.indexOf(0);
        const state = futoshiki.applyInput(puzzle, futoshiki.initialState(puzzle), { type: 'set', cell: empty, value: (answer[empty] % puzzle.size) + 1 });
        const hint = futoshiki.hint(puzzle, state);
        expect(hint.input).toEqual({ type: 'set', cell: empty, value: 0 });
    });

    it('ステージ：難しさごとに10面で、同じシードは同じ問題になり、手がかりが多い面から少ない面へ並ぶ', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const seeds = STAGES[difficulty];
            expect(seeds).toHaveLength(10);
            expect(new Set(seeds.map(seed => JSON.stringify(generate(seed, difficulty)))).size).toBe(10);
            const clues = seeds.map(seed => { const p = generate(seed, difficulty); return p.givens.filter(Boolean).length + p.lt.length; });
            expect(clues).toEqual([...clues].sort((a, b) => b - a));
        }
        expect(futoshiki.stages).toHaveLength(30);
    });
});

describe('赤くなった理由', () => {
    it('行・列の重なりと、不等号の違反を、言葉で出す', () => {
        const puzzle = { size: 4, givens: new Array(16).fill(0), lt: [[0, 1]] };
        const gridOf = (pairs) => { const grid = new Array(16).fill(0); for (const [i, d] of pairs) grid[i] = d; return grid; };
        expect(errorReason(puzzle, gridOf([]))).toBe('');
        expect(errorReason(puzzle, gridOf([[0, 2], [2, 2]]))).toBe('同じ行に 2 が2つあります');
        expect(errorReason(puzzle, gridOf([[0, 3], [4, 3]]))).toBe('同じ列に 3 が2つあります');
        expect(errorReason(puzzle, gridOf([[0, 3], [1, 1]]))).toBe('不等号に合いません：上から1行目の 3 は、右の 1 より小さいマスです');
    });
});
