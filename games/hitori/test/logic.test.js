import { describe, it, expect } from 'vitest';
import {
    generate, countSolutions, violations, judge, randomLatinSquare, directDeductions, statusOf, solutionBlack, SPECS, BLACK, MARK, errorReason
} from '../public/js/puzzles/hitori/logic.js';
import { createRandom } from '../public/js/random.js';
import hitori from '../public/js/puzzles/hitori/index.js';
import STAGES from '../public/js/puzzles/hitori/stages.js';

// 小さい盤で、黒の組み合わせを全部試して、解の数え上げが合っているか確かめる
function bruteCount(puzzle) {
    const n = puzzle.size * puzzle.size;
    let count = 0;
    for (let m = 0; m < 1 << n; m++) {
        const black = Array.from({ length: n }, (_, i) => (m >> i) & 1);
        const v = violations(puzzle, black);
        if (!v.adjacent.length && !v.dup.length && !v.islands.length) count++;
    }
    return count;
}

describe('ひとりにしてくれのロジック', () => {
    it('難しさごとの大きさ（やさしい5×5・ふつう7×7・むずかしい9×9）', () => {
        expect(Object.fromEntries(Object.entries(SPECS).map(([k, v]) => [k, v.size]))).toEqual({ easy: 5, normal: 7, hard: 9 });
        for (const [difficulty, spec] of Object.entries(SPECS)) expect(generate(3, difficulty).grid).toHaveLength(spec.size * spec.size);
    });

    it('ラテン方陣：どの行・列にも 1〜N が1つずつある', () => {
        for (const size of [4, 6, 9]) {
            const square = randomLatinSquare(size, createRandom(size));
            for (let k = 0; k < size; k++) {
                const row = Array.from({ length: size }, (_, c) => square[k * size + c]).sort((a, b) => a - b);
                const col = Array.from({ length: size }, (_, r) => square[r * size + k]).sort((a, b) => a - b);
                const all = Array.from({ length: size }, (_, i) => i + 1);
                expect(row).toEqual(all);
                expect(col).toEqual(all);
            }
        }
    });

    it('解の数え上げ（0・1・2つ以上）が、総当たりと合う（4×4の盤）', () => {
        const boards = [
            [1, 2, 2, 4, 3, 4, 1, 2, 2, 1, 4, 4, 4, 3, 2, 1],
            [1, 2, 3, 4, 2, 3, 4, 1, 3, 4, 1, 2, 4, 1, 2, 3],
            [1, 1, 2, 3, 2, 3, 3, 1, 3, 2, 1, 1, 1, 4, 4, 2],
            [2, 2, 2, 2, 2, 2, 2, 2, 1, 2, 3, 4, 4, 3, 2, 1]
        ];
        for (const grid of boards) {
            const puzzle = { size: 4, grid };
            const total = bruteCount(puzzle);
            // 数え上げは「0・1・2つ以上」を正しく分ける（余分な黒を足した解の組み合わせは、全部は数えない）
            expect(Math.min(2, countSolutions(puzzle, 2).count)).toBe(Math.min(2, total));
        }
    });

    it('どの問題も解が1つで、その解は3つの決まりを満たす。黒は隣りあわない', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3, 4, 5]) {
                const puzzle = generate(seed, difficulty);
                const { count, black } = countSolutions(puzzle, 2);
                expect(count).toBe(1);
                const v = violations(puzzle, black);
                expect([v.adjacent.length, v.dup.length, v.islands.length]).toEqual([0, 0, 0]);
                // どの黒も、黒でない同じ行・列のマスと同じ数字（重なりを消すための黒）
                black.forEach((b, i) => {
                    if (!b) return;
                    const size = puzzle.size;
                    const peers = [];
                    for (let k = 0; k < size; k++) peers.push(Math.floor(i / size) * size + k, k * size + (i % size));
                    expect(peers.some(p => p !== i && !black[p] && puzzle.grid[p] === puzzle.grid[i])).toBe(true);
                });
            }
        }
    });

    it('3つの決まりの判定：黒の隣りあい・印のマスの重なり・つながっていない白をまちがいとして示す', () => {
        const puzzle = { size: 4, grid: [1, 2, 2, 4, 3, 4, 1, 2, 2, 1, 4, 4, 4, 3, 2, 1] };
        let state = hitori.initialState(puzzle);
        const mark = (cell, value) => { state = hitori.applyInput(puzzle, state, { type: 'mark', cell, value }); };
        mark(1, BLACK);
        mark(2, BLACK);
        expect(hitori.check(puzzle, state).errors).toEqual([1, 2]);
        mark(1, 0);
        expect(hitori.check(puzzle, state).errors).toEqual([]);
        // 印をつけた2つの 2 が同じ行に残る
        mark(2, 0);
        mark(1, MARK);
        mark(2, MARK);
        expect(hitori.check(puzzle, state).errors).toEqual([1, 2]);
        // 黒にしたマスの数字は、重なりに数えない。印は判定に使わない
        mark(2, BLACK);
        mark(11, BLACK);
        const result = hitori.check(puzzle, state);
        expect(result.errors).toEqual([]);
        expect(result.solved).toBe(true);
        expect(judge(puzzle, { marks: state.marks.map(m => (m === MARK ? 0 : m)) }).solved).toBe(true);
    });

    it('入力は印を書き換えるだけで、元の状態を壊さない。おかしな入力は無視する', () => {
        const puzzle = generate(1, 'easy');
        const state = hitori.initialState(puzzle);
        const next = hitori.applyInput(puzzle, state, { type: 'mark', cell: 3, value: 1 });
        expect(state.marks[3]).toBe(0);
        expect(next.marks[3]).toBe(1);
        for (const bad of [null, { type: 'x' }, { type: 'mark', cell: -1, value: 1 }, { type: 'mark', cell: 3, value: 7 }]) expect(hitori.applyInput(puzzle, state, bad)).toBe(state);
    });

    it('ヒントは、理由の文つきで、決まるマスを示す（黒のとなりは白・同じ数字・つながり）', () => {
        const puzzle = generate(2, 'normal');
        const messages = new Set();
        for (const seed of [1, 2, 3, 4, 5, 6]) {
            const p = generate(seed, 'normal');
            let state = hitori.initialState(p);
            for (let step = 0; step < 100 && !hitori.check(p, state).solved; step++) {
                const hint = hitori.hint(p, state);
                expect(hint.message).toMatch(/。|です|ます/);
                messages.add(hint.message.replace(/[0-9]+/g, 'N').slice(0, 12));
                state = hitori.applyInput(p, state, hint.input);
            }
            expect(hitori.check(p, state).solved).toBe(true);
        }
        void puzzle;
        expect(messages.size).toBeGreaterThan(2);
    });

    it('ヒントの理屈：両はしが同じ数字ならまん中は白、並んだ数字と同じ数字はもう片方が黒', () => {
        const puzzle = { size: 5, grid: [3, 1, 3, 4, 5, 1, 2, 4, 5, 3, 2, 4, 5, 3, 1, 4, 5, 1, 2, 2, 5, 3, 4, 1, 1] };
        const found = directDeductions(puzzle, statusOf(new Array(25).fill(0)));
        expect(found.some(d => d.rule === 'sandwich' && d.cell === 1)).toBe(true);
        const pair = { size: 4, grid: [2, 2, 1, 2, 1, 3, 4, 3, 3, 4, 2, 1, 4, 1, 3, 4] };
        expect(directDeductions(pair, statusOf(new Array(16).fill(0))).some(d => d.rule === 'pair' && d.cell === 3 && d.value === 1)).toBe(true);
    });

    it('まちがった黒・印があれば、ヒントはそれを外すよう言う', () => {
        const puzzle = generate(2, 'normal');
        const answer = solutionBlack(puzzle);
        const white = answer.findIndex(b => !b);
        const state = hitori.applyInput(puzzle, hitori.initialState(puzzle), { type: 'mark', cell: white, value: BLACK });
        expect(hitori.hint(puzzle, state).input).toEqual({ type: 'mark', cell: white, value: 0 });
        const black = answer.findIndex(b => b);
        const state2 = hitori.applyInput(puzzle, hitori.initialState(puzzle), { type: 'mark', cell: black, value: MARK });
        expect(hitori.hint(puzzle, state2).input).toEqual({ type: 'mark', cell: black, value: 0 });
    });

    it('ステージ：難しさごとに10面で、同じシードは同じ問題になり、どれも別の問題', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const seeds = STAGES[difficulty];
            expect(seeds).toHaveLength(10);
            expect(new Set(seeds.map(seed => JSON.stringify(generate(seed, difficulty)))).size).toBe(10);
        }
        expect(hitori.stages).toHaveLength(30);
    });
});

