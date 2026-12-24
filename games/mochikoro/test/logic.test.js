import { describe, it, expect } from 'vitest';
import { generate, logicSolve, neededLevel, isSolution, countSolutions, solveBySteps, isReadable, isRectangle, groupsOf, decode, encode, transform, makeLayout, SPECS, WALL, INPUT_VERSION } from '../public/js/puzzles/mochikoro/logic.js';
import { POOL } from '../public/js/puzzles/mochikoro/pool.js';
import mochikoro from '../public/js/puzzles/mochikoro/index.js';
import { replay } from '../public/js/session.js';
import { createRandom } from '../public/js/random.js';

// 4×4 の小さな問題（3 と 4 のモチと、数字のない1マスのモチ）。解は1つではない（決まりの判定とまちがいの表示だけに使う）
const SMALL = { width: 4, height: 4, numbers: [0, 0, 3, 0, 0, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0] };
const gridOf = (...rows) => rows.join('').split('').map(ch => (ch === '#' ? 1 : 0));
const ANSWER = gridOf('#ooo', 'o###', '#oo#', '#oo#');
const put = (state, cells, value) => mochikoro.applyInput(SMALL, state, { cells, value, v: INPUT_VERSION });
const errorsOf = (...inputs) => mochikoro.check(SMALL, inputs.reduce((state, [cells, value]) => put(state, cells, value), mochikoro.initialState(SMALL))).errors;

// 全部の塗り方から、答えになるものを集める
function bruteForce(puzzle) {
    const total = puzzle.numbers.length;
    const grids = [];
    for (let mask = 0; mask < (1 << total); mask++) {
        const grid = Array.from({ length: total }, (_, i) => (mask >> i) & 1);
        if (isSolution(puzzle, grid)) grids.push(grid);
    }
    return grids;
}

function randomSmall(random, t) {
    const [width, height] = [[4, 3], [3, 4], [2, 6], [1, 7], [4, 4]][t % 5];
    const numbers = new Array(width * height).fill(0);
    for (let k = Math.floor(random() * 4); k > 0; k--) numbers[Math.floor(random() * numbers.length)] = 1 + Math.floor(random() * 6);
    return { width, height, numbers };
}

