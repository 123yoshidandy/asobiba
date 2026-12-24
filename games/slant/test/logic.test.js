import { describe, it, expect } from 'vitest';
import {
    generate, countSolutions, loopCells, cluesOf, judge, propagate, geometry, nextDeduction, solutionOf, SPECS, errorReason
} from '../public/js/puzzles/slant/logic.js';
import slant from '../public/js/puzzles/slant/index.js';
import STAGES from '../public/js/puzzles/slant/stages.js';

// 小さい盤で、斜線の組み合わせを全部試して、解の数え上げが合っているか確かめる
function bruteCount(puzzle) {
    const n = puzzle.size * puzzle.size;
    let count = 0;
    for (let m = 0; m < 1 << n; m++) {
        const cells = Array.from({ length: n }, (_, i) => 1 + ((m >> i) & 1));
        if (judge(puzzle, { cells }).solved) count++;
    }
    return count;
}

describe('スラントのロジック', () => {
    it('難しさごとの大きさ（やさしい5×5・ふつう7×7・むずかしい9×9）', () => {
        expect(Object.fromEntries(Object.entries(SPECS).map(([k, v]) => [k, v.size]))).toEqual({ easy: 5, normal: 7, hard: 9 });
        for (const [difficulty, spec] of Object.entries(SPECS)) expect(generate(3, difficulty).clues).toHaveLength((spec.size + 1) ** 2);
    });

    it('輪の判定：ひし形の輪は輪のマスを返し、輪のない並びは空', () => {
        // 3×3：マス 0・1・3・4 が、ひし形（／＼＼／）をつくる
        expect(loopCells(3, [1, 2, 0, 2, 1, 0, 0, 0, 0])).toEqual([0, 1, 3, 4]);
        expect(loopCells(3, [2, 1, 1, 1, 2, 2, 1, 1, 1])).toEqual([]);
    });

    it('解の数え上げが、総当たりと合う（3×3・4×4 の盤）', () => {
        const boards = [
            { size: 3, clues: '.....4.0......10' },
            { size: 3, clues: '................' },
            { size: 3, clues: '.2....2.........' },
            { size: 3, clues: '......4..3.....0' },
            { size: 4, clues: '1.......1...1.......1....' }
        ];
        for (const puzzle of boards) {
            const total = bruteCount(puzzle);
            expect(countSolutions(puzzle, 1 << 20).count).toBe(total);
        }
    });

    it('どの問題も解が1つで、数字を全部満たし、輪がない', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3, 4, 5]) {
                const puzzle = generate(seed, difficulty);
                const { count, cells } = countSolutions(puzzle, 2);
                expect(count).toBe(1);
                expect(loopCells(puzzle.size, cells)).toEqual([]);
                expect(judge(puzzle, { cells }).solved).toBe(true);
                expect(cluesOf(puzzle.size, cells).split('').every((ch, v) => puzzle.clues[v] === '.' || puzzle.clues[v] === ch)).toBe(true);
            }
        }
    });

    it('やさしいは、理屈（数字と輪）だけで全部決まる', () => {
        for (const seed of [1, 2, 3, 4, 5, 6]) {
            const puzzle = generate(seed, 'easy');
            const vals = new Int8Array(25);
            expect(propagate(geometry(5), puzzle, vals)).toBe(true);
            expect(vals.every(x => x !== 0)).toBe(true);
        }
    });

    it('判定：数字を破った点・輪をまちがいとして示す。空きが残れば解けていない', () => {
        const puzzle = { size: 3, clues: '.....4.0......10' };
        let state = slant.initialState(puzzle);
        const put = (cell, value) => { state = slant.applyInput(puzzle, state, { type: 'set', cell, value }); };
        put(2, 2);
        expect(slant.check(puzzle, state).errors).toEqual([2]);
        put(2, 1);
        expect(slant.check(puzzle, state).errors).toEqual([]);
        const solution = solutionOf(puzzle);
        expect(solution).toEqual([2, 1, 1, 1, 2, 2, 1, 1, 1]);
        solution.forEach((value, cell) => put(cell, value));
        expect(slant.check(puzzle, state)).toEqual({ solved: true, errors: [] });
        put(8, 0);
        expect(slant.check(puzzle, state).solved).toBe(false);
    });

    it('入力は斜線を書き換えるだけで、元の状態を壊さない。おかしな入力は無視する', () => {
        const puzzle = generate(1, 'easy');
        const state = slant.initialState(puzzle);
        const next = slant.applyInput(puzzle, state, { type: 'set', cell: 3, value: 1 });
        expect(state.cells[3]).toBe(0);
        expect(next.cells[3]).toBe(1);
        for (const bad of [null, { type: 'x' }, { type: 'set', cell: -1, value: 1 }, { type: 'set', cell: 3, value: 7 }]) expect(slant.applyInput(puzzle, state, bad)).toBe(state);
    });

    it('ヒントは、理由の文つきで、決まるマスを示す（数字・輪）', () => {
        const kinds = new Set();
        for (const seed of [1, 2, 3, 4, 5, 6]) {
            const puzzle = generate(seed, 'normal');
            let state = slant.initialState(puzzle);
            for (let step = 0; step < 200 && !slant.check(puzzle, state).solved; step++) {
                const hint = slant.hint(puzzle, state);
                expect(hint.message).toMatch(/。|です|ます/);
                const found = nextDeduction(puzzle, state.cells);
                if (found) kinds.add(found.rule);
                state = slant.applyInput(puzzle, state, hint.input);
            }
            expect(slant.check(puzzle, state).solved).toBe(true);
        }
        expect(kinds.has('full') && kinds.has('rest')).toBe(true);
    });

    it('ヒントの理屈：0 の点のまわりは、その点を避ける向き。まちがった斜線があれば消すよう言う', () => {
        const puzzle = { size: 3, clues: '.....4.0......10' };
        const state = slant.initialState(puzzle);
        const found = nextDeduction(puzzle, state.cells);
        expect(found.rule === 'full' || found.rule === 'rest').toBe(true);
        const wrong = slant.applyInput(puzzle, state, { type: 'set', cell: 0, value: 1 });
        expect(slant.hint(puzzle, wrong).input).toEqual({ type: 'set', cell: 0, value: 0 });
    });

    it('ステージ：難しさごとに10面で、同じシードは同じ問題になり、どれも別の問題', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const seeds = STAGES[difficulty];
            expect(seeds).toHaveLength(10);
            expect(new Set(seeds.map(seed => JSON.stringify(generate(seed, difficulty)))).size).toBe(10);
        }
        expect(slant.stages).toHaveLength(30);
    });
});

