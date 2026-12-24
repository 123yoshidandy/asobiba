import { describe, it, expect } from 'vitest';
import {
    generate, countSolutions, conflicts, judge, singleDeductions, geometry, SPECS, MAX_BLOCK, errorReason
} from '../public/js/puzzles/suguru/logic.js';
import suguru from '../public/js/puzzles/suguru/index.js';

// 4×4 の小さな盤（examples.js と同じ）。解は SOLUTION
const BLOCKS = [0, 0, 0, 1, 0, 1, 1, 1, 2, 2, 2, 1, 3, 3, 3, 3];
const SOLUTION = [1, 2, 4, 3, 3, 5, 1, 2, 1, 2, 3, 4, 3, 4, 1, 2];
const frame = (givens = new Array(16).fill(0)) => ({ size: 4, blocks: BLOCKS, givens });

describe('スグルのロジック', () => {
    it('難しさごとの大きさ（やさしい5×5・ふつう6×6・むずかしい7×7）', () => {
        expect(Object.fromEntries(Object.entries(SPECS).map(([k, v]) => [k, v.size]))).toEqual({ easy: 5, normal: 6, hard: 7 });
        for (const [difficulty, spec] of Object.entries(SPECS)) {
            const puzzle = generate(3, difficulty);
            expect(puzzle.size).toBe(spec.size);
            expect(puzzle.blocks).toHaveLength(spec.size * spec.size);
            expect(puzzle.givens).toHaveLength(spec.size * spec.size);
        }
    });

    it('ブロックは1〜5マスで、番号は0からの連番。1マスのブロックは数字が決まっているので、最初の数字にしない', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3, 4]) {
                const puzzle = generate(seed, difficulty);
                const geo = geometry(puzzle);
                expect(geo.cells.every(c => c.length >= 1 && c.length <= MAX_BLOCK)).toBe(true);
                expect(geo.cells.length).toBe(Math.max(...puzzle.blocks) + 1);
                puzzle.givens.forEach((g, i) => { if (geo.cap[i] === 1) expect(g).toBe(0); });
                expect(puzzle.givens.some(g => g > 0)).toBe(true);
            }
        }
    });

    it('ブロックは、縦横につながっている', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const puzzle = generate(5, difficulty);
            const geo = geometry(puzzle);
            for (const cells of geo.cells) {
                const seen = new Set([cells[0]]);
                const stack = [cells[0]];
                while (stack.length) {
                    const i = stack.pop();
                    for (const j of cells) {
                        const near = Math.abs((i % puzzle.size) - (j % puzzle.size)) + Math.abs(Math.floor(i / puzzle.size) - Math.floor(j / puzzle.size)) === 1;
                        if (near && !seen.has(j)) { seen.add(j); stack.push(j); }
                    }
                }
                expect(seen.size).toBe(cells.length);
            }
        }
    });

    it('どの問題も解が1つで、その解は決まりを満たす。最初の数字は解と同じ', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3, 4, 5, 6]) {
                const puzzle = generate(seed, difficulty);
                const { count, solution } = countSolutions(puzzle, 2);
                expect(count).toBe(1);
                expect(conflicts(puzzle, solution)).toEqual([]);
                expect(judge(puzzle, { values: solution }).solved).toBe(true);
                puzzle.givens.forEach((g, i) => { if (g) expect(solution[i]).toBe(g); });
            }
        }
    });

    it('難しいほど、最初の数字の割合が少ない', () => {
        const ratio = (difficulty) => {
            let given = 0;
            let cells = 0;
            for (let seed = 1; seed <= 10; seed++) {
                const puzzle = generate(seed, difficulty);
                given += puzzle.givens.filter(g => g > 0).length;
                cells += puzzle.givens.length;
            }
            return given / cells;
        };
        expect(ratio('easy')).toBeGreaterThan(ratio('normal'));
        expect(ratio('normal')).toBeGreaterThan(ratio('hard'));
    });

    it('解の数え上げ：数字がなければ複数、決まりを破る数字なら0（4×4の盤）', () => {
        expect(countSolutions(frame(), 2).count).toBe(2);
        // 同じブロックに 1 が2つ：解なし
        const bad = new Array(16).fill(0);
        bad[0] = 1; bad[2] = 1;
        expect(countSolutions(frame(bad), 2).count).toBe(0);
        // 全部入っていれば1つ
        expect(countSolutions(frame(SOLUTION), 2).count).toBe(1);
    });

    it('まちがい：同じブロックの同じ数字・ななめにとなりあう同じ数字（両方のマス）。1マスはなれていれば大丈夫', () => {
        const at = (cells) => { const v = new Array(16).fill(0); for (const [i, n] of cells) v[i] = n; return v; };
        expect(conflicts(frame(), at([[0, 1], [2, 1]]))).toEqual([0, 2]);
        expect(conflicts(frame(), at([[4, 2], [9, 2]]))).toEqual([4, 9]);
        expect(conflicts(frame(), at([[4, 2], [5, 2]]))).toEqual([4, 5]);
        expect(conflicts(frame(), at([[0, 1], [8, 1]]))).toEqual([]);
        // ブロックの大きさ（3マス）を超える数字
        expect(conflicts(frame(), at([[8, 4]]))).toEqual([8]);
    });

    it('判定：全部入って、まちがいがなく、最初の数字が残っていれば完成', () => {
        const puzzle = frame([1, 0, 0, 0, 0, 5, 0, 0, 0, 0, 3, 0, 0, 0, 1, 0]);
        expect(judge(puzzle, { values: SOLUTION }).solved).toBe(true);
        const missing = SOLUTION.slice(); missing[2] = 0;
        expect(judge(puzzle, { values: missing })).toEqual({ solved: false, errors: [] });
        // 最初の数字を書き換えた
        const moved = SOLUTION.slice(); moved[0] = 2; moved[1] = 1;
        expect(judge(puzzle, { values: moved }).solved).toBe(false);
    });

    it('1手で決まるマス：ブロックの残り1つ（候補が1つ）と、ブロックの中でそこにしか入らない数字', () => {
        const values = new Array(16).fill(0);
        values[0] = 1; values[1] = 2; values[4] = 3; values[5] = 5;
        const found = singleDeductions(frame(), values);
        expect(found.find(d => d.cell === 2)).toMatchObject({ rule: 'naked', value: 4 });
        // 隠れた単独：C ブロック（8・9・10）の 3 は、まわりに 3 があって 8・9 に入れない（4 は 8・9 のとなり）
        const v2 = new Array(16).fill(0);
        v2[4] = 3;
        const hidden = singleDeductions(frame(), v2).find(d => d.rule === 'hidden');
        expect(hidden).toMatchObject({ cell: 10, value: 3 });
    });
});