describe('もちころのロジック', () => {
    it('難しさごとの大きさで問題を作り、組のある難しさは組から選ぶ', () => {
        for (const [difficulty, spec] of Object.entries(SPECS)) {
            const puzzle = generate(3, difficulty);
            expect(puzzle.width).toBe(spec.size);
            expect(puzzle.height).toBe(spec.size);
            if (spec.pool) expect(POOL[difficulty].length).toBeGreaterThanOrEqual(100);
        }
    });

    it('決まり：数字のないモチと、分かれた黒はよい', () => {
        expect(isSolution(SMALL, ANSWER)).toBe(true);
    });

    it('決まり：黒い数字・長方形でないモチ・大きさ違い・数字が2つ・角でつながらないモチ・2×2 の黒は答えにならない', () => {
        expect(isSolution(SMALL, gridOf('####', 'o###', '#oo#', '#oo#'))).toBe(false);
        expect(isSolution(SMALL, gridOf('#ooo', 'o###', '#oo#', '#o##'))).toBe(false);
        expect(isSolution(SMALL, gridOf('#ooo', 'o###', '#oo#', '####'))).toBe(false);
        expect(isSolution({ ...SMALL, numbers: SMALL.numbers.map((n, i) => (i === 14 ? 4 : n)) }, ANSWER)).toBe(false);
        const strip = { width: 3, height: 1, numbers: [1, 0, 1] };
        expect(isSolution(strip, [0, 1, 0])).toBe(false);
        const square = { width: 3, height: 2, numbers: [2, 0, 0, 0, 0, 0] };
        expect(isSolution(square, [0, 1, 1, 0, 1, 1])).toBe(false);
        expect(isSolution(square, [0, 1, 0, 0, 1, 0])).toBe(false);
    });

    it('数え上げは、全部の塗り方を試した結果と同じ（小さな盤。数字のないモチを含む）', () => {
        const random = createRandom(5);
        for (let t = 0; t < 40; t++) {
            const puzzle = randomSmall(random, t);
            const key = (grids) => grids.map(grid => grid.join('')).sort();
            expect(key(countSolutions(puzzle, Infinity).grids), encode(puzzle)).toEqual(key(bruteForce(puzzle)));
        }
    });

    it('理屈は正しい：解がいくつあっても、決めたマスはどの解とも食い違わない', () => {
        const random = createRandom(6);
        let checked = 0;
        for (let t = 0; t < 40; t++) {
            const puzzle = randomSmall(random, t);
            const grids = bruteForce(puzzle);
            if (!grids.length) continue;
            for (const { cells, value, reason } of solveBySteps(puzzle).steps) {
                checked++;
                expect(grids.every(grid => cells.every(c => (grid[c] === 1) === (value === WALL))), `${encode(puzzle)} ${reason}`).toBe(true);
            }
        }
        expect(checked).toBeGreaterThan(10);
    });

    it('やさしい・ふつうの問題は、解が1つで、仮置きなしの理屈で解け、必要な理屈の強さが範囲に入る', () => {
        for (const difficulty of ['easy', 'normal']) {
            const spec = SPECS[difficulty];
            for (const seed of [1, 2, 3, 4, 5]) {
                const puzzle = generate(seed, difficulty);
                const { count, grid } = countSolutions(puzzle, 2);
                expect(count).toBe(1);
                expect(logicSolve(puzzle, 3)).toEqual(grid);
                const level = neededLevel(puzzle);
                expect(level).toBeGreaterThanOrEqual(spec.minLevel);
                expect(level).toBeLessThanOrEqual(spec.maxLevel);
            }
        }
    });

    it('数字のないモチのある問題が、どの難しさにも出る', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const blanks = Array.from({ length: 20 }, (_, seed) => {
                const puzzle = generate(seed, difficulty);
                const { grid } = countSolutions(puzzle, 1);
                return groupsOf(puzzle, c => grid[c] === 0).filter(group => !group.numbers.length).length;
            });
            expect(blanks.some(n => n > 0), difficulty).toBe(true);
        }
    });

    it('答えの配置は、長方形のモチ・角でひとつながり・2×2 の黒なし', () => {
        const random = createRandom(2);
        let rects = null;
        while (!rects) rects = makeLayout(SPECS.normal, random);
        const numbers = new Array(49).fill(0);
        const grid = new Array(49).fill(1);
        rects.forEach((cells) => {
            expect(isRectangle(7, cells)).toBe(true);
            numbers[cells[0]] = cells.length;
            cells.forEach(c => { grid[c] = 0; });
        });
        expect(isSolution({ width: 7, height: 7, numbers }, grid)).toBe(true);
    });

    it('文字にした問題は元に戻り、回しても裏返しても理屈で解ける。数字は 10 以上も書ける', () => {
        const puzzle = decode(POOL.hard[7]);
        expect(decode(encode(puzzle))).toEqual(puzzle);
        for (let k = 0; k < 8; k++) expect(logicSolve(transform(puzzle, k))).not.toBeNull();
        expect(transform(transform(puzzle, 1), 3)).toEqual(puzzle);
        expect(decode('a.c/.../...').numbers.filter(Boolean)).toEqual([10, 12]);
    });

    it('組の問題は、角のつながりを使う理屈が要り、短い仮置きだけで解け、解は1つ', () => {
        for (const text of POOL.hard) {
            const puzzle = decode(text);
            expect(isReadable(puzzle), text).toBe(true);
            expect(neededLevel(puzzle), text).toBeGreaterThanOrEqual(3);
            expect(countSolutions(puzzle, 2).count, text).toBe(1);
        }
    });

    it('まちがい：2×2 の黒・数字が2つのモチ・長方形になれないモチ・角で切り離されたモチを示す', () => {
        expect(errorsOf([[8, 9, 12, 13], 1])).toEqual([8, 9, 12, 13]);
        expect(errorsOf([[6], 2])).toEqual([2, 6, 10]);
        expect(errorsOf([[9, 14], 2], [[13], 1])).toEqual([9, 10, 14]);
        expect(errorsOf([[1, 3, 9], 2], [[0, 4, 5, 6, 7], 1])).toEqual([9, 10]);
        // 数字のないモチと、分かれた黒は、まちがいにしない
        expect(errorsOf([[4], 2], [[0, 5, 8], 1])).toEqual([]);
    });

    it('ヒントは、決まるマスと、理由のマス（basis）を分けて示す', () => {
        const puzzle = generate(4, 'normal');
        const hint = mochikoro.hint(puzzle, mochikoro.initialState(puzzle));
        const basis = hint.cells.filter(cell => cell?.k === 'basis').map(cell => cell.i);
        expect(hint.cells.filter(Number.isInteger)).toEqual(hint.input.cells);
        expect(basis.length).toBeGreaterThan(0);
        expect(basis.some(cell => hint.input.cells.includes(cell))).toBe(false);
        expect(puzzle.numbers[basis[0]]).toBeGreaterThan(0);
    });

    it('前の版の入力（版のないもの）は受け付けず、その記録は再生できない', () => {
        const state = mochikoro.initialState(SMALL);
        expect(mochikoro.applyInput(SMALL, state, { cells: [0], value: 1 })).toBe(state);
        expect(put(state, [2], 1)).toBe(state); // 数字のマス
        const setup = { mode: 'free', plan: [{ type: 'mochikoro', difficulty: 'easy', seed: 1 }] };
        const cell = generate(1, 'easy').numbers.indexOf(0);
        const command = (input) => [{ type: 'input', t: 1, input }];
        expect(() => replay(setup, command({ cells: [cell], value: 1 }))).toThrow();
        expect(() => replay(setup, command({ cells: [cell], value: 1, v: INPUT_VERSION }))).not.toThrow();
    });

    it('答えのとおりに塗れば解ける', () => {
        const puzzle = generate(4, 'easy');
        expect(mochikoro.check(puzzle, mochikoro.solve(puzzle).solution)).toEqual({ solved: true, errors: [] });
    });
});
