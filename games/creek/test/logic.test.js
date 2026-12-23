import { describe, it, expect } from 'vitest';
import {
    generate, countSolutions, violations, blackCounts, judge, directDeductions, statusOf, solutionBlack, SPECS, BLACK, MARK, errorReason
} from '../public/js/puzzles/creek/logic.js';
import creek from '../public/js/puzzles/creek/index.js';
import STAGES from '../public/js/puzzles/creek/stages.js';

// 小さい盤で、黒の組み合わせを全部試して、解の数え上げが合っているか確かめる
function bruteCount(puzzle) {
    const n = puzzle.size * puzzle.size;
    let count = 0;
    for (let m = 0; m < 1 << n; m++) {
        const black = Array.from({ length: n }, (_, i) => (m >> i) & 1);
        const v = violations(puzzle, black);
        if (!v.wrongClues.length && !v.islands.length && !v.empty) count++;
    }
    return count;
}

const clueCount = (puzzle) => puzzle.clues.filter(c => c >= 0).length;

describe('クリークのロジック', () => {
    it('難しさごとの大きさ（やさしい5×5・ふつう7×7・むずかしい9×9）。数字は 0〜4 で、頂点は (大きさ-1)² 個', () => {
        expect(Object.fromEntries(Object.entries(SPECS).map(([k, v]) => [k, v.size]))).toEqual({ easy: 5, normal: 7, hard: 9 });
        for (const [difficulty, spec] of Object.entries(SPECS)) {
            const puzzle = generate(3, difficulty);
            expect(puzzle.clues).toHaveLength((spec.size - 1) ** 2);
            expect(puzzle.clues.every(c => c >= -1 && c <= 4)).toBe(true);
        }
    });

    it('頂点の黒の数：集まる4つのマスの黒を数える', () => {
        // 3×3 の盤の頂点は 2×2 個。左上の頂点は、マス 0・1・3・4
        const puzzle = { size: 3, clues: [-1, -1, -1, -1] };
        expect(blackCounts(puzzle, [1, 0, 0, 0, 0, 0, 0, 0, 0])).toEqual([1, 0, 0, 0]);
        expect(blackCounts(puzzle, [0, 0, 0, 0, 1, 0, 0, 0, 0])).toEqual([1, 1, 1, 1]);
        expect(blackCounts(puzzle, [0, 1, 0, 1, 1, 0, 0, 0, 1])).toEqual([3, 2, 2, 2]);
    });

    it('解の数え上げ（0・1・2つ以上）が、総当たりと合う（4×4の盤）', () => {
        const boards = [
            new Array(9).fill(-1),
            [0, 0, 0, 0, 0, 0, 0, 0, 0],
            [4, -1, -1, -1, -1, -1, -1, -1, -1],
            [1, 2, -1, -1, 2, 1, -1, -1, -1],
            [2, 2, 2, 2, 2, 2, 2, 2, 2],
            [-1, -1, -1, -1, 2, -1, -1, -1, -1],
            [3, -1, -1, -1, 1, -1, -1, -1, 3]
        ];
        for (const clues of boards) {
            const puzzle = { size: 4, clues };
            const total = bruteCount(puzzle);
            const counted = countSolutions(puzzle, 2);
            expect(Math.min(2, counted.count)).toBe(Math.min(2, total));
        }
    });

    it('どの問題も解が1つで、その解は決まりを満たす。数字は目安ぐらい', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3, 4, 5, 6]) {
                const puzzle = generate(seed, difficulty);
                const { count, black } = countSolutions(puzzle, 2);
                expect(count).toBe(1);
                const v = violations(puzzle, black);
                expect([v.wrongClues.length, v.islands.length, v.empty]).toEqual([0, 0, false]);
                expect(clueCount(puzzle)).toBeGreaterThanOrEqual(3);
                expect(clueCount(puzzle)).toBeLessThan(puzzle.clues.length + 1);
            }
        }
    });

    it('同じシードは同じ問題、シードを変えれば別の問題', () => {
        for (const difficulty of Object.keys(SPECS)) {
            expect(generate(7, difficulty)).toEqual(generate(7, difficulty));
            expect(new Set([1, 2, 3, 4, 5].map(s => JSON.stringify(generate(s, difficulty)))).size).toBe(5);
        }
    });

    it('判定：黒が多すぎる・白の印を除いても届かない角を、まちがいとして示す', () => {
        // 5×5：頂点 5（行1・列1）は、マス 6・7・11・12 が集まる。数字 1
        const clues = new Array(16).fill(-1);
        clues[5] = 1;
        const puzzle = { size: 5, clues };
        const n = 25;
        let state = creek.initialState(puzzle);
        const mark = (cell, value) => { state = creek.applyInput(puzzle, state, { type: 'mark', cell, value }); };
        mark(6, BLACK);
        expect(creek.check(puzzle, state).errors).toEqual([]);
        mark(7, BLACK);
        expect(creek.check(puzzle, state).errors).toEqual([n + 5]);
        mark(7, 0);
        // 白の印が4つ並ぶと、黒にできるマスがなくなり、数字に届かない
        mark(6, 0);
        for (const c of [6, 7, 11, 12]) mark(c, MARK);
        expect(creek.check(puzzle, state).errors).toEqual([n + 5]);
        // 黒を1つ置けば、まちがいはなくなる（印と黒は同じマスに両立しない）
        mark(6, BLACK);
        expect(creek.check(puzzle, state).errors).toEqual([]);
    });

    it('白が分かれているときは、数字がすべて合っていれば、白の小さい側をまちがいとして示す。解けたとは言わない', () => {
        const wall = new Array(16).fill(0);
        for (let v = 0; v < 16; v++) wall[v] = [1, 2].includes(v % 4) ? 2 : 0;
        const puzzle = { size: 5, clues: wall };
        let state = creek.initialState(puzzle);
        for (const c of [2, 7, 12, 17, 22]) state = creek.applyInput(puzzle, state, { type: 'mark', cell: c, value: BLACK });
        const result = creek.check(puzzle, state);
        expect(result.solved).toBe(false);
        expect(result.errors).toEqual([3, 4, 8, 9, 13, 14, 18, 19, 23, 24]);
    });

    it('数字が合わないあいだは、白の印が黒で分かれたときだけ、その印をまちがいとして示す', () => {
        const puzzle = { size: 5, clues: [1, ...new Array(15).fill(-1)] };
        let state = creek.initialState(puzzle);
        for (const c of [2, 7, 12, 17, 22]) state = creek.applyInput(puzzle, state, { type: 'mark', cell: c, value: BLACK });
        // 印がなければ、まだまちがいではない（黒を外す余地がある）
        expect(creek.check(puzzle, state).errors).toEqual([]);
        state = creek.applyInput(puzzle, state, { type: 'mark', cell: 0, value: MARK });
        expect(creek.check(puzzle, state).errors).toEqual([]);
        state = creek.applyInput(puzzle, state, { type: 'mark', cell: 4, value: MARK });
        expect(creek.check(puzzle, state).errors).toEqual([4]);
    });

    it('入力は印を書き換えるだけで、元の状態を壊さない。おかしな入力は無視する', () => {
        const puzzle = generate(1, 'easy');
        const state = creek.initialState(puzzle);
        const next = creek.applyInput(puzzle, state, { type: 'mark', cell: 3, value: 1 });
        expect(state.marks[3]).toBe(0);
        expect(next.marks[3]).toBe(1);
        expect(creek.applyInput(puzzle, next, { type: 'mark', cell: 3, value: 1 })).toBe(next);
        for (const bad of [null, { type: 'x' }, { type: 'mark', cell: -1, value: 1 }, { type: 'mark', cell: 25, value: 1 }, { type: 'mark', cell: 3, value: 7 }]) expect(creek.applyInput(puzzle, state, bad)).toBe(state);
    });

    it('答えの黒を置けば解け、印は判定に使わない', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const puzzle = generate(2, difficulty);
            const answer = solutionBlack(puzzle);
            let state = creek.initialState(puzzle);
            answer.forEach((b, i) => { if (b) state = creek.applyInput(puzzle, state, { type: 'mark', cell: i, value: BLACK }); });
            expect(creek.check(puzzle, state).solved).toBe(true);
            expect(judge(puzzle, state).errors).toEqual([]);
            const white = answer.findIndex(b => !b);
            const marked = creek.applyInput(puzzle, state, { type: 'mark', cell: white, value: MARK });
            expect(creek.check(puzzle, marked).solved).toBe(true);
        }
    });

    it('ヒントは、理由の文つきで、決まるマスを示し、最後まで解ける', () => {
        const messages = new Set();
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3, 4]) {
                const p = generate(seed, difficulty);
                let state = creek.initialState(p);
                for (let step = 0; step < 150 && !creek.check(p, state).solved; step++) {
                    const hint = creek.hint(p, state);
                    expect(hint.message).toMatch(/。|です|ます/);
                    messages.add(hint.message.replace(/[0-9]+/g, 'N').slice(0, 12));
                    state = creek.applyInput(p, state, hint.input);
                }
                expect(creek.check(p, state).solved).toBe(true);
            }
        }
        expect(messages.size).toBeGreaterThan(2);
    });

    it('ヒントの理屈：0 は全部白・4 は全部黒・数字ぶん黒があれば残りは白・足りなければ残りは黒', () => {
        const clues = new Array(16).fill(-1);
        clues[0] = 0;
        clues[3] = 4;
        clues[12] = 2;
        const puzzle = { size: 5, clues };
        const found = directDeductions(puzzle, statusOf(puzzle, new Array(25).fill(0)));
        for (const cell of [0, 1, 5, 6]) expect(found.some(d => d.cell === cell && d.value === 2 && d.rule === 'clue-full')).toBe(true);
        for (const cell of [3, 4, 8, 9]) expect(found.some(d => d.cell === cell && d.value === 1 && d.rule === 'clue-need')).toBe(true);
        // 2 のまわり（マス 15・16・20・21）に、黒が2つあれば、残りは白
        const marks = new Array(25).fill(0);
        marks[15] = BLACK;
        marks[16] = BLACK;
        const after = directDeductions(puzzle, statusOf(puzzle, marks));
        expect(after.some(d => d.cell === 20 && d.value === 2 && d.rule === 'clue-full')).toBe(true);
        // 3 つが白と決まれば、残りの1つが黒
        const marks2 = new Array(25).fill(0);
        marks2[15] = MARK;
        const need = directDeductions({ size: 5, clues: clues.map((c, v) => (v === 12 ? 3 : c)) }, statusOf(puzzle, marks2));
        expect(need.filter(d => d.rule === 'clue-need' && [16, 20, 21].includes(d.cell))).toHaveLength(3);
    });

    it('ヒントの理屈：白とつながれないマスは黒・黒にすると白が分かれるマスは白', () => {
        const puzzle = { size: 3, clues: [-1, -1, -1, -1] };
        // マス 1 の左右が黒…ではなく、マス 0 が黒の角に囲まれる：1 と 3 が黒なら、0 は白とつながれない（4 が白）
        const marks = [0, 1, 0, 1, 2, 0, 0, 0, 0];
        const found = directDeductions(puzzle, statusOf(puzzle, marks));
        expect(found.some(d => d.cell === 0 && d.value === 1 && d.rule === 'orphan')).toBe(true);
        // 一列の通路：端の白 0 と 2 の間の 1 は、黒にできない
        const marks2 = [2, 0, 2, 1, 1, 1, 1, 1, 1];
        expect(directDeductions(puzzle, statusOf(puzzle, marks2)).some(d => d.cell === 1 && d.value === 2 && d.rule === 'cut')).toBe(true);
    });

    it('まちがった黒・印があれば、ヒントはそれを外すよう言う', () => {
        const puzzle = generate(2, 'normal');
        const answer = solutionBlack(puzzle);
        const white = answer.findIndex(b => !b);
        const state = creek.applyInput(puzzle, creek.initialState(puzzle), { type: 'mark', cell: white, value: BLACK });
        expect(creek.hint(puzzle, state).input).toEqual({ type: 'mark', cell: white, value: 0 });
        const black = answer.findIndex(b => b);
        const state2 = creek.applyInput(puzzle, creek.initialState(puzzle), { type: 'mark', cell: black, value: MARK });
        expect(creek.hint(puzzle, state2).input).toEqual({ type: 'mark', cell: black, value: 0 });
    });

    it('ステージ：難しさごとに10面で、同じシードは同じ問題になり、どれも別の問題', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const seeds = STAGES[difficulty];
            expect(seeds).toHaveLength(10);
            expect(new Set(seeds.map(seed => JSON.stringify(generate(seed, difficulty)))).size).toBe(10);
        }
        expect(creek.stages).toHaveLength(30);
    });

    it('遊び方の図：どの例も、検査で ok の例はまちがいがなく、ng の例はまちがいが示される', () => {
        for (const example of creek.examples) {
            const { errors, solved } = creek.check(example.puzzle, example.state);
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
        let state = creek.initialState(puzzle);
        for (let step = 0; step < 300 && !creek.check(puzzle, state).solved; step++) {
            expect(errorReason(puzzle, state)).toBeNull();
            state = creek.applyInput(puzzle, state, creek.hint(puzzle, state).input);
        }
        expect(creek.check(puzzle, state).solved).toBe(true);
        expect(errorReason(puzzle, state)).toBeNull();
    });

    it('破っている決まりを、1つだけ言う', () => {
        expect(errorReason({ size: 3, clues: Array(4).fill(-1).map((c, v) => (v === 0 ? 0 : c)) }, { marks: marks(9, [0], []) })).toBe('黒が数字より多いところがあります');
        expect(errorReason({ size: 3, clues: Array(4).fill(-1).map((c, v) => (v === 0 ? 4 : c)) }, { marks: marks(9, [], [0]) })).toBe('数字に届かなくなったところがあります');
        expect(errorReason({ size: 3, clues: Array(4).fill(-1) }, { marks: marks(9, [1, 4, 7], []) })).toBe('白が分かれています');
        expect(errorReason({ size: 3, clues: Array(4).fill(-1).map((c, v) => (v === 3 ? 3 : c)) }, { marks: marks(9, [1, 4, 7], [0, 2]) })).toBe('白の印が、黒で分かれています');
    });
});