describe('スグルの種類（index.js）', () => {
    it('入力：最初の数字は動かせない・ブロックの大きさを超える数字は入れられない・消せる', () => {
        const puzzle = frame([1, 0, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        const state = suguru.initialState(puzzle);
        expect(suguru.applyInput(puzzle, state, { type: 'set', cell: 0, value: 2 })).toBe(state);
        expect(suguru.applyInput(puzzle, state, { type: 'set', cell: 8, value: 4 })).toBe(state);
        const put = suguru.applyInput(puzzle, state, { type: 'set', cell: 8, value: 3 });
        expect(put.values[8]).toBe(3);
        expect(state.values[8]).toBe(0);
        expect(suguru.applyInput(puzzle, put, { type: 'set', cell: 8, value: 0 }).values[8]).toBe(0);
        expect(suguru.applyInput(puzzle, state, { type: 'nope' })).toBe(state);
    });

    it('ヒント：まちがった数字を消す→理屈で決まるマスを入れる、を続けると解ける（まちがいがあっても）', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const puzzle = generate(2, difficulty);
            let state = suguru.initialState(puzzle);
            // わざとまちがいを入れる
            const { solution } = suguru.solve(puzzle, 1);
            const empty = state.values.findIndex(v => v === 0);
            state = suguru.applyInput(puzzle, state, { type: 'set', cell: empty, value: solution.values[empty] % geometry(puzzle).cap[empty] + 1 });
            let steps = 0;
            while (!suguru.check(puzzle, state).solved && steps++ < 200) {
                const hint = suguru.hint(puzzle, state);
                expect(hint).not.toBeNull();
                expect(hint.message).toBeTruthy();
                state = suguru.applyInput(puzzle, state, hint.input);
            }
            expect(suguru.check(puzzle, state).solved).toBe(true);
        }
    });

    it('ヒントは、やさしい〜むずかしいの問題で、かならず理屈（候補が1つ・ブロックで1か所）で進む', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3]) {
                const puzzle = generate(seed, difficulty);
                let state = suguru.initialState(puzzle);
                while (!suguru.check(puzzle, state).solved) {
                    expect(singleDeductions(puzzle, state.values).length).toBeGreaterThan(0);
                    state = suguru.applyInput(puzzle, state, suguru.hint(puzzle, state).input);
                }
            }
        }
    });
});

