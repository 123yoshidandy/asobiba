import { describe, it, expect } from 'vitest';
import {
    generate, countSolutions, violations, judge, directDeductions, statusOf, solutionBlack, SPECS, BLACK, MARK, errorReason
} from '../public/js/puzzles/norinori/logic.js';
import norinori from '../public/js/puzzles/norinori/index.js';
import STAGES from '../public/js/puzzles/norinori/stages.js';

// 小さい盤で、黒の組み合わせを全部試して、解の数え上げが合っているか確かめる
function bruteCount(puzzle) {
    const n = puzzle.size * puzzle.size;
    let count = 0;
    for (let m = 0; m < 1 << n; m++) {
        const black = Array.from({ length: n }, (_, i) => (m >> i) & 1);
        const v = violations(puzzle, black);
        if (!v.over.length && !v.short.length && !v.crowded.length && !v.lonely.length) count++;
    }
    return count;
}

const BOARD = { size: 4, regions: [0, 0, 0, 0, 0, 0, 0, 1, 2, 2, 1, 1, 2, 2, 2, 2] };

describe('のりのりのロジック', () => {
    it('難しさごとの大きさ（やさしい5×5・ふつう7×7・むずかしい8×8）', () => {
        expect(Object.fromEntries(Object.entries(SPECS).map(([k, v]) => [k, v.size]))).toEqual({ easy: 5, normal: 7, hard: 8 });
        for (const [difficulty, spec] of Object.entries(SPECS)) expect(generate(3, difficulty).regions).toHaveLength(spec.size * spec.size);
    });

    it('解の数え上げが、総当たりと合う（4×4の盤・領域の分け方3通り）', () => {
        const boards = [
            BOARD,
            { size: 4, regions: [0, 0, 1, 1, 0, 0, 1, 1, 2, 2, 3, 3, 2, 2, 3, 3] },
            { size: 4, regions: [0, 1, 1, 1, 0, 0, 1, 2, 0, 2, 2, 2, 3, 3, 3, 2] }
        ];
        for (const puzzle of boards) {
            const total = bruteCount(puzzle);
            expect(countSolutions(puzzle, 1000).count).toBe(total);
            expect(Math.min(2, countSolutions(puzzle, 2).count)).toBe(Math.min(2, total));
        }
    });

    it('どの問題も解が1つで、その解は決まりを満たす（領域の黒は2つ・黒のとなりの黒は1つ）。領域はつながっている', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3, 4, 5]) {
                const puzzle = generate(seed, difficulty);
                const { count, black } = countSolutions(puzzle, 2);
                expect(count).toBe(1);
                const v = violations(puzzle, black);
                expect([v.over.length, v.short.length, v.crowded.length, v.lonely.length]).toEqual([0, 0, 0, 0]);
                const regions = new Set(puzzle.regions);
                expect(regions.size).toBe(Math.max(...puzzle.regions) + 1);
                // 領域は縦横につながっている
                for (const r of regions) {
                    const cells = puzzle.regions.map((x, i) => (x === r ? i : -1)).filter(i => i >= 0);
                    const seen = new Set([cells[0]]);
                    const stack = [cells[0]];
                    while (stack.length) {
                        const c = stack.pop();
                        const x = c % puzzle.size;
                        for (const w of [c - puzzle.size, c + puzzle.size, x > 0 ? c - 1 : -1, x < puzzle.size - 1 ? c + 1 : -1]) {
                            if (w >= 0 && w < puzzle.regions.length && puzzle.regions[w] === r && !seen.has(w)) { seen.add(w); stack.push(w); }
                        }
                    }
                    expect(seen.size).toBe(cells.length);
                }
            }
        }
    });

    it('判定：領域に黒が3つ・黒が3つつながるとまちがい。決まりを満たせば完成。印は判定に使わない', () => {
        let state = norinori.initialState(BOARD);
        const mark = (cell, value) => { state = norinori.applyInput(BOARD, state, { type: 'mark', cell, value }); };
        mark(0, BLACK); mark(1, BLACK);
        expect(norinori.check(BOARD, state).errors).toEqual([]);
        mark(2, BLACK);
        // 領域Aに黒が3つ（1 には、となりの黒が2つ）
        expect(norinori.check(BOARD, state).errors).toEqual([0, 1, 2]);
        mark(2, 0);
        mark(7, BLACK); mark(11, BLACK); mark(12, BLACK); mark(13, BLACK);
        mark(3, MARK);
        const result = norinori.check(BOARD, state);
        expect(result.errors).toEqual([]);
        expect(result.solved).toBe(true);
        expect(judge(BOARD, { marks: state.marks.map(m => (m === MARK ? 0 : m)) }).solved).toBe(true);
        // L字につながる黒は、まちがい
        const l = norinori.applyInput(BOARD, norinori.applyInput(BOARD, norinori.applyInput(BOARD, norinori.initialState(BOARD), { type: 'mark', cell: 5, value: BLACK }), { type: 'mark', cell: 6, value: BLACK }), { type: 'mark', cell: 10, value: BLACK });
        expect(norinori.check(BOARD, l).errors).toEqual([5, 6, 10]);
    });

    it('入力は印を書き換えるだけで、元の状態を壊さない。おかしな入力は無視する', () => {
        const puzzle = generate(1, 'easy');
        const state = norinori.initialState(puzzle);
        const next = norinori.applyInput(puzzle, state, { type: 'mark', cell: 3, value: 1 });
        expect(state.marks[3]).toBe(0);
        expect(next.marks[3]).toBe(1);
        for (const bad of [null, { type: 'x' }, { type: 'mark', cell: -1, value: 1 }, { type: 'mark', cell: 3, value: 7 }]) expect(norinori.applyInput(puzzle, state, bad)).toBe(state);
    });

    it('ヒントは、理由の文つきで、決まるマスを示す。黒を2つそろえた領域の残りは白、のこりがちょうど2マスなら黒', () => {
        const messages = new Set();
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3]) {
                const p = generate(seed, difficulty);
                let state = norinori.initialState(p);
                for (let step = 0; step < 200 && !norinori.check(p, state).solved; step++) {
                    const hint = norinori.hint(p, state);
                    expect(hint.message).toMatch(/。|です|ます/);
                    messages.add(hint.message.slice(0, 10));
                    state = norinori.applyInput(p, state, hint.input);
                }
                expect(norinori.check(p, state).solved).toBe(true);
            }
        }
        expect(messages.size).toBeGreaterThan(3);
        // 2マスだけの領域は、どちらも黒
        const small = { size: 4, regions: [0, 0, 1, 1, 2, 2, 1, 1, 3, 3, 4, 4, 5, 5, 4, 4] };
        const found = directDeductions(small, statusOf(new Array(16).fill(0)));
        expect(found.filter(d => d.rule === 'region-need' && d.value === 1).length).toBeGreaterThan(0);
        // 黒に相手がいれば、ほかのとなりは白
        const done = directDeductions(BOARD, statusOf([0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0]));
        expect(done.some(d => d.rule === 'region-full' && d.cell === 10 && d.value === 2)).toBe(true);
        expect(done.some(d => d.rule === 'partner-done' && d.cell === 3 && d.value === 2)).toBe(true);
    });

    it('まちがった黒・印があれば、ヒントはそれを外すよう言う', () => {
        const puzzle = generate(2, 'normal');
        const answer = solutionBlack(puzzle);
        const white = answer.findIndex(b => !b);
        const state = norinori.applyInput(puzzle, norinori.initialState(puzzle), { type: 'mark', cell: white, value: BLACK });
        expect(norinori.hint(puzzle, state).input).toEqual({ type: 'mark', cell: white, value: 0 });
        const black = answer.findIndex(b => b);
        const state2 = norinori.applyInput(puzzle, norinori.initialState(puzzle), { type: 'mark', cell: black, value: MARK });
        expect(norinori.hint(puzzle, state2).input).toEqual({ type: 'mark', cell: black, value: 0 });
    });

    it('ステージ：難しさごとに10面で、同じシードは同じ問題になり、どれも別の問題', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const seeds = STAGES[difficulty];
            expect(seeds).toHaveLength(10);
            expect(new Set(seeds.map(seed => JSON.stringify(generate(seed, difficulty)))).size).toBe(10);
        }
        expect(norinori.stages).toHaveLength(30);
    });
});

