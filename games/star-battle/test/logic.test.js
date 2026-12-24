import { describe, it, expect } from 'vitest';
import {
    generate, makePuzzle, solveAll, countSolutions, solutionStars, judge, randomStars, directDeductions, statusOf, groupsOf, SPECS, STAR, DOT, errorReason
} from '../public/js/puzzles/star-battle/logic.js';
import { createRandom } from '../public/js/random.js';
import starBattle from '../public/js/puzzles/star-battle/index.js';
import STAGES from '../public/js/puzzles/star-battle/stages.js';

// 小さい盤で、星の置き方を全部試して、解の数え上げが合っているか確かめる
function bruteCount(puzzle) {
    const { size, k } = puzzle;
    const n = size * size;
    let count = 0;
    const stars = [];
    const rec = (from) => {
        if (stars.length === size * k) {
            const state = { marks: Array.from({ length: n }, (_, i) => (stars.includes(i) ? STAR : 0)) };
            if (judge(puzzle, state).solved) count++;
            return;
        }
        for (let i = from; i < n; i++) { stars.push(i); rec(i + 1); stars.pop(); }
    };
    rec(0);
    return count;
}

describe('スターバトルのロジック', () => {
    it('難しさごとの大きさと星の数（やさしい5×5・ふつう8×8・むずかしい10×10で星2つ）', () => {
        expect(SPECS).toEqual({ easy: { size: 5, k: 1 }, normal: { size: 8, k: 1 }, hard: { size: 10, k: 2 } });
        for (const [difficulty, spec] of Object.entries(SPECS)) {
            const puzzle = generate(3, difficulty);
            expect([puzzle.size, puzzle.k, puzzle.regions.length]).toEqual([spec.size, spec.k, spec.size * spec.size]);
        }
    });

    it('星の置き方：どの行・列にも k 個、斜めを含めて隣りあわない', () => {
        for (const [size, k] of [[5, 1], [8, 1], [10, 2]]) {
            const stars = randomStars(size, k, createRandom(size * 10 + k));
            const puzzle = { size, k, regions: Array.from({ length: size * size }, (_, i) => Math.floor(i / size)) }; // 領域＝行
            for (const group of [...groupsOf(puzzle).row, ...groupsOf(puzzle).col]) expect(group.cells.filter(i => stars[i])).toHaveLength(k);
            const state = { marks: Array.from(stars, s => (s ? STAR : 0)) };
            expect(judge(puzzle, state).errors).toEqual([]);
        }
    });

    it('どの問題も、解が1つで、領域は縦横につながり、各領域に星が k 個ある', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3, 4, 5]) {
                const puzzle = generate(seed, difficulty);
                expect(solveAll(puzzle, 3).count).toBe(1);
                const answer = solutionStars(puzzle);
                const groups = groupsOf(puzzle);
                expect(groups.region.every(g => g.cells.length > 0)).toBe(true);
                for (const g of groups.region) {
                    expect(g.cells.filter(i => answer[i])).toHaveLength(puzzle.k);
                    // つながっている
                    const seen = new Set([g.cells[0]]);
                    const stack = [g.cells[0]];
                    while (stack.length) {
                        const cell = stack.pop();
                        for (const next of g.cells) {
                            const near = Math.abs(next - cell) === puzzle.size || (Math.abs(next - cell) === 1 && Math.floor(next / puzzle.size) === Math.floor(cell / puzzle.size));
                            if (near && !seen.has(next)) { seen.add(next); stack.push(next); }
                        }
                    }
                    expect(seen.size).toBe(g.cells.length);
                }
            }
        }
    });

    it('解の数え上げ（0・1・2つ以上）が、総当たりと合う（4×4・5×5の盤）', () => {
        const boards = [
            { size: 4, k: 1, regions: [0, 0, 1, 1, 0, 2, 1, 1, 0, 2, 3, 3, 2, 2, 3, 3] },
            { size: 4, k: 1, regions: [0, 0, 1, 1, 0, 0, 1, 1, 2, 2, 3, 3, 2, 2, 3, 3] },
            { size: 5, k: 1, regions: [1, 1, 0, 0, 0, 1, 1, 2, 0, 3, 1, 1, 3, 0, 3, 4, 4, 3, 3, 3, 4, 4, 3, 3, 3] },
            { size: 4, k: 2, regions: [0, 0, 1, 1, 0, 0, 1, 1, 2, 2, 3, 3, 2, 2, 3, 3] }
        ];
        for (const puzzle of boards) {
            const total = bruteCount(puzzle);
            expect(countSolutions(puzzle, 3).count).toBe(Math.min(3, total));
        }
    });

    it('同じシードは同じ問題。大きさ・星の数を指定しても1つの解の問題を作れる（8×8で星2つ）', () => {
        expect(generate(7, 'normal')).toEqual(generate(7, 'normal'));
        const puzzle = makePuzzle(2, 8, 2);
        expect(solveAll(puzzle, 3).count).toBe(1);
    });

    it('3つの決まりの判定：行・列・領域の星の多すぎ・斜めの隣りあいをまちがいとして示す。点は判定に使わない', () => {
        const puzzle = { size: 5, k: 1, regions: [1, 1, 0, 0, 0, 1, 1, 2, 0, 3, 1, 1, 3, 0, 3, 4, 4, 3, 3, 3, 4, 4, 3, 3, 3] };
        let state = starBattle.initialState(puzzle);
        const mark = (cell, value) => { state = starBattle.applyInput(puzzle, state, { type: 'mark', cell, value }); };
        mark(0, STAR);
        mark(3, STAR);
        expect(starBattle.check(puzzle, state).errors).toEqual([0, 3]); // 1行目に2つ
        mark(3, 0);
        mark(10, STAR);
        expect(starBattle.check(puzzle, state).errors).toEqual([0, 10]); // 1列目に2つ
        mark(10, 0);
        mark(6, STAR);
        expect(starBattle.check(puzzle, state).errors).toEqual([0, 6]); // 斜めに隣りあう
        mark(0, 0);
        mark(6, 0);
        for (const cell of [4, 7, 10, 18, 21]) mark(cell, STAR);
        mark(0, DOT);
        const result = starBattle.check(puzzle, state);
        expect(result.errors).toEqual([]);
        expect(result.solved).toBe(true);
    });

    it('入力は印を書き換えるだけで、元の状態を壊さない。おかしな入力は無視する', () => {
        const puzzle = generate(1, 'easy');
        const state = starBattle.initialState(puzzle);
        const next = starBattle.applyInput(puzzle, state, { type: 'mark', cell: 3, value: 1 });
        expect(state.marks[3]).toBe(0);
        expect(next.marks[3]).toBe(1);
        for (const bad of [null, { type: 'x' }, { type: 'mark', cell: -1, value: 1 }, { type: 'mark', cell: 3, value: 7 }]) expect(starBattle.applyInput(puzzle, state, bad)).toBe(state);
    });

    it('ヒントは、理由の文つきで決まるマスを示し、当て続ければ解ける（星が1つ決まる・行や領域に閉じこめる）', () => {
        const messages = new Set();
        for (const difficulty of ['easy', 'normal']) {
            for (const seed of [1, 2, 3, 4]) {
                const p = generate(seed, difficulty);
                let state = starBattle.initialState(p);
                for (let step = 0; step < 150 && !starBattle.check(p, state).solved; step++) {
                    const hint = starBattle.hint(p, state);
                    expect(hint.message).toMatch(/。|です|ます/);
                    messages.add(hint.message.replace(/[0-9]+/g, 'N').slice(0, 10));
                    state = starBattle.applyInput(p, state, hint.input);
                }
                expect(starBattle.check(p, state).solved).toBe(true);
            }
        }
        expect(messages.size).toBeGreaterThan(2);
    });

    it('ヒントの理屈：1マスの領域は星・領域の星が1つの行に閉じこめられたら、その行のほかは星でない', () => {
        const puzzle = { size: 5, k: 1, regions: [1, 1, 0, 0, 0, 1, 1, 2, 0, 3, 1, 1, 3, 0, 3, 4, 4, 3, 3, 3, 4, 4, 3, 3, 3] };
        const found = directDeductions(puzzle, statusOf(puzzle, new Array(25).fill(0)));
        expect(found.some(d => d.rule === 'last' && d.cell === 7 && d.value === 1)).toBe(true);
        // 閉じこめ：星が決まる行・列に入る領域があれば、そのほかのマスは星でない（ふつうの問題の多くで、はじめから使える）
        const withConfine = [1, 2, 3, 4, 5, 6].filter(seed => {
            const p = generate(seed, 'normal');
            return directDeductions(p, statusOf(p, new Array(64).fill(0))).some(d => d.rule === 'confine' && d.value === 2);
        });
        expect(withConfine.length).toBeGreaterThan(2);
    });

    it('まちがった星・点があれば、ヒントはそれを外すよう言う', () => {
        const puzzle = generate(2, 'normal');
        const answer = solutionStars(puzzle);
        const empty = answer.findIndex(s => !s);
        const state = starBattle.applyInput(puzzle, starBattle.initialState(puzzle), { type: 'mark', cell: empty, value: STAR });
        expect(starBattle.hint(puzzle, state).input).toEqual({ type: 'mark', cell: empty, value: 0 });
        const star = answer.findIndex(s => s);
        const state2 = starBattle.applyInput(puzzle, starBattle.initialState(puzzle), { type: 'mark', cell: star, value: DOT });
        expect(starBattle.hint(puzzle, state2).input).toEqual({ type: 'mark', cell: star, value: 0 });
    });

    it('ステージ：難しさごとに10面で、同じシードは同じ問題になり、どれも別の問題', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const seeds = STAGES[difficulty];
            expect(seeds).toHaveLength(10);
            expect(new Set(seeds.map(seed => JSON.stringify(generate(seed, difficulty)))).size).toBe(10);
        }
        expect(starBattle.stages).toHaveLength(30);
    });
});

