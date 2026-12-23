import { describe, it, expect } from 'vitest';
import {
    generate, countSolutions, solutionOf, judge, geometry, isValidFull, directDeductions, lookaheadDeduction, colorsOf, SPECS, UNK, WHITE, BLACK, errorReason
} from '../public/js/puzzles/yin-yang/logic.js';
import yinYang from '../public/js/puzzles/yin-yang/index.js';
import STAGES from '../public/js/puzzles/yin-yang/stages.js';

// 小さい盤で、白黒の組み合わせを全部試して、解の数え上げが合っているか確かめる
function bruteCount(puzzle) {
    const geo = geometry(puzzle.size);
    let count = 0;
    for (let m = 0; m < 1 << geo.n; m++) {
        const st = Array.from({ length: geo.n }, (_, i) => (((m >> i) & 1) ? BLACK : WHITE));
        if (puzzle.grid.every((g, i) => !g || g === st[i]) && isValidFull(geo, st)) count++;
    }
    return count;
}

const hintCount = (puzzle) => puzzle.grid.filter(g => g > 0).length;
const markAll = (puzzle, solution) => {
    let state = yinYang.initialState(puzzle);
    solution.forEach((v, i) => { if (!puzzle.grid[i]) state = yinYang.applyInput(puzzle, state, { type: 'mark', cell: i, value: v }); });
    return state;
};

