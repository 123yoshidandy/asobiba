import { describe, it, expect } from 'vitest';
import { generate, countSolutions, components, judge, simpleDeduction, solutionCells, SPECS, errorReason } from '../public/js/puzzles/fillomino/logic.js';
import fillomino from '../public/js/puzzles/fillomino/index.js';
import STAGES from '../public/js/puzzles/fillomino/stages.js';

// 小さい盤で、全部の埋め方を試して、解の数え上げが合っているか確かめる
function bruteCount(puzzle) {
    const n = puzzle.size * puzzle.size;
    let count = 0;
    const cells = puzzle.grid.slice();
    const go = (i) => {
        if (i === n) { if (judge(puzzle, { cells }).solved) count++; return; }
        if (cells[i] !== 0) return go(i + 1);
        for (let v = 1; v <= puzzle.max; v++) { cells[i] = v; go(i + 1); }
        cells[i] = 0;
    };
    go(0);
    return count;
}

describe('フィルオミノのロジック', () => {
    it('難しさごとの大きさ（やさしい5×5・ふつう7×7・むずかしい9×9）と、使う数字の最大', () => {
        expect(Object.fromEntries(Object.entries(SPECS).map(([k, v]) => [k, v.size]))).toEqual({ easy: 5, normal: 7, hard: 9 });
        for (const [difficulty, spec] of Object.entries(SPECS)) {
            const puzzle = generate(3, difficulty);
            expect(puzzle.grid).toHaveLength(spec.size * spec.size);
            expect(puzzle.max).toBe(spec.max);
            expect(Math.max(...puzzle.grid)).toBeLessThanOrEqual(spec.max);
        }
    });

    it('かたまりの数え方：同じ数字のつながりだけを数える', () => {
        const { sizes, values } = components(3, [1, 2, 2, 3, 3, 2, 0, 3, 3]);
        expect(sizes).toEqual([1, 3, 4]);
        expect(values).toEqual([1, 2, 3]);
    });

    it('解の数え上げ（0・1・2つ以上）が、総当たりと合う（3×3・4×4の小さな盤）', () => {
        const boards = [
            { size: 3, max: 3, grid: [1, 0, 0, 0, 0, 0, 0, 0, 3] },
            { size: 3, max: 3, grid: [0, 0, 0, 0, 0, 0, 0, 0, 0] },
            { size: 3, max: 3, grid: [3, 3, 3, 0, 0, 0, 1, 0, 0] },
            { size: 3, max: 3, grid: [2, 0, 2, 0, 0, 0, 0, 0, 0] }
        ];
        for (const puzzle of boards) {
            const total = bruteCount(puzzle);
            expect(Math.min(2, countSolutions(puzzle, 2).count)).toBe(Math.min(2, total));
        }
    });

    it('どの問題も解が1つで、その解はどのかたまりも数字と同じ大きさ', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3, 4, 5]) {
                const puzzle = generate(seed, difficulty);
                const { count, cells } = countSolutions(puzzle, 2);
                expect(count).toBe(1);
                const { sizes, values } = components(puzzle.size, cells);
                expect(sizes).toEqual(values);
                expect(judge(puzzle, { cells })).toEqual({ solved: true, errors: [] });
                // ヒントは答えと同じ数字
                puzzle.grid.forEach((g, i) => { if (g) expect(g).toBe(cells[i]); });
            }
        }
    });

    it('判定：大きすぎるかたまり・広がれないかたまりが、まちがいになる', () => {
        const puzzle = { size: 3, max: 3, grid: [2, 0, 0, 0, 0, 0, 0, 0, 0] };
        expect(judge(puzzle, { cells: [2, 2, 2, 0, 0, 0, 0, 0, 0] })).toEqual({ solved: false, errors: [0, 1, 2] });
        // 左上の 3 は、右も下も別の数字でふさがれている
        const dead = judge({ size: 3, max: 3, grid: [3, 0, 0, 0, 0, 0, 0, 0, 0] }, { cells: [3, 1, 0, 2, 0, 0, 0, 0, 0] });
        expect(dead.errors).toEqual([0]);
        expect(judge(puzzle, { cells: [2, 2, 0, 0, 0, 0, 0, 0, 0] }).errors).toEqual([]);
    });

    it('入力：ヒントのマスは変えられない・数字の範囲の外は無視する', () => {
        const puzzle = generate(2, 'easy');
        const state = fillomino.initialState(puzzle);
        const hinted = puzzle.grid.findIndex(g => g !== 0);
        const free = puzzle.grid.findIndex(g => g === 0);
        expect(fillomino.applyInput(puzzle, state, { type: 'set', cell: hinted, value: 0 })).toBe(state);
        const next = fillomino.applyInput(puzzle, state, { type: 'set', cell: free, value: 2 });
        expect(next.cells[free]).toBe(2);
        expect(state.cells[free]).toBe(0);
        for (const bad of [null, { type: 'x' }, { type: 'set', cell: -1, value: 1 }, { type: 'set', cell: free, value: puzzle.max + 1 }]) {
            expect(fillomino.applyInput(puzzle, state, bad)).toBe(state);
        }
    });

    it('ヒントを当て続ければ、どの難しさも解ける（空の状態から）', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const p = generate(4, difficulty);
            let state = fillomino.initialState(p);
            for (let step = 0; step < 100 && !fillomino.check(p, state).solved; step++) {
                const hint = fillomino.hint(p, state);
                expect(hint).not.toBeNull();
                state = fillomino.applyInput(p, state, hint.input);
            }
            expect(fillomino.check(p, state).solved).toBe(true);
        }
    });

    it('まちがった数字があれば、ヒントはそれを消すよう言う', () => {
        const puzzle = generate(2, 'normal');
        const answer = solutionCells(puzzle);
        const free = puzzle.grid.findIndex(g => g === 0);
        const wrong = answer[free] === 1 ? 2 : 1;
        const state = fillomino.applyInput(puzzle, fillomino.initialState(puzzle), { type: 'set', cell: free, value: wrong });
        expect(fillomino.hint(puzzle, state).input).toEqual({ type: 'set', cell: free, value: 0 });
    });

    it('ヒントの理屈：広がれるマスが1つだけなら、そこが同じ数字', () => {
        // 左上の 2 の右は 1 でふさがれている → 下のマスが 2
        const puzzle = { size: 3, max: 3, grid: [2, 1, 0, 0, 0, 0, 0, 0, 0] };
        const found = simpleDeduction(puzzle, puzzle.grid);
        expect(found).toMatchObject({ cell: 3, value: 2, rule: 'forced' });
    });

    it('ステージ：難しさごとに10面で、同じシードは同じ問題になり、どれも別の問題', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const seeds = STAGES[difficulty];
            expect(seeds).toHaveLength(10);
            expect(new Set(seeds.map(seed => JSON.stringify(generate(seed, difficulty)))).size).toBe(10);
        }
        expect(fillomino.stages).toHaveLength(30);
    });
});

