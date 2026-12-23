import { describe, it, expect } from 'vitest';
import {
    generate, countSolutions, sumsOf, judge, lineStatus, directDeductions, statusOf, propagate, solutionFill, SPECS, errorReason
} from '../public/js/puzzles/kakurasu/logic.js';
import kakurasu from '../public/js/puzzles/kakurasu/index.js';
import STAGES from '../public/js/puzzles/kakurasu/stages.js';

// 小さい盤で、塗り方を全部試して、解の数え上げが合っているか確かめる
function bruteCount(puzzle) {
    const n = puzzle.size * puzzle.size;
    let count = 0;
    for (let m = 0; m < 1 << n; m++) {
        const fill = Array.from({ length: n }, (_, i) => (m >> i) & 1);
        const { rows, cols } = sumsOf(puzzle.size, fill);
        if (rows.every((v, i) => v === puzzle.rows[i]) && cols.every((v, i) => v === puzzle.cols[i])) count++;
    }
    return count;
}

describe('カクラスのロジック', () => {
    it('難しさごとの大きさ（やさしい4×4・ふつう6×6・むずかしい8×8）', () => {
        expect(Object.fromEntries(Object.entries(SPECS).map(([k, v]) => [k, v.size]))).toEqual({ easy: 4, normal: 6, hard: 8 });
        for (const [difficulty, spec] of Object.entries(SPECS)) {
            const puzzle = generate(3, difficulty);
            expect(puzzle.rows).toHaveLength(spec.size);
            expect(puzzle.cols).toHaveLength(spec.size);
        }
    });

    it('合計：行は塗ったマスの列の位置、列は行の位置を足す', () => {
        // 1 0 1 / 0 1 0 / 0 0 0 の 3×3
        const { rows, cols } = sumsOf(3, [1, 0, 1, 0, 1, 0, 0, 0, 0]);
        expect(rows).toEqual([4, 2, 0]);
        expect(cols).toEqual([1, 2, 1]);
    });

    it('解の数え上げが、総当たり（4×4）と合う', () => {
        for (let seed = 1; seed <= 12; seed++) {
            const size = 4;
            const random = (() => { let s = seed * 7919; return () => ((s = (s * 48271) % 2147483647) / 2147483647); })();
            const fill = Array.from({ length: 16 }, () => (random() < 0.5 ? 1 : 0));
            const puzzle = { size, ...sumsOf(size, fill) };
            const brute = bruteCount(puzzle);
            expect(countSolutions(puzzle, 100).count).toBe(brute);
            expect(countSolutions(puzzle, 2).count).toBe(Math.min(2, brute));
        }
    });

    it('どの難しさの問題も、解が1つ（総当たりでなく数え上げ）で、解の合計が数字と合う', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (let seed = 1; seed <= 8; seed++) {
                const puzzle = generate(seed, difficulty);
                const fill = solutionFill(puzzle);
                expect(fill).not.toBeNull();
                expect(sumsOf(puzzle.size, fill)).toEqual({ rows: puzzle.rows, cols: puzzle.cols });
            }
        }
    });

    it('判定：超えた行の塗りに「！」、届かなくなった行の印に「！」、合えば解けている', () => {
        const puzzle = { size: 4, rows: [4, 2, 5, 5], cols: [4, 6, 5, 3] };
        const over = judge(puzzle, { marks: [0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0] });
        expect(over.solved).toBe(false);
        expect(over.errors).toEqual(expect.arrayContaining([6, 7]));
        const short = judge(puzzle, { marks: [2, 0, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
        expect(short.errors).toEqual(expect.arrayContaining([0, 2, 3]));
        const marks = [1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 1, 0];
        expect(judge(puzzle, { marks }).solved).toBe(true);
        // 印は判定に使わない
        expect(judge(puzzle, { marks: marks.map((m, i) => (m === 0 && i % 2 ? 2 : m)) }).solved).toBe(true);
    });

    it('1手で決まる：残りが 0 なら残りは塗らない、全部塗る合計なら全部塗る', () => {
        const puzzle = { size: 3, rows: [0, 6, 3], cols: [5, 5, 2] };
        const d = directDeductions(puzzle, statusOf(puzzle, new Array(9).fill(0)));
        const byCell = Object.fromEntries(d.map(x => [x.cell, x]));
        expect(byCell[0].value).toBe(0);
        expect(byCell[0].rule).toBe('zero');
        expect(byCell[3].value).toBe(1);
        expect(byCell[3].rule).toBe('all');
    });

    it('矛盾する盤は、伝播が矛盾を見つける', () => {
        const puzzle = { size: 3, rows: [1, 1, 1], cols: [3, 0, 0] };
        expect(propagate(puzzle, statusOf(puzzle, new Array(9).fill(0))).contradiction).toBe(true);
    });

    it('ヒントを当て続ければ、どの難しさでも解ける（まちがいがあっても）', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const puzzle = generate(5, difficulty);
            let state = kakurasu.applyInput(puzzle, kakurasu.initialState(puzzle), { type: 'mark', cell: 0, value: solutionFill(puzzle)[0] ? 2 : 1 });
            for (let i = 0; i < 200 && !kakurasu.check(puzzle, state).solved; i++) state = kakurasu.applyInput(puzzle, state, kakurasu.hint(puzzle, state).input);
            expect(kakurasu.check(puzzle, state).solved).toBe(true);
            expect(lineStatus(puzzle, state.marks).every(s => s.ok)).toBe(true);
        }
    });

    it('ステージは、難しさごとに10面で、どの面も解が1つ', () => {
        for (const difficulty of Object.keys(SPECS)) {
            expect(STAGES[difficulty]).toHaveLength(10);
            for (const seed of STAGES[difficulty]) expect(countSolutions(generate(seed, difficulty), 2).count).toBe(1);
        }
    });
});

describe('まちがいの一言', () => {
    const marks = (n, ones = [], twos = []) => Array.from({ length: n }, (_, i) => (ones.includes(i) ? 1 : twos.includes(i) ? 2 : 0));

    it('解けた盤と、解いている途中の盤では、理由が出ない', () => {
        const puzzle = generate(3, 'easy');
        let state = kakurasu.initialState(puzzle);
        for (let step = 0; step < 300 && !kakurasu.check(puzzle, state).solved; step++) {
            expect(errorReason(puzzle, state)).toBeNull();
            state = kakurasu.applyInput(puzzle, state, kakurasu.hint(puzzle, state).input);
        }
        expect(kakurasu.check(puzzle, state).solved).toBe(true);
        expect(errorReason(puzzle, state)).toBeNull();
    });

    it('破っている決まりを、1つだけ言う', () => {
        expect(errorReason({ size: 3, rows: [1, 6, 6], cols: [6, 6, 6] }, { marks: marks(9, [1], []) })).toBe('塗ったマスの和が、数字を超えています');
        expect(errorReason({ size: 3, rows: [6, 0, 0], cols: [6, 6, 6] }, { marks: marks(9, [], [2]) })).toBe('数字に届かなくなった行か列があります');
    });
});
