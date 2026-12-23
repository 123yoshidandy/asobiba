import { describe, it, expect } from 'vitest';
import {
    generate, countSolutions, violations, ringRuns, judge, solutionBlack, directDeductions, statusOf, SPECS, BLACK, errorReason
} from '../public/js/puzzles/tapa/logic.js';
import tapa from '../public/js/puzzles/tapa/index.js';
import STAGES from '../public/js/puzzles/tapa/stages.js';

// 小さい盤で、黒の組み合わせを全部試して、解の数え上げが合っているか確かめる
function bruteCount(puzzle) {
    const n = puzzle.size * puzzle.size;
    let count = 0;
    for (let m = 1; m < 1 << n; m++) {
        const black = Array.from({ length: n }, (_, i) => (m >> i) & 1);
        const v = violations(puzzle, black);
        if (!v.wrongClues.length && !v.blocks.length && v.groups.length === 1) count++;
    }
    return count;
}

const clueCount = (puzzle) => puzzle.clues.filter(Array.isArray).length;

describe('タパのロジック', () => {
    it('難しさごとの大きさ（やさしい5×5・ふつう7×7・むずかしい9×9）', () => {
        expect(Object.fromEntries(Object.entries(SPECS).map(([k, v]) => [k, v.size]))).toEqual({ easy: 5, normal: 7, hard: 9 });
        for (const [difficulty, spec] of Object.entries(SPECS)) expect(generate(3, difficulty).clues).toHaveLength(spec.size * spec.size);
    });

    it('まわりの黒の連続の長さ：上から時計まわりに1周して、続いている黒を数える（盤の外は白）', () => {
        const size = 3;
        const at = (cells) => Array.from({ length: 9 }, (_, i) => (cells.includes(i) ? 1 : 0));
        const puzzle = { size };
        expect(ringRuns(puzzle, at([]), 4)).toEqual([0]);
        expect(ringRuns(puzzle, at([0, 1, 2]), 4)).toEqual([3]);
        // 1・5 は、間の 2 が白なので、つながらない。1・2 は続く
        expect(ringRuns(puzzle, at([1, 5]), 4)).toEqual([1, 1]);
        expect(ringRuns(puzzle, at([1, 2]), 4)).toEqual([2]);
        expect(ringRuns(puzzle, at([0, 5]), 4)).toEqual([1, 1]);
        // 左上 0 から、左 3 と上 1 の連続（時計まわりで、左上をはさんでつながる）
        expect(ringRuns(puzzle, at([3, 0, 1]), 4)).toEqual([3]);
        expect(ringRuns(puzzle, at([0, 1, 2, 5, 8, 7, 6, 3]), 4)).toEqual([8]);
        expect(ringRuns(puzzle, at([1, 3, 5, 7]), 4)).toEqual([1, 1, 1, 1]);
        // 隅のマスのまわりは、盤の外が白
        expect(ringRuns(puzzle, at([1, 3, 4]), 0)).toEqual([3]);
        expect(ringRuns(puzzle, at([1, 3]), 0)).toEqual([1, 1]);
    });

    it('解の数え上げ（0・1・2つ以上）が、総当たりと合う（4×4の盤）', () => {
        const none = 0;
        const boards = [
            [none, none, none, none, none, [8], none, none, none, none, none, none, none, none, none, none],
            [[3], none, none, none, none, none, [2], none, none, none, none, none, none, none, none, [1]],
            [[1, 2], none, none, none, none, none, none, none, none, none, none, none, none, none, none, [0]],
            [[0], none, none, [1], none, none, [4], none, none, none, none, none, none, none, none, none],
            Array(16).fill(none),
            [[1], [1], [2], none, none, none, none, none, none, none, none, none, none, none, [3], [0]]
        ];
        for (const clues of boards) {
            const puzzle = { size: 4, clues };
            const total = bruteCount(puzzle);
            const counted = countSolutions({ size: 4, clues }, 2);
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
                expect(v.wrongClues).toEqual([]);
                expect(v.blocks).toEqual([]);
                expect(v.groups).toHaveLength(1);
                puzzle.clues.forEach((clue, i) => { if (Array.isArray(clue)) expect(black[i]).toBe(0); });
                const n = puzzle.size * puzzle.size;
                expect(clueCount(puzzle)).toBeGreaterThan(2);
                expect(clueCount(puzzle)).toBeLessThan(n * 0.7);
            }
        }
    });

    it('判定：正しい解は solved、黒が2×2・黒が分かれる・数字が合わない状態は errors が付く', () => {
        const puzzle = generate(4, 'easy');
        const answer = solutionBlack(puzzle);
        const solved = { marks: answer.map(b => (b ? BLACK : 0)) };
        expect(judge(puzzle, solved)).toEqual({ solved: true, errors: [] });
        // 数字のまわりに、解にない黒を足すと、合わない
        const extra = answer.findIndex((b, i) => !b && !Array.isArray(puzzle.clues[i]));
        const worse = { marks: solved.marks.slice() };
        worse.marks[extra] = BLACK;
        expect(judge(puzzle, worse).solved).toBe(false);
        // 2×2
        const block = { marks: new Array(25).fill(0) };
        for (const i of [0, 1, 5, 6]) block.marks[i] = BLACK;
        const small = { size: 5, clues: new Array(25).fill(0) };
        expect(judge(small, block).errors).toEqual([0, 1, 5, 6]);
        // 空きだけでは solved にならない
        expect(judge(puzzle, tapa.initialState(puzzle)).solved).toBe(false);
    });

    it('数字のマスは動かせない。印（白）は判定に使わない', () => {
        const puzzle = generate(2, 'easy');
        const state = tapa.initialState(puzzle);
        const clue = puzzle.clues.findIndex(Array.isArray);
        expect(tapa.applyInput(puzzle, state, { type: 'mark', cell: clue, value: 1 })).toBe(state);
        const answer = solutionBlack(puzzle);
        const marks = answer.map((b, i) => (b ? BLACK : Array.isArray(puzzle.clues[i]) ? 0 : 2));
        expect(judge(puzzle, { marks }).solved).toBe(true);
    });

    it('ヒントを当て続けると、空の状態から、まちがいのある状態からも、解ける', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const puzzle = generate(5, difficulty);
            let state = tapa.initialState(puzzle);
            // まちがいを1つ入れる
            const answer = solutionBlack(puzzle);
            const wrong = answer.findIndex((b, i) => !b && !Array.isArray(puzzle.clues[i]));
            state = tapa.applyInput(puzzle, state, { type: 'mark', cell: wrong, value: 1 });
            let steps = 0;
            while (!tapa.check(puzzle, state).solved && steps < 300) {
                const hint = tapa.hint(puzzle, state);
                expect(hint.message.length).toBeGreaterThan(5);
                state = tapa.applyInput(puzzle, state, hint.input);
                steps++;
            }
            expect(tapa.check(puzzle, state).solved).toBe(true);
        }
    });

    it('理屈で決まるマスは、解と合っている', () => {
        for (const seed of [1, 2, 3]) {
            const puzzle = generate(seed, 'normal');
            const answer = solutionBlack(puzzle);
            const list = directDeductions(puzzle, statusOf(puzzle, new Array(puzzle.size ** 2).fill(0)));
            for (const d of list) expect(d.value === 1).toBe(Boolean(answer[d.cell]));
        }
    });

    it('同じシードなら同じ問題', () => {
        expect(generate(9, 'hard')).toEqual(generate(9, 'hard'));
        expect(generate(9, 'hard')).not.toEqual(generate(10, 'hard'));
    });

    it('ステージは難しさごとに10面で、同じ面が重ならない', () => {
        for (const difficulty of Object.keys(SPECS)) {
            expect(STAGES[difficulty]).toHaveLength(10);
            const keys = STAGES[difficulty].map(seed => JSON.stringify(generate(seed, difficulty)));
            expect(new Set(keys).size).toBe(10);
        }
        expect(tapa.stages).toHaveLength(30);
    });
});