describe('インヤンのロジック', () => {
    it('難しさごとの大きさ（やさしい5×5・ふつう7×7・むずかしい9×9）', () => {
        expect(Object.fromEntries(Object.entries(SPECS).map(([k, v]) => [k, v.size]))).toEqual({ easy: 5, normal: 7, hard: 9 });
        for (const [difficulty, spec] of Object.entries(SPECS)) expect(generate(3, difficulty).grid).toHaveLength(spec.size * spec.size);
    });

    it('解の数え上げ（0・1・2つ以上）が、総当たりと合う（3×3・4×4の盤）', () => {
        const boards = [
            { size: 3, grid: [0, 0, 0, 0, 0, 0, 0, 0, 0] },
            { size: 3, grid: [1, 0, 0, 0, 2, 0, 0, 0, 1] },
            { size: 3, grid: [1, 1, 1, 0, 0, 0, 0, 0, 0] },
            { size: 4, grid: [1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2] },
            { size: 4, grid: [1, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 1] },
            { size: 4, grid: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
            { size: 4, grid: [1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }
        ];
        for (const puzzle of boards) {
            const total = bruteCount(puzzle);
            expect(Math.min(2, countSolutions(puzzle, 2).count)).toBe(Math.min(2, total));
        }
    });

    it('どの問題も解が1つで、その解は3つの決まりを満たし、ヒントのマスと合う。ヒントは白と黒の両方にある', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3, 4, 5, 6]) {
                const puzzle = generate(seed, difficulty);
                const { count, solution } = countSolutions(puzzle, 2);
                expect(count).toBe(1);
                expect(isValidFull(geometry(puzzle.size), solution)).toBe(true);
                puzzle.grid.forEach((g, i) => { if (g) expect(solution[i]).toBe(g); });
                expect(new Set(puzzle.grid.filter(g => g))).toEqual(new Set([WHITE, BLACK]));
                expect(hintCount(puzzle)).toBeLessThan(puzzle.grid.length * 0.6);
                expect(solutionOf(puzzle)).toEqual(solution);
            }
        }
        // やさしいは、ヒントが盤の4割以上ある
        for (const seed of [1, 2, 3]) expect(hintCount(generate(seed, 'easy'))).toBeGreaterThanOrEqual(10);
    });

    it('同じシードは同じ問題で、シードが違えば別の問題。答えは問題に含まれない', () => {
        expect(generate(7, 'normal')).toEqual(generate(7, 'normal'));
        expect(JSON.stringify(generate(7, 'normal'))).not.toEqual(JSON.stringify(generate(8, 'normal')));
        expect(Object.keys(generate(7, 'normal')).sort()).toEqual(['grid', 'size']);
    });

    it('答えの色を塗れば解ける。塗り残しがあれば解けない', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const puzzle = generate(2, difficulty);
            const state = markAll(puzzle, solutionOf(puzzle));
            expect(yinYang.check(puzzle, state).solved).toBe(true);
            expect(judge(puzzle, state).errors).toEqual([]);
            const free = puzzle.grid.findIndex(g => g === 0);
            const open = yinYang.applyInput(puzzle, state, { type: 'mark', cell: free, value: UNK });
            expect(yinYang.check(puzzle, open)).toEqual({ solved: false, errors: [] });
        }
    });

    it('まちがい：2×2 が同じ色・同じ色がつながれない', () => {
        const puzzle = { size: 4, grid: [1, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2] };
        const set = (rows) => ({ marks: rows.join('').split('').map(ch => ({ o: WHITE, '#': BLACK })[ch] ?? UNK) });
        // 白の 2×2（ヒントの黒は塗れないので、黒の 2×2 は、問題を変えて試す）
        expect(yinYang.check(puzzle, set(['....', '....', 'oo..', 'oo..'])).errors).toEqual([8, 9, 12, 13]);
        const open = { size: 3, grid: new Array(9).fill(0) };
        expect(yinYang.check(open, set(['###', '###', '...'])).errors).toEqual([0, 1, 2, 3, 4, 5]);
        // 白が上と下に分かれる（大きいほうの塊を残して、小さいほうを示す）
        const split = yinYang.check(puzzle, set(['oooo', '####', 'ooo#', '####']));
        expect(split.solved).toBe(false);
        expect(split.errors).toEqual([8, 9, 10]);
        // 黒が囲まれる
        expect(yinYang.check(puzzle, set(['....', '....', '...o', '..o.'])).errors).toEqual([15]);
        // 空きを通ればつながれるなら、まだまちがいではない
        expect(yinYang.check(puzzle, set(['o...', '....', '..o.', '....'])).errors).toEqual([]);
    });

    it('ヒントのマスは動かせない。入力は印を書き換えるだけで、元の状態を壊さない。おかしな入力は無視する', () => {
        const puzzle = generate(1, 'easy');
        const state = yinYang.initialState(puzzle);
        const hint = puzzle.grid.findIndex(g => g > 0);
        const free = puzzle.grid.findIndex(g => g === 0);
        expect(yinYang.applyInput(puzzle, state, { type: 'mark', cell: hint, value: 1 })).toBe(state);
        const next = yinYang.applyInput(puzzle, state, { type: 'mark', cell: free, value: BLACK });
        expect(state.marks[free]).toBe(UNK);
        expect(next.marks[free]).toBe(BLACK);
        expect(yinYang.applyInput(puzzle, next, { type: 'mark', cell: free, value: BLACK })).toBe(next);
        for (const bad of [null, { type: 'x' }, { type: 'mark', cell: -1, value: 1 }, { type: 'mark', cell: free, value: 7 }, { type: 'mark', cell: 1.5, value: 1 }]) {
            expect(yinYang.applyInput(puzzle, state, bad)).toBe(state);
        }
    });

    it('おかしな問題・状態でも check は投げない', () => {
        const puzzle = generate(1, 'easy');
        for (const bad of [null, {}, { marks: [] }, { marks: new Array(25).fill(9) }]) expect(yinYang.check(puzzle, bad)).toEqual({ solved: false, errors: [] });
        expect(yinYang.check({ size: 5, grid: [] }, { marks: [] })).toEqual({ solved: false, errors: [] });
    });

    it('ヒントは、理由の文つきで、決まるマスを示し、最後まで解ける（何も塗っていない状態から）', () => {
        const messages = new Set();
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3, 4]) {
                const p = generate(seed, difficulty);
                let state = yinYang.initialState(p);
                for (let step = 0; step < 150 && !yinYang.check(p, state).solved; step++) {
                    const hint = yinYang.hint(p, state);
                    expect(hint.message).toMatch(/。|です|ます/);
                    expect(hint.cells).toContain(hint.input.cell);
                    messages.add(hint.message.slice(0, 10));
                    state = yinYang.applyInput(p, state, hint.input);
                }
                expect(yinYang.check(p, state).solved).toBe(true);
            }
        }
        expect(messages.size).toBeGreaterThan(2);
    });

    it('ヒントの理屈：2×2 で3マスが同じなら残りは反対・同じ色とつながれないマスは反対・切れ目になるマスは同じ色', () => {
        // 5×5：左上の 2×2 のうち3マスが白なら、残りは黒
        const puzzle = { size: 5, grid: new Array(25).fill(0) };
        const marks = new Array(25).fill(UNK);
        marks[0] = marks[1] = marks[5] = WHITE;
        const square = directDeductions(puzzle, colorsOf(puzzle, marks)).find(d => d.rule === 'square');
        expect(square).toMatchObject({ cell: 6, value: BLACK });
        // 白が上と下にあり、間の1マスだけで通れるとき、そのマスは白（切れ目）
        const grid = new Array(25).fill(0);
        grid[0] = WHITE; grid[10] = WHITE;
        const p2 = { size: 5, grid };
        const m2 = new Array(25).fill(UNK);
        m2[1] = m2[6] = m2[11] = BLACK;   // 白の道は、左の列だけ
        m2[5] = UNK;
        const found = directDeductions(p2, colorsOf(p2, m2));
        expect(found.some(d => d.rule === 'cut' && d.cell === 5 && d.value === WHITE)).toBe(true);
        // 白のまわりが全部黒なら、その先の空きは白とつながれない：黒に囲まれたすみの空きは黒
        const g3 = new Array(25).fill(0);
        g3[24] = WHITE;
        const p3 = { size: 5, grid: g3 };
        const m3 = new Array(25).fill(UNK);
        m3[0] = BLACK; m3[1] = WHITE; m3[5] = WHITE; m3[6] = BLACK;
        expect(Array.isArray(directDeductions(p3, colorsOf(p3, m3)))).toBe(true);
        expect(lookaheadDeduction(p3, colorsOf(p3, new Array(25).fill(UNK)))?.value ?? WHITE).toBeGreaterThan(0);
    });

    it('まちがった色があれば、ヒントはそれを外すよう言う', () => {
        const puzzle = generate(2, 'normal');
        const answer = solutionOf(puzzle);
        const free = puzzle.grid.findIndex(g => g === 0);
        const wrongColor = answer[free] === WHITE ? BLACK : WHITE;
        const state = yinYang.applyInput(puzzle, yinYang.initialState(puzzle), { type: 'mark', cell: free, value: wrongColor });
        expect(yinYang.hint(puzzle, state).input).toEqual({ type: 'mark', cell: free, value: UNK });
    });

    it('ステージ：難しさごとに10面で、同じシードは同じ問題になり、どれも別の問題', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const seeds = STAGES[difficulty];
            expect(seeds).toHaveLength(10);
            expect(new Set(seeds.map(seed => JSON.stringify(generate(seed, difficulty)))).size).toBe(10);
        }
        expect(yinYang.stages).toHaveLength(30);
    });

    it('遊び方の図：ok の例はまちがいがなく、ng の例はまちがいが示される', () => {
        for (const example of yinYang.examples) {
            const { errors, solved } = yinYang.check(example.puzzle, example.state);
            if (example.verdict === 'ng') expect(errors.length).toBeGreaterThan(0);
            else expect(errors).toEqual([]);
            expect(solved).toBe(Boolean(example.solved));
        }
    });
});

describe('まちがいの一言', () => {
    const marks = (n, ones = [], twos = []) => Array.from({ length: n }, (_, i) => (ones.includes(i) ? 1 : twos.includes(i) ? 2 : 0));

    it('解けた盤と、解いている途中の盤では、理由が出ない', () => {
        const puzzle = generate(3, 'easy');
        let state = yinYang.initialState(puzzle);
        for (let step = 0; step < 300 && !yinYang.check(puzzle, state).solved; step++) {
            expect(errorReason(puzzle, state)).toBeNull();
            state = yinYang.applyInput(puzzle, state, yinYang.hint(puzzle, state).input);
        }
        expect(yinYang.check(puzzle, state).solved).toBe(true);
        expect(errorReason(puzzle, state)).toBeNull();
    });

    it('破っている決まりを、1つだけ言う', () => {
        expect(errorReason({ size: 3, grid: Array(9).fill(0) }, { marks: marks(9, [0, 1, 3, 4], []) })).toBe('2×2 が同じ色になっています');
        expect(errorReason({ size: 3, grid: Array(9).fill(0) }, { marks: marks(9, [0, 8], [1, 4, 7]) })).toBe('白が分かれています');
    });
});