describe('まちがいの一言', () => {

    it('解けた盤と、解いている途中の盤では、理由が出ない', () => {
        const puzzle = generate(3, 'easy');
        let state = fillomino.initialState(puzzle);
        for (let step = 0; step < 300 && !fillomino.check(puzzle, state).solved; step++) {
            expect(errorReason(puzzle, state)).toBeNull();
            state = fillomino.applyInput(puzzle, state, fillomino.hint(puzzle, state).input);
        }
        expect(fillomino.check(puzzle, state).solved).toBe(true);
        expect(errorReason(puzzle, state)).toBeNull();
    });

    it('破っている決まりを、1つだけ言う', () => {
        expect(errorReason({ size: 3 }, { cells: [2, 2, 2, 0, 0, 0, 0, 0, 0] })).toBe('数字より大きいかたまりがあります');
        expect(errorReason({ size: 3 }, { cells: [2, 1, 0, 1, 0, 0, 0, 0, 0] })).toBe('数字の大きさまで広がれません');
    });
});

describe('ヒントの理由', () => {
    it('最後まで、答えを見せずに理由を付けて正しい数字で進む', () => {
        for (const seed of [1, 2, 3]) {
            const puzzle = fillomino.generate(seed, 'hard');
            const answer = solutionCells(puzzle);
            let state = fillomino.initialState(puzzle);
            for (let i = 0; i < 100 && !fillomino.check(puzzle, state).solved; i++) {
                const { input, message } = fillomino.hint(puzzle, state);
                expect(message).not.toContain('答えを1つ示します');
                expect(input.value).toBe(answer[input.cell]);
                state = fillomino.applyInput(puzzle, state, input);
            }
            expect(fillomino.check(puzzle, state).solved).toBe(true);
        }
    });
});

describe('なぞりの入力', () => {
    const puzzle = generate(2, 'easy');
    const free = puzzle.grid.map((g, i) => (g === 0 ? i : -1)).filter(i => i >= 0);
    const hinted = puzzle.grid.findIndex(g => g !== 0);

    it('何マスかを1つの入力で書く・消す（1マスずつの形も通る）', () => {
        const start = fillomino.initialState(puzzle);
        const cells = free.slice(0, 3);
        const drawn = fillomino.applyInput(puzzle, start, { type: 'set', cells, value: 2 });
        expect(cells.map(c => drawn.cells[c])).toEqual([2, 2, 2]);
        const one = cells.reduce((s, cell) => fillomino.applyInput(puzzle, s, { type: 'set', cell, value: 2 }), start);
        expect(one).toEqual(drawn);
        expect(fillomino.applyInput(puzzle, drawn, { type: 'set', cells, value: 0 })).toEqual(start);
    });

    it('ヒントのマス・範囲の外が混じる入力と、何も変わらない入力は無視する', () => {
        const start = fillomino.initialState(puzzle);
        for (const cells of [[free[0], hinted], [free[0], -1], []]) {
            expect(fillomino.applyInput(puzzle, start, { type: 'set', cells, value: 2 })).toBe(start);
        }
    });
});