describe('まちがいの一言', () => {

    it('解けた盤と、解いている途中の盤では、理由が出ない', () => {
        const puzzle = generate(3, 'easy');
        let state = suguru.initialState(puzzle);
        for (let step = 0; step < 300 && !suguru.check(puzzle, state).solved; step++) {
            expect(errorReason(puzzle, state)).toBeNull();
            state = suguru.applyInput(puzzle, state, suguru.hint(puzzle, state).input);
        }
        expect(suguru.check(puzzle, state).solved).toBe(true);
        expect(errorReason(puzzle, state)).toBeNull();
    });

    it('破っている決まりを、1つだけ言う', () => {
        expect(errorReason({ size: 4, blocks: [0, 0, 0, 1, 0, 1, 1, 1, 2, 2, 2, 1, 3, 3, 3, 3], givens: Array(16).fill(0) }, { values: Array.from({ length: 16 }, (_, i) => ({"0":1,"1":1})[i] ?? 0) })).toBe('同じ数字が、となり合っています（斜めも）');
        expect(errorReason({ size: 4, blocks: [0, 0, 0, 1, 0, 1, 1, 1, 2, 2, 2, 1, 3, 3, 3, 3], givens: Array(16).fill(0) }, { values: Array.from({ length: 16 }, (_, i) => ({"0":1,"2":1})[i] ?? 0) })).toBe('同じブロックに、同じ数字があります');
    });
});

describe('ヒントの理由のマス', () => {
    it('ブロックで1マスだけのとき、ほかの空きマスをふさいでいる数字も光らせる', () => {
        let checked = 0;
        for (const difficulty of ['normal', 'hard']) {
            for (let seed = 1; seed <= 4; seed++) {
                const puzzle = suguru.generate(seed, difficulty);
                const geo = geometry(puzzle);
                let state = suguru.initialState(puzzle);
                for (let i = 0; i < 100 && !suguru.check(puzzle, state).solved; i++) {
                    for (const found of singleDeductions(puzzle, state.values).filter(f => f.rule === 'hidden')) {
                        const others = geo.cells[puzzle.blocks[found.cell]].filter(c => c !== found.cell && !state.values[c]);
                        for (const cell of others) {
                            expect(geo.around[cell].some(j => state.values[j] === found.value && found.from.includes(j))).toBe(true);
                            checked++;
                        }
                    }
                    state = suguru.applyInput(puzzle, state, suguru.hint(puzzle, state).input);
                }
            }
        }
        expect(checked).toBeGreaterThan(0);
    });
});
