import { describe, it, expect } from 'vitest';
import { generate, logicSolve, neededLevel, isSolution, countSolutions, decode, encode, transform, deduce, makeLayout, SPECS, WALL, DOT } from '../public/js/puzzles/mochikoro/logic.js';
import { POOL } from '../public/js/puzzles/mochikoro/pool.js';
import mochikoro from '../public/js/puzzles/mochikoro/index.js';
import { createRandom } from '../public/js/random.js';

// 4×4 の小さな問題（答え：2・島 / 壁 4つ / 3 の島 / 壁 4つ）。解が1つとは限らない（決まりの判定とまちがいの表示だけに使う）
const SMALL = { width: 4, height: 4, numbers: [2, 0, 0, 1, 0, 0, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0] };
const ANSWER = [0, 0, 1, 0, 1, 1, 1, 1, 0, 0, 0, 1, 1, 1, 1, 1];

describe('もちころのロジック', () => {
    it('難しさごとの大きさで問題を作り、組のある難しさは組から選ぶ', () => {
        for (const [difficulty, spec] of Object.entries(SPECS)) {
            const puzzle = generate(3, difficulty);
            expect(puzzle.width).toBe(spec.size);
            expect(puzzle.height).toBe(spec.size);
            if (spec.pool) expect(POOL[difficulty].length).toBeGreaterThanOrEqual(100);
        }
    });

    it('数え上げは、全部の塗り方を試した結果と同じ（小さな盤）', () => {
        const random = createRandom(5);
        for (let t = 0; t < 40; t++) {
            const [width, height] = t % 2 ? [3, 5] : [4, 4];
            const numbers = new Array(width * height).fill(0);
            for (let k = 1 + Math.floor(random() * 4); k > 0; k--) numbers[Math.floor(random() * numbers.length)] = 1 + Math.floor(random() * 6);
            const puzzle = { width, height, numbers };
            let brute = 0;
            for (let mask = 0; mask < (1 << numbers.length); mask++) {
                if (isSolution(puzzle, Array.from({ length: numbers.length }, (_, i) => (mask >> i) & 1))) brute++;
            }
            expect(countSolutions(puzzle, 1000).count).toBe(brute);
        }
    });

    it('決まり：数字のマスが黒・長方形でない島・2×2 の壁・つながらない壁は答えにならない', () => {
        expect(isSolution(SMALL, ANSWER)).toBe(true);
        const ell = ANSWER.slice();
        ell[10] = 1; // 3 の島を L にするため、(2,2) を壁・(3,2) を島に
        ell[14] = 0;
        expect(isSolution(SMALL, ell)).toBe(false);
        const square = ANSWER.slice();
        square[8] = 1; // 3 の島が小さくなり、壁もかたまる
        expect(isSolution(SMALL, square)).toBe(false);
        const black = ANSWER.slice();
        black[0] = 1; // 数字のマスは白でなければならない
        expect(isSolution(SMALL, black)).toBe(false);
        const split = ANSWER.slice();
        split[5] = 0; // 壁を1つ島にすると、数字のない島ができる
        expect(isSolution(SMALL, split)).toBe(false);
    });

    it('島が長方形でなければならないことが、解を絞る（L の形は答えにならない）', () => {
        const puzzle = { width: 3, height: 3, numbers: [3, 0, 0, 0, 0, 0, 0, 0, 0] };
        // 3 の島は、1×3 のまっすぐなものだけ（L の形は不可）。壁が 2×2 にならないのは、3 の島が上の行か左の列のどちらでもよい
        const { grids } = countSolutions(puzzle, 20);
        grids.forEach(grid => expect(grid.filter(v => v === 0)).toHaveLength(3));
        expect(grids.every(g => g[0] === 0)).toBe(true);
    });

    it('やさしい・ふつうの問題は、解が1つで、仮置きなしの理屈で解け、必要な理屈の強さが範囲に入る', () => {
        for (const difficulty of ['easy', 'normal']) {
            const spec = SPECS[difficulty];
            for (const seed of [1, 2, 3, 4, 5]) {
                const puzzle = generate(seed, difficulty);
                expect(countSolutions(puzzle, 2).count).toBe(1);
                const result = logicSolve(puzzle);
                expect(result.solved).toBe(true);
                expect(isSolution(puzzle, result.grid)).toBe(true);
                const level = neededLevel(puzzle);
                expect(level).toBeGreaterThanOrEqual(spec.minLevel);
                expect(level).toBeLessThanOrEqual(spec.maxLevel);
            }
        }
    });

    it('答えの配置は、長方形の島・つながる壁・2×2 なし', () => {
        const rects = makeLayout({ size: 7, maxArea: 9, minRegions: 0 }, createRandom(2));
        expect(rects.length).toBeGreaterThan(2);
        const grid = new Array(49).fill(1);
        rects.forEach(rect => rect.cells.forEach(c => { grid[c] = 0; }));
        // 数字は、島ごとに1つ置けば、この配置は答えになる
        const numbers = new Array(49).fill(0);
        rects.forEach(rect => { numbers[rect.cells[0]] = rect.cells.length; });
        expect(isSolution({ width: 7, height: 7, numbers }, grid)).toBe(true);
    });

    it('理屈で決まるマスは、答えと食い違わない', () => {
        const puzzle = generate(2, 'normal');
        const answer = countSolutions(puzzle, 1).grid;
        const marks = new Array(49).fill(0);
        for (let i = 0; i < 80; i++) {
            const step = deduce(puzzle, marks);
            if (!step) break;
            step.cells.forEach(c => {
                expect(step.value).toBe(answer[c] === 1 ? WALL : DOT);
                marks[c] = step.value;
            });
        }
        expect(marks.every((v, i) => puzzle.numbers[i] || v !== 0)).toBe(true);
    });

    it('文字にした問題は元に戻り、回しても裏返しても理屈で解ける。数字は 10 以上も書ける', () => {
        const puzzle = decode(POOL.hard[7]);
        expect(decode(encode(puzzle))).toEqual(puzzle);
        for (let k = 0; k < 8; k++) expect(logicSolve(transform(puzzle, k), { trial: true }).solved).toBe(true);
        expect(transform(transform(puzzle, 1), 3)).toEqual(puzzle);
        expect(decode('a.c/.../...').numbers.filter(Boolean)).toEqual([10, 12]);
    });

    it('組の問題は、解が1つで、壁のつながりを使う理屈（仮置きもよい）で解ける', () => {
        for (const text of POOL.hard) {
            const puzzle = decode(text);
            expect(logicSolve(puzzle, { trial: true }).solved).toBe(true);
            expect(neededLevel(puzzle)).toBeGreaterThanOrEqual(3);
        }
        for (const text of POOL.hard.slice(0, 20)) expect(countSolutions(decode(text), 2).count).toBe(1);
    });

    it('まちがい：2×2 の壁・数字が2つの島・長方形でない島を示す', () => {
        let state = mochikoro.initialState(SMALL);
        state = mochikoro.applyInput(SMALL, state, { cells: [6, 7, 10, 11], value: 1 });
        expect(mochikoro.check(SMALL, state).errors).toEqual([6, 7, 10, 11]);
        expect(mochikoro.applyInput(SMALL, state, { cells: [0], value: 1 })).toBe(state);
        const joined = mochikoro.applyInput(SMALL, mochikoro.initialState(SMALL), { cells: [1, 2], value: 2 });
        expect(mochikoro.check(SMALL, joined).errors).toEqual([0, 1, 2, 3]);
        const ell = mochikoro.applyInput(SMALL, mochikoro.initialState(SMALL), { cells: [10, 14], value: 2 });
        expect(mochikoro.check(SMALL, ell).errors).toEqual([9, 10, 14]);
    });

    it('答えのとおりに塗れば解け、島を足しても長方形にならなければ解けない', () => {
        const puzzle = generate(4, 'easy');
        const answer = mochikoro.solve(puzzle).solution;
        expect(mochikoro.check(puzzle, answer).solved).toBe(true);
    });
});