describe('まちがいの一言', () => {
    const marks = (n, ones = [], twos = []) => Array.from({ length: n }, (_, i) => (ones.includes(i) ? 1 : twos.includes(i) ? 2 : 0));

    it('解けた盤と、解いている途中の盤では、理由が出ない', () => {
        const puzzle = generate(3, 'easy');
        let state = norinori.initialState(puzzle);
        for (let step = 0; step < 300 && !norinori.check(puzzle, state).solved; step++) {
            expect(errorReason(puzzle, state)).toBeNull();
            state = norinori.applyInput(puzzle, state, norinori.hint(puzzle, state).input);
        }
        expect(norinori.check(puzzle, state).solved).toBe(true);
        expect(errorReason(puzzle, state)).toBeNull();
    });

    it('破っている決まりを、1つだけ言う', () => {
        expect(errorReason({ size: 4, regions: [0, 0, 0, 0, 0, 0, 0, 1, 2, 2, 1, 1, 2, 2, 2, 2] }, { marks: marks(16, [0, 1, 2], []) })).toBe('黒が3つ以上つながっています');
        expect(errorReason({ size: 4, regions: [0, 0, 0, 0, 0, 0, 0, 1, 2, 2, 1, 1, 2, 2, 2, 2] }, { marks: marks(16, [0, 2, 5], []) })).toBe('領域の黒が3つ以上あります');
    });
});