describe('まちがいの一言', () => {
    const marks = (n, ones = [], twos = []) => Array.from({ length: n }, (_, i) => (ones.includes(i) ? 1 : twos.includes(i) ? 2 : 0));

    it('解けた盤と、解いている途中の盤では、理由が出ない', () => {
        const puzzle = generate(3, 'easy');
        let state = tapa.initialState(puzzle);
        for (let step = 0; step < 300 && !tapa.check(puzzle, state).solved; step++) {
            expect(errorReason(puzzle, state)).toBeNull();
            state = tapa.applyInput(puzzle, state, tapa.hint(puzzle, state).input);
        }
        expect(tapa.check(puzzle, state).solved).toBe(true);
        expect(errorReason(puzzle, state)).toBeNull();
    });

    it('破っている決まりを、1つだけ言う', () => {
        expect(errorReason({ size: 3, clues: Array(9).fill(null) }, { marks: marks(9, [0, 1, 3, 4], []) })).toBe('黒が2×2になっています');
        expect(errorReason({ size: 3, clues: Array.from({ length: 9 }, (_, i) => (i === 4 ? [8] : null)) }, { marks: marks(9, [], [0]) })).toBe('数字と黒の並びが合いません');
        expect(errorReason({ size: 3, clues: Array(9).fill(null) }, { marks: marks(9, [0, 8], [1, 2, 3, 4, 5, 6, 7]) })).toBe('黒がつながらなくなっています');
    });
});
