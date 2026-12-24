import { describe, it, expect } from 'vitest';
import { generate, countSolutions, solvableByLogic, geometry, variantSeed, variantOfSeed, SPECS } from '../public/js/puzzles/sudoku/logic.js';
import sudoku from '../public/js/puzzles/sudoku/index.js';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';

// ヒントを当て続けて解く
function solveByHints(puzzle) {
    let state = sudoku.initialState(puzzle);
    for (let i = 0; i < 200 && !sudoku.check(puzzle, state).solved; i++) state = sudoku.applyInput(puzzle, state, sudoku.hint(puzzle, state).input);
    return sudoku.check(puzzle, state);
}

describe.each(['diagonal', 'jigsaw', 'greater', 'arrow', 'thermo'])('%s の盤', (variant) => {
    it.each(Object.keys(SPECS))('%s：同じシードから同じ問題。答えは1つで、ヒントで解ける', (difficulty) => {
        for (const n of [1, 2, 3]) {
            const seed = variantSeed(variant, n);
            const puzzle = generate(seed, difficulty);
            expect(generate(seed, difficulty)).toEqual(puzzle);
            expect(puzzle.variant).toBe(variant);
            expect(countSolutions(puzzle, 2).count).toBe(1);
            expect(solvableByLogic(puzzle, SPECS[difficulty].level)).toBe(true);
            expect(solveByHints(puzzle)).toEqual({ solved: true, errors: [] });
        }
    });
});

describe('盤の種類', () => {
    it('ふだんのシードはふつうの盤で、項目を足さない', () => {
        expect([0, 2 ** 31, 2 ** 32 - 1].map(variantOfSeed)).toEqual(['standard', 'standard', 'standard']);
        expect(Object.keys(generate(3, 'normal'))).toEqual(['size', 'boxWidth', 'boxHeight', 'givens']);
    });

    it('対角線は対角線の同じ数字が間違いになる。ジグソーの組は大きさがそろい、つながっている', () => {
        const diagonal = generate(variantSeed('diagonal', 5), 'normal');
        expect(geometry(diagonal).units.filter(u => u.kind === 'diag')).toHaveLength(2);
        const puzzle = generate(variantSeed('jigsaw', 5), 'normal');
        for (const unit of geometry(puzzle).units.filter(u => u.kind === 'box')) {
            const cells = new Set(unit.cells);
            const seen = new Set([unit.cells[0]]);
            for (const c of seen) for (const next of [c - 9, c + 9, c % 9 ? c - 1 : -1, c % 9 < 8 ? c + 1 : -1]) if (cells.has(next)) seen.add(next);
            expect([cells.size, seen.size]).toEqual([9, 9]);
        }
    });

    it('大小の印と矢印の合計に反する数字は、解けたことにならない', () => {
        for (const variant of ['greater', 'arrow']) {
            const puzzle = generate(variantSeed(variant, 7), 'normal');
            const answer = countSolutions(puzzle, 1).grid;
            const values = answer.map((d, i) => (puzzle.givens[i] ? 0 : d));
            const notes = new Array(81).fill(0);
            expect(sudoku.check(puzzle, { values, notes }).solved).toBe(true);
            const cells = variant === 'greater' ? puzzle.signs.flat() : puzzle.arrows.flat();
            const cell = cells.find(c => !puzzle.givens[c]);
            values[cell] = (values[cell] % 9) + 1;
            expect(sudoku.check(puzzle, { values, notes }).solved).toBe(false);
        }
    });

    it('温度計は、根元から先へ大きくなる。順が逆の数字は間違いになる', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const puzzle = generate(variantSeed('thermo', 7), difficulty);
            const answer = countSolutions(puzzle, 1).grid;
            expect(puzzle.thermos.length).toBeGreaterThan(1);
            for (const cells of puzzle.thermos) {
                expect(cells.length).toBeGreaterThanOrEqual(3);
                cells.slice(1).forEach((cell, i) => expect(answer[cell]).toBeGreaterThan(answer[cells[i]]));
            }
            const values = answer.map((d, i) => (puzzle.givens[i] ? 0 : d));
            const notes = new Array(answer.length).fill(0);
            expect(sudoku.check(puzzle, { values, notes }).solved).toBe(true);
            const cell = puzzle.thermos.flat().find(c => !puzzle.givens[c]);
            values[cell] = (values[cell] % puzzle.size) + 1;
            expect(sudoku.check(puzzle, { values, notes }).solved).toBe(false);
        }
    });

    it('部屋の設定：盤を選ぶと、その種類の問題になる。設定のない部屋はふつう', () => {
        const defaults = definition.settings.defaults();
        expect(defaults.variant).toBe('standard');
        const settings = definition.settings.validate({ variant: 'jigsaw' }, defaults);
        expect(definition.settings.validate({ count: 5 }, settings).variant).toBe('jigsaw');
        const players = [{ name: 'A' }, { name: 'B', isCPU: true }];
        const game = definition.create({ players, settings, random: createRandom(1), now: 0 });
        expect(game.puzzles.every(p => p.puzzle.variant === 'jigsaw')).toBe(true);
        expect(game.players[1].solvedAt.every(at => at > 0)).toBe(true);
        const { variant, ...old } = defaults;
        expect(definition.create({ players, settings: old, random: createRandom(1), now: 0 }).puzzles[0].puzzle.variant).toBeUndefined();
    });
});
