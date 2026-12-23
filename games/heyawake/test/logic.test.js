import { describe, it, expect } from 'vitest';
import {
    generate, countSolutions, violations, judge, directDeductions, statusOf, solutionBlack, roomsOf, SPECS, BLACK, MARK, errorReason
} from '../public/js/puzzles/heyawake/logic.js';
import heyawake from '../public/js/puzzles/heyawake/index.js';
import STAGES from '../public/js/puzzles/heyawake/stages.js';

// 小さい盤で、黒の組み合わせを全部試して、解の数え上げが合っているか確かめる
function bruteCount(puzzle) {
    const n = puzzle.size * puzzle.size;
    let count = 0;
    for (let m = 0; m < 1 << n; m++) {
        const black = Array.from({ length: n }, (_, i) => (m >> i) & 1);
        const v = violations(puzzle, black);
        if (!v.rooms.length && !v.adjacent.length && !v.runs.length && !v.islands.length) count++;
    }
    return count;
}

// 5×5 の盤（遊び方の図と同じ）。答え：黒は 0・7・9・10・13・16・23
const ROOMS = [[0, 0, 2, 2, 1], [0, 2, 2, 3, 2], [2, 0, 3, 2, 2], [2, 2, 1, 3, 1], [3, 2, 2, 3, null]];
const SAMPLE = { size: 5, rooms: ROOMS.map(([r, c, h, w, n]) => ({ r, c, h, w, n })) };
const ANSWER = [0, 7, 9, 10, 13, 16, 23];
const stateOf = (puzzle, blacks, marks = []) => ({ marks: Array.from({ length: puzzle.size * puzzle.size }, (_, i) => (blacks.includes(i) ? 1 : marks.includes(i) ? 2 : 0)) });

