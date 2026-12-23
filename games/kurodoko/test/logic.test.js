import { describe, it, expect } from 'vitest';
import {
    generate, countSolutions, violations, visibleCounts, judge, directDeductions, statusOf, solutionBlack, SPECS, BLACK, MARK, errorReason
} from '../public/js/puzzles/kurodoko/logic.js';
import kurodoko from '../public/js/puzzles/kurodoko/index.js';
import STAGES from '../public/js/puzzles/kurodoko/stages.js';

// 小さい盤で、黒の組み合わせを全部試して、解の数え上げが合っているか確かめる
function bruteCount(puzzle) {
    const n = puzzle.size * puzzle.size;
    let count = 0;
    for (let m = 0; m < 1 << n; m++) {
        const black = Array.from({ length: n }, (_, i) => (m >> i) & 1);
        const v = violations(puzzle, black);
        if (!v.adjacent.length && !v.wrongClues.length && !v.islands.length) count++;
    }
    return count;
}

const clueCount = (puzzle) => puzzle.grid.filter(g => g > 0).length;

describe('クロドコのロジック', () => {
    it('難しさごとの大きさ（やさしい5×5・ふつう7×7・むずかしい9×9）', () => {
        expect(Object.fromEntries(Object.entries(SPECS).map(([k, v]) => [k, v.size]))).toEqual({ easy: 5, normal: 7, hard: 9 });
        for (const [difficulty, spec] of Object.entries(SPECS)) expect(generate(3, difficulty).grid).toHaveLength(spec.size * spec.size);
    });

    it('見える数：自分を含め、上下左右に、黒か盤のはしの手前まで数える', () => {
        // 3×3：まん中の 5 は、黒がなければ 1+2+2。黒を1つ置くとその先が見えなくなる
        const puzzle = { size: 3, grid: [0, 0, 0, 0, 5, 0, 0, 0, 0] };
        expect(visibleCounts(puzzle, new Array(9).fill(0))[4]).toBe(5);
        expect(visibleCounts(puzzle, [0, 1, 0, 0, 0, 0, 0, 0, 0])[4]).toBe(4);
        expect(visibleCounts(puzzle, [0, 0, 0, 0, 0, 0, 0, 1, 0])[4]).toBe(4);
        expect(visibleCounts(puzzle, [0, 0, 0, 1, 0, 1, 0, 1, 0])[4]).toBe(2);
        // 黒になった数字のマスは 0
        expect(visibleCounts(puzzle, [0, 0, 0, 0, 1, 0, 0, 0, 0])[4]).toBe(0);
    });

    it('解の数え上げ（0・1・2つ以上）が、総当たりと合う（4×4の盤）', () => {
        const boards = [
            [0, 0, 0, 0, 0, 7, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            [3, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0, 0, 0, 0, 0, 2],
            [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 7],
            [2, 0, 0, 3, 0, 0, 0, 0, 0, 0, 5, 0, 0, 0, 0, 0],
            [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            [7, 7, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
        ];
        for (const grid of boards) {
            const puzzle = { size: 4, grid };
            const total = bruteCount(puzzle);
            const counted = countSolutions({ size: 4, grid }, 2);
            expect(Math.min(2, counted.count)).toBe(Math.min(2, total));
        }
    });

    it('どの問題も解が1つで、その解は3つの決まりを満たす。数字のマスは黒にならず、数字の数は目安ぐらい', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3, 4, 5, 6]) {
                const puzzle = generate(seed, difficulty);
                const { count, black } = countSolutions(puzzle, 2);
                expect(count).toBe(1);
                const v = violations(puzzle, black);
                expect([v.adjacent.length, v.wrongClues.length, v.islands.length]).toEqual([0, 0, 0]);
                puzzle.grid.forEach((g, i) => { if (g > 0) expect(black[i]).toBe(0); });
                const n = puzzle.size * puzzle.size;
                expect(clueCount(puzzle)).toBeGreaterThanOrEqual(3);
                expect(clueCount(puzzle)).toBeLessThan(n - black.filter(Boolean).length + 1);
            }
        }
    });

    it('同じシードは同じ問題、シードを変えれば別の問題', () => {
        for (const difficulty of Object.keys(SPECS)) {
            expect(generate(7, difficulty)).toEqual(generate(7, difficulty));
            expect(new Set([1, 2, 3, 4, 5].map(s => JSON.stringify(generate(s, difficulty)))).size).toBe(5);
        }
    });

    it('判定：黒の隣りあい・数字に届かない黒・つながっていない白をまちがいとして示す', () => {
        // 5×5：まん中の 9 は、黒がなければ縦横に全部見える
        const grid = new Array(25).fill(0);
        grid[12] = 9;
        const puzzle = { size: 5, grid };
        let state = kurodoko.initialState(puzzle);
        const mark = (cell, value) => { state = kurodoko.applyInput(puzzle, state, { type: 'mark', cell, value }); };
        mark(0, BLACK);
        mark(1, BLACK);
        expect(kurodoko.check(puzzle, state).errors).toEqual([0, 1]);
        // 9 の行・列に黒を置くと、見える数が足りなくなる（9 は黒を許さない）
        mark(0, 0);
        mark(1, 0);
        expect(kurodoko.check(puzzle, state).errors).toEqual([]);
        mark(7, BLACK);
        expect(kurodoko.check(puzzle, state).errors).toEqual([12]);
        mark(7, 0);
        // 見える数が数字を超えているだけなら、まだ、まちがいではない（黒を足せる）
        const small = { size: 5, grid: grid.map((g, i) => (i === 12 ? 3 : 0)) };
        expect(kurodoko.check(small, kurodoko.initialState(small)).errors).toEqual([]);
        // 白と決まった印だけで数字を超える：数字 3 の上に印が3つ
        let s2 = kurodoko.initialState(small);
        for (const c of [7, 2, 17]) s2 = kurodoko.applyInput(small, s2, { type: 'mark', cell: c, value: MARK });
        expect(kurodoko.check(small, s2).errors).toEqual([12]);
    });

    it('つながっていない白は、数字がすべて合っているときに、まちがいとして示す', () => {
        // 左上の 1 は、右と下を黒にすると合うが、そこだけ孤立する。右下の 9 は、黒を置かなければ合う
        const grid = new Array(25).fill(0);
        grid[0] = 1;
        grid[24] = 9;
        const puzzle = { size: 5, grid };
        let state = kurodoko.initialState(puzzle);
        state = kurodoko.applyInput(puzzle, state, { type: 'mark', cell: 1, value: BLACK });
        state = kurodoko.applyInput(puzzle, state, { type: 'mark', cell: 5, value: BLACK });
        const result = kurodoko.check(puzzle, state);
        expect(result.solved).toBe(false);
        expect(result.errors).toEqual([0]);
    });

    it('数字のマスは動かせない。入力は印を書き換えるだけで、元の状態を壊さない。おかしな入力は無視する', () => {
        const puzzle = generate(1, 'easy');
        const state = kurodoko.initialState(puzzle);
        const clue = puzzle.grid.findIndex(g => g > 0);
        const free = puzzle.grid.findIndex(g => g === 0);
        expect(kurodoko.applyInput(puzzle, state, { type: 'mark', cell: clue, value: 1 })).toBe(state);
        const next = kurodoko.applyInput(puzzle, state, { type: 'mark', cell: free, value: 1 });
        expect(state.marks[free]).toBe(0);
        expect(next.marks[free]).toBe(1);
        for (const bad of [null, { type: 'x' }, { type: 'mark', cell: -1, value: 1 }, { type: 'mark', cell: free, value: 7 }]) expect(kurodoko.applyInput(puzzle, state, bad)).toBe(state);
    });

    it('答えの黒を置けば解け、印は判定に使わない', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const puzzle = generate(2, difficulty);
            const answer = solutionBlack(puzzle);
            let state = kurodoko.initialState(puzzle);
            answer.forEach((b, i) => { if (b) state = kurodoko.applyInput(puzzle, state, { type: 'mark', cell: i, value: BLACK }); });
            expect(kurodoko.check(puzzle, state).solved).toBe(true);
            expect(judge(puzzle, state).errors).toEqual([]);
            // 白のマスに印を付けても変わらない
            const white = answer.findIndex((b, i) => !b && puzzle.grid[i] === 0);
            if (white >= 0) {
                const marked = kurodoko.applyInput(puzzle, state, { type: 'mark', cell: white, value: MARK });
                expect(kurodoko.check(puzzle, marked).solved).toBe(true);
            }
        }
    });

    it('ヒントは、理由の文つきで、決まるマスを示し、最後まで解ける', () => {
        const messages = new Set();
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3, 4]) {
                const p = generate(seed, difficulty);
                let state = kurodoko.initialState(p);
                for (let step = 0; step < 150 && !kurodoko.check(p, state).solved; step++) {
                    const hint = kurodoko.hint(p, state);
                    expect(hint.message).toMatch(/。|です|ます/);
                    messages.add(hint.message.replace(/[0-9]+/g, 'N').slice(0, 12));
                    state = kurodoko.applyInput(p, state, hint.input);
                }
                expect(kurodoko.check(p, state).solved).toBe(true);
            }
        }
        expect(messages.size).toBeGreaterThan(2);
    });

    it('ヒントの理屈：見える数が足りなければ白・もう見えてはいけなければ黒・黒のとなりは白', () => {
        // まん中の 9 は、上下左右が全部見えなければ届かない：となり2マスずつが白
        const center = new Array(25).fill(0);
        center[12] = 9;
        const puzzle = { size: 5, grid: center };
        const found = directDeductions(puzzle, statusOf(puzzle, new Array(25).fill(0)));
        for (const cell of [2, 7, 17, 22, 10, 11, 13, 14]) expect(found.some(d => d.cell === cell && d.value === 2 && d.rule === 'clue-white')).toBe(true);
        // 左上の 2 の右が白と決まれば、下は黒（これ以上見えてはいけない）
        const corner = new Array(25).fill(0);
        corner[0] = 2;
        const p2 = { size: 5, grid: corner };
        const marks = new Array(25).fill(0);
        marks[1] = MARK;
        expect(directDeductions(p2, statusOf(p2, marks)).some(d => d.rule === 'clue-black' && d.cell === 5 && d.value === 1)).toBe(true);
        // 黒のとなりは白
        const marks3 = new Array(25).fill(0);
        marks3[7] = BLACK;
        expect(directDeductions(p2, statusOf(p2, marks3)).some(d => d.rule === 'adjacent' && d.cell === 2)).toBe(true);
    });

    it('まちがった黒・印があれば、ヒントはそれを外すよう言う', () => {
        const puzzle = generate(2, 'normal');
        const answer = solutionBlack(puzzle);
        const white = answer.findIndex((b, i) => !b && puzzle.grid[i] === 0);
        const state = kurodoko.applyInput(puzzle, kurodoko.initialState(puzzle), { type: 'mark', cell: white, value: BLACK });
        expect(kurodoko.hint(puzzle, state).input).toEqual({ type: 'mark', cell: white, value: 0 });
        const black = answer.findIndex(b => b);
        const state2 = kurodoko.applyInput(puzzle, kurodoko.initialState(puzzle), { type: 'mark', cell: black, value: MARK });
        expect(kurodoko.hint(puzzle, state2).input).toEqual({ type: 'mark', cell: black, value: 0 });
    });

    it('ステージ：難しさごとに10面で、同じシードは同じ問題になり、どれも別の問題', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const seeds = STAGES[difficulty];
            expect(seeds).toHaveLength(10);
            expect(new Set(seeds.map(seed => JSON.stringify(generate(seed, difficulty)))).size).toBe(10);
        }
        expect(kurodoko.stages).toHaveLength(30);
    });

    it('遊び方の図：どの例も、検査で ok の例はまちがいがなく、ng の例はまちがいが示される', () => {
        for (const example of kurodoko.examples) {
            const { errors, solved } = kurodoko.check(example.puzzle, example.state);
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
        let state = kurodoko.initialState(puzzle);
        for (let step = 0; step < 300 && !kurodoko.check(puzzle, state).solved; step++) {
            expect(errorReason(puzzle, state)).toBeNull();
            state = kurodoko.applyInput(puzzle, state, kurodoko.hint(puzzle, state).input);
        }
        expect(kurodoko.check(puzzle, state).solved).toBe(true);
        expect(errorReason(puzzle, state)).toBeNull();
    });

    it('破っている決まりを、1つだけ言う', () => {
        expect(errorReason({ size: 3, grid: Array(9).fill(0) }, { marks: marks(9, [0, 1], []) })).toBe('黒が隣りあっています');
        expect(errorReason({ size: 3, grid: Array(9).fill(0).map((c, v) => (v === 4 ? 2 : c)) }, { marks: marks(9, [], [1, 3]) })).toBe('数字より多くのマスが見えています');
        expect(errorReason({ size: 3, grid: Array(9).fill(0).map((c, v) => (v === 4 ? 5 : c)) }, { marks: marks(9, [1], []) })).toBe('黒にさえぎられて、数字に届きません');
        expect(errorReason({ size: 3, grid: Array(9).fill(0) }, { marks: marks(9, [1, 3], []) })).toBe('白が分かれています');
    });
});