describe('まちがいの一言', () => {
    const marks = (n, ones = [], twos = []) => Array.from({ length: n }, (_, i) => (ones.includes(i) ? 1 : twos.includes(i) ? 2 : 0));

    it('解けた盤と、解いている途中の盤では、理由が出ない', () => {
        const puzzle = generate(3, 'easy');
        let state = starBattle.initialState(puzzle);
        for (let step = 0; step < 300 && !starBattle.check(puzzle, state).solved; step++) {
            expect(errorReason(puzzle, state)).toBeNull();
            state = starBattle.applyInput(puzzle, state, starBattle.hint(puzzle, state).input);
        }
        expect(starBattle.check(puzzle, state).solved).toBe(true);
        expect(errorReason(puzzle, state)).toBeNull();
    });

    it('破っている決まりを、1つだけ言う', () => {
        expect(errorReason({ size: 4, k: 1, regions: [0, 1, 1, 1, 1, 1, 0, 1, 2, 2, 2, 2, 3, 3, 3, 3] }, { marks: marks(16, [0, 5], []) })).toBe('星が隣りあっています');
        expect(errorReason({ size: 4, k: 1, regions: [0, 1, 1, 1, 1, 1, 0, 1, 2, 2, 2, 2, 3, 3, 3, 3] }, { marks: marks(16, [0, 2], []) })).toBe('行の星が多すぎます');
        expect(errorReason({ size: 4, k: 1, regions: [0, 1, 1, 1, 1, 1, 0, 1, 2, 2, 2, 2, 3, 3, 3, 3] }, { marks: marks(16, [0, 8], []) })).toBe('列の星が多すぎます');
        expect(errorReason({ size: 4, k: 1, regions: [0, 1, 1, 1, 1, 1, 0, 1, 2, 2, 2, 2, 3, 3, 3, 3] }, { marks: marks(16, [0, 6], []) })).toBe('領域の星が多すぎます');
    });
});

describe('ヒントの光るマス', () => {
    it('先頭は手を入れるマスで、重なりがなく、「光っている領域」と言うときは領域を丸ごと含む', () => {
        for (const [difficulty, seed] of [['easy', 1], ['normal', 2], ['hard', 3]]) {
            const puzzle = generate(seed, difficulty);
            let state = starBattle.initialState(puzzle);
            for (let i = 0; i < 300 && !starBattle.check(puzzle, state).solved; i++) {
                const hint = starBattle.hint(puzzle, state);
                expect(hint.cells[0]).toBe(hint.input.cell);
                expect(new Set(hint.cells).size).toBe(hint.cells.length);
                if (hint.message.includes('光っている領域')) {
                    expect(groupsOf(puzzle).region.some(g => g.cells.every(c => hint.cells.includes(c)))).toBe(true);
                }
                state = starBattle.applyInput(puzzle, state, hint.input);
            }
        }
    });
});