describe('へやわけのロジック', () => {
    it('難しさごとの大きさ（やさしい6×6・ふつう8×8・むずかしい10×10）', () => {
        expect(Object.fromEntries(Object.entries(SPECS).map(([k, v]) => [k, v.size]))).toEqual({ easy: 6, normal: 8, hard: 10 });
        for (const [difficulty, spec] of Object.entries(SPECS)) expect(generate(3, difficulty).size).toBe(spec.size);
    });

    it('部屋は盤を重なりなく分け、数字は部屋の大きさに収まる。数字のない部屋もある', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3]) {
                const puzzle = generate(seed, difficulty);
                expect(heyawake.check(puzzle, heyawake.initialState(puzzle)).solved).toBe(false);
                const cells = puzzle.rooms.flatMap((_, k) => roomsOf(puzzle)[k].cells);
                expect(new Set(cells).size).toBe(puzzle.size * puzzle.size);
                expect(cells).toHaveLength(puzzle.size * puzzle.size);
                for (const room of puzzle.rooms) if (room.n !== null) expect(room.n).toBeLessThanOrEqual(room.h * room.w);
                expect(puzzle.rooms.some(room => room.n === null)).toBe(true);
                expect(puzzle.rooms.some(room => room.n !== null)).toBe(true);
            }
        }
    });

    it('解の数え上げ（0・1・2つ以上）が、総当たりと合う（4×4の盤）', () => {
        const layout = [[0, 0, 2, 2], [0, 2, 2, 2], [2, 0, 2, 3], [2, 3, 2, 1]];
        const clues = [[1, 1, null, null], [0, 2, 2, null], [null, null, 2, 1], [1, 1, 2, 1], [2, 2, 2, 2], [null, null, null, null], [0, 1, 1, 0], [1, 2, null, 1]];
        for (const set of clues) {
            const puzzle = { size: 4, rooms: layout.map(([r, c, h, w], i) => ({ r, c, h, w, n: set[i] })) };
            expect(Math.min(2, countSolutions(puzzle, 2).count)).toBe(Math.min(2, bruteCount(puzzle)));
        }
    });

    it('どの問題も解が1つで、その解は4つの決まりを満たす', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3, 4, 5]) {
                const puzzle = generate(seed, difficulty);
                const { count, black } = countSolutions(puzzle, 2);
                expect(count).toBe(1);
                const v = violations(puzzle, black);
                expect([v.rooms.length, v.adjacent.length, v.runs.length, v.islands.length]).toEqual([0, 0, 0, 0]);
            }
        }
    });

    it('4つの決まりの判定：黒の隣りあい・数字より多い黒・白の直線が3部屋をつらぬく・つながっていない白', () => {
        expect(judge(SAMPLE, stateOf(SAMPLE, ANSWER)).solved).toBe(true);
        // 隣りあう黒
        expect(judge(SAMPLE, stateOf(SAMPLE, [7, 8])).errors).toEqual([7, 8]);
        // 数字（1）より多い黒の部屋
        expect(judge(SAMPLE, stateOf(SAMPLE, [0, 6])).errors).toEqual([0, 6]);
        // 白の列が、上・まん中・下の3部屋をつらぬく（数字は全部合っている）
        const runState = stateOf(SAMPLE, [0, 2, 9, 10, 13, 16]);
        const runResult = judge(SAMPLE, runState);
        expect(runResult.solved).toBe(false);
        expect(runResult.violations.runs.map(r => r.cells)).toEqual([[7, 12, 17, 22]]);
        // 左下すみの白がひとりぼっち（ほかの決まりは守れている）
        const island = judge(SAMPLE, stateOf(SAMPLE, [0, 7, 9, 13, 15, 21, 23]));
        expect(island.solved).toBe(false);
        expect(island.errors).toEqual([20]);
    });

    it('印（白で確定）は判定に使わない。ただし、印だけで3部屋を貫く列や、黒が足りなくなる部屋は、まちがいとして示す', () => {
        expect(judge(SAMPLE, stateOf(SAMPLE, ANSWER, [1, 2, 3])).solved).toBe(true);
        // 数字 2 の部屋の4マスに印を付けると、残りの空きだけでは黒が足りない
        const bad = judge(SAMPLE, stateOf(SAMPLE, [], [2, 3, 4, 8, 9]));
        expect(bad.errors).toEqual([2, 3, 4, 8, 9]);
        // 窓（上の部屋・まん中・下の部屋の1列）が全部印
        expect(judge(SAMPLE, stateOf(SAMPLE, [], [7, 12, 17])).errors).toEqual([7, 12, 17]);
    });

    it('入力は印を書き換えるだけで、元の状態を壊さない。おかしな入力は無視する', () => {
        const puzzle = generate(1, 'easy');
        const state = heyawake.initialState(puzzle);
        const next = heyawake.applyInput(puzzle, state, { type: 'mark', cell: 3, value: 1 });
        expect(state.marks[3]).toBe(0);
        expect(next.marks[3]).toBe(1);
        for (const bad of [null, { type: 'x' }, { type: 'mark', cell: -1, value: 1 }, { type: 'mark', cell: 3, value: 7 }]) expect(heyawake.applyInput(puzzle, state, bad)).toBe(state);
    });

    it('おかしな問題・状態でも、check は投げずに「解けていない」を返す', () => {
        const puzzle = generate(1, 'easy');
        for (const bad of [null, {}, { size: 6, rooms: [] }, { size: 6, rooms: [{ r: 0, c: 0, h: 6, w: 6, n: 99 }] }, { size: 2, rooms: [{ r: 0, c: 0, h: 1, w: 2, n: 0 }] }]) {
            expect(heyawake.check(bad, heyawake.initialState(puzzle))).toEqual({ solved: false, errors: [] });
        }
        expect(heyawake.check(puzzle, { marks: [1, 2] })).toEqual({ solved: false, errors: [] });
    });

    it('ヒントの理屈：黒のとなりは白・数字の数がそろった部屋の残りは白・黒にできるマスが数字ちょうどなら全部黒・白だと3部屋をつらぬく列は黒', () => {
        const rule = (state, name, cell, value) => directDeductions(SAMPLE, statusOf(state.marks)).some(d => d.rule === name && d.cell === cell && d.value === value);
        // 黒（7）のとなり（6）は白
        expect(rule(stateOf(SAMPLE, [7]), 'adjacent', 6, 2)).toBe(true);
        // 左上の部屋（数字1）に黒（0）があれば、残り（1・5・6）は白
        expect(rule(stateOf(SAMPLE, [0]), 'full', 6, 2)).toBe(true);
        // 数字 2 の部屋の3マスのうち2つに印があれば、残りは黒…（部屋の5〜）。右上の部屋の6マスのうち4マスに印 → 残り2つが黒
        expect(rule(stateOf(SAMPLE, [], [2, 3, 4, 8]), 'need', 7, 1)).toBe(true);
        // 縦の列 [7,12,17,22] のうち 12・17・22 が白と決まれば、7 は黒（B・D・E の3部屋を貫く）
        expect(rule(stateOf(SAMPLE, [], [12, 17, 22]), 'line', 7, 1)).toBe(true);
    });

    it('ヒントは、理由の文つきで、決まるマスを示し、最後まで解ける', () => {
        const messages = new Set();
        for (const seed of [1, 2, 3, 4, 5, 6]) {
            const p = generate(seed, 'normal');
            let state = heyawake.initialState(p);
            for (let step = 0; step < 120 && !heyawake.check(p, state).solved; step++) {
                const hint = heyawake.hint(p, state);
                expect(hint.message).toMatch(/。|です|ます/);
                messages.add(hint.message.replace(/[0-9]+/g, 'N').slice(0, 12));
                state = heyawake.applyInput(p, state, hint.input);
            }
            expect(heyawake.check(p, state).solved).toBe(true);
        }
        expect(messages.size).toBeGreaterThan(2);
    });

    it('まちがった黒・印があれば、ヒントはそれを外すよう言う', () => {
        const puzzle = generate(2, 'normal');
        const answer = solutionBlack(puzzle);
        const white = answer.findIndex(b => !b);
        const state = heyawake.applyInput(puzzle, heyawake.initialState(puzzle), { type: 'mark', cell: white, value: BLACK });
        expect(heyawake.hint(puzzle, state).input).toEqual({ type: 'mark', cell: white, value: 0 });
        const black = answer.findIndex(b => b);
        const state2 = heyawake.applyInput(puzzle, heyawake.initialState(puzzle), { type: 'mark', cell: black, value: MARK });
        expect(heyawake.hint(puzzle, state2).input).toEqual({ type: 'mark', cell: black, value: 0 });
    });

    it('ステージ：難しさごとに10面で、同じシードは同じ問題になり、どれも別の問題', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const seeds = STAGES[difficulty];
            expect(seeds).toHaveLength(10);
            expect(new Set(seeds.map(seed => JSON.stringify(generate(seed, difficulty)))).size).toBe(10);
        }
        expect(heyawake.stages).toHaveLength(30);
    });
});