describe('ステージのヒント', () => {
    it('どの面も、理由を示せないことなく解ける（正しい途中の盤に、まちがいの印は出ない）', () => {
        for (const { difficulty, seed } of norinori.stages) {
            const puzzle = norinori.generate(seed, difficulty);
            let state = norinori.initialState(puzzle);
            for (let i = 0; i < 400 && !norinori.check(puzzle, state).solved; i++) {
                expect(norinori.check(puzzle, state).errors).toEqual([]);
                const hint = norinori.hint(puzzle, state);
                expect(hint.answerOnly, `${difficulty}:${seed}`).toBeUndefined();
                state = norinori.applyInput(puzzle, state, hint.input);
            }
            expect(norinori.check(puzzle, state).solved).toBe(true);
        }
    }, 60000);
});

describe('相手のいない黒', () => {
    const board = { size: 4, regions: [0, 0, 0, 0, 0, 0, 0, 1, 2, 2, 1, 1, 2, 2, 2, 2] };
    const state = (blacks, dots) => ({ marks: Array.from({ length: 16 }, (_, i) => (blacks.includes(i) ? BLACK : dots.includes(i) ? MARK : 0)) });

    it('となりが空いている間は、まちがいにしない', () => {
        expect(norinori.check(board, state([0], [])).errors).toEqual([]);
        expect(norinori.check(board, state([0], [1])).errors).toEqual([]);
    });

    it('となりが全部、印か盤の外になったら知らせる', () => {
        expect(norinori.check(board, state([0], [1, 4])).errors).toEqual([0]);
        expect(errorReason(board, state([0], [1, 4]))).toBe('相手のいない黒があります');
    });

    it('どの領域も黒が2つそろったら、相手のいない黒を知らせる', () => {
        const full = state([0, 2, 7, 10, 12, 14], []);
        expect(norinori.check(board, full).errors).toContain(0);
        expect(norinori.check(board, full).errors).toContain(2);
    });
});