describe('まちがいの一言', () => {
    const marks = (n, ones = [], twos = []) => Array.from({ length: n }, (_, i) => (ones.includes(i) ? 1 : twos.includes(i) ? 2 : 0));

    it('解けた盤と、解いている途中の盤では、理由が出ない', () => {
        const puzzle = generate(3, 'easy');
        let state = hitori.initialState(puzzle);
        for (let step = 0; step < 300 && !hitori.check(puzzle, state).solved; step++) {
            expect(errorReason(puzzle, state)).toBeNull();
            state = hitori.applyInput(puzzle, state, hitori.hint(puzzle, state).input);
        }
        expect(hitori.check(puzzle, state).solved).toBe(true);
        expect(errorReason(puzzle, state)).toBeNull();
    });

    it('破っている決まりを、1つだけ言う', () => {
        expect(errorReason({ size: 3, grid: [1, 2, 3, 2, 3, 1, 3, 1, 2] }, { marks: marks(9, [0, 1], []) })).toBe('黒が隣りあっています');
        expect(errorReason({ size: 3, grid: [1, 1, 2, 2, 3, 1, 3, 2, 3] }, { marks: marks(9, [], [0, 1]) })).toBe('印のマスで、同じ数字が重なっています');
        expect(errorReason({ size: 3, grid: [1, 2, 3, 2, 3, 1, 3, 1, 2] }, { marks: marks(9, [1, 3], []) })).toBe('白が分かれています');
    });
});