describe('まちがいの一言', () => {
    const marks = (n, ones = [], twos = []) => Array.from({ length: n }, (_, i) => (ones.includes(i) ? 1 : twos.includes(i) ? 2 : 0));

    it('解けた盤と、解いている途中の盤では、理由が出ない', () => {
        const puzzle = generate(3, 'easy');
        let state = heyawake.initialState(puzzle);
        for (let step = 0; step < 300 && !heyawake.check(puzzle, state).solved; step++) {
            expect(errorReason(puzzle, state)).toBeNull();
            state = heyawake.applyInput(puzzle, state, heyawake.hint(puzzle, state).input);
        }
        expect(heyawake.check(puzzle, state).solved).toBe(true);
        expect(errorReason(puzzle, state)).toBeNull();
    });

    it('破っている決まりを、1つだけ言う', () => {
        expect(errorReason({ size: 3, rooms: [{ r: 0, c: 0, h: 3, w: 3, n: 1 }] }, { marks: marks(9, [0, 1], []) })).toBe('黒が隣りあっています');
        expect(errorReason({ size: 3, rooms: [{ r: 0, c: 0, h: 3, w: 3, n: 1 }] }, { marks: marks(9, [0, 2], []) })).toBe('部屋の黒が、数字より多いです');
        expect(errorReason({ size: 3, rooms: [0, 1, 2].map(c => ({ r: 0, c, h: 3, w: 1, n: null })) }, { marks: marks(9, [], [0, 1, 2]) })).toBe('白が、3つの部屋を貫いています');
        expect(errorReason({ size: 3, rooms: [{ r: 0, c: 0, h: 3, w: 3, n: 2 }] }, { marks: marks(9, [], [0, 1, 2, 3, 4, 5, 6, 7]) })).toBe('部屋の黒が、数字に届かなくなりました');
        expect(errorReason({ size: 3, rooms: [{ r: 0, c: 0, h: 3, w: 3, n: null }] }, { marks: marks(9, [1, 3], []) })).toBe('白が分かれています');
    });
});