describe('まちがいの一言', () => {

    it('解けた盤と、解いている途中の盤では、理由が出ない', () => {
        const puzzle = generate(3, 'easy');
        let state = slant.initialState(puzzle);
        for (let step = 0; step < 300 && !slant.check(puzzle, state).solved; step++) {
            expect(errorReason(puzzle, state)).toBeNull();
            state = slant.applyInput(puzzle, state, slant.hint(puzzle, state).input);
        }
        expect(slant.check(puzzle, state).solved).toBe(true);
        expect(errorReason(puzzle, state)).toBeNull();
    });

    it('破っている決まりを、1つだけ言う', () => {
        expect(errorReason({ size: 3, clues: Array(16).fill(-1).map((c, v) => (v === 0 ? 0 : c)) }, { cells: Array.from({ length: 9 }, (_, i) => ({"0":2})[i] ?? 0) })).toBe('点の数字より多く、斜線がつながっています');
        expect(errorReason({ size: 3, clues: Array(16).fill(-1).map((c, v) => (v === 0 ? 1 : c)) }, { cells: Array.from({ length: 9 }, (_, i) => ({"0":1})[i] ?? 0) })).toBe('点の数字に届かなくなりました');
        expect(errorReason({ size: 3, clues: Array(16).fill(-1) }, { cells: [1, 2, 0, 2, 1, 0, 0, 0, 0] })).toBe('斜線が輪になっています');
    });
});

describe('ヒントで光らせる点', () => {
    it('点の数字が理由のときは、その点（マスの数 + 点の番号）も光らせる', () => {
        const puzzle = slant.generate(1, 'easy');
        const state = slant.initialState(puzzle);
        const found = nextDeduction(puzzle, state.cells);
        const hint = slant.hint(puzzle, state);
        expect(found.vertex).toBeDefined();
        expect(hint.cells).toContain(puzzle.size * puzzle.size + found.vertex);
        expect(hint.message).toContain('光っている点');
    });
});
