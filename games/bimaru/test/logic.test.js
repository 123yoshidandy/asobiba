import { describe, it, expect } from 'vitest';
import {
    generate, countSolutions, analyze, statusOf, directDeductions, logicSolve, solutionShips, SPECS, WATER, SHIP, pieceAt, errorReason, foundShips
} from '../public/js/puzzles/bimaru/logic.js';
import bimaru from '../public/js/puzzles/bimaru/index.js';
import STAGES from '../public/js/puzzles/bimaru/stages.js';

const mk = (puzzle, ship = [], water = []) => {
    const marks = new Array(puzzle.givens.length).fill(0);
    for (const i of water) marks[i] = WATER;
    for (const i of ship) marks[i] = SHIP;
    return { marks };
};

// 4×4 の小さな海（2マスの船1・1マスの船2）
const SMALL = {
    size: 4, rows: [2, 0, 1, 1], cols: [1, 1, 0, 2], fleet: [2, 1, 1],
    givens: new Array(16).fill(0)
};
const bruteCount = (puzzle) => {
    const n = puzzle.size;
    let count = 0;
    for (let m = 0; m < 1 << (n * n); m++) {
        const marks = new Array(n * n).fill(0);
        for (let i = 0; i < n * n; i++) if ((m >> i) & 1) marks[i] = SHIP;
        // ヒントの船・水と食い違う組は数えない
        let ok = true;
        puzzle.givens.forEach((g, i) => { if (g === 1 && marks[i] === SHIP) ok = false; if (g >= 2 && marks[i] === SHIP) ok = false; });
        if (!ok) continue;
        // ヒントの船を足して判定
        if (analyze(puzzle, marks).solved) count++;
    }
    return count;
};

describe('ビマルのロジック', () => {
    it('難しさごとの大きさと船（やさしい6×6・ふつう8×8・むずかしい10×10）', () => {
        expect(Object.fromEntries(Object.entries(SPECS).map(([k, v]) => [k, v.size]))).toEqual({ easy: 6, normal: 8, hard: 10 });
        for (const [difficulty, spec] of Object.entries(SPECS)) {
            const p = generate(3, difficulty);
            expect(p.givens).toHaveLength(spec.size * spec.size);
            expect(p.fleet).toEqual(spec.fleet);
            expect(p.rows.reduce((a, b) => a + b, 0)).toBe(spec.fleet.reduce((a, b) => a + b, 0));
        }
    });

    it('解の数え上げが、全部の組み合わせを試した数と合う（4×4）', () => {
        const puzzles = [
            { ...SMALL, rows: [2, 0, 1, 1], cols: [1, 1, 0, 2], givens: new Array(16).fill(0) },
            { size: 4, rows: [1, 1, 1, 1], cols: [1, 1, 1, 1], fleet: [1, 1, 1, 1], givens: new Array(16).fill(0) },
            { size: 4, rows: [3, 0, 2, 0], cols: [2, 1, 1, 1], fleet: [3, 2], givens: new Array(16).fill(0) }
        ];
        for (const p of puzzles) {
            const brute = bruteCount(p);
            const got = countSolutions(p, 1000).count;
            expect(got).toBe(brute);
        }
    });

    it('作った問題は、解が1つで、理屈と先読みだけで解ける', () => {
        for (const difficulty of Object.keys(SPECS)) {
            for (const seed of [1, 2, 3, 4, 5]) {
                const p = generate(seed, difficulty);
                expect(countSolutions(p, 2).count).toBe(1);
                expect(logicSolve(p).solved).toBe(true);
            }
        }
    });

    it('答えの盤は、判定で解けている（水の印がなくてもよい）', () => {
        const p = generate(4, 'normal');
        const answer = solutionShips(p);
        const ships = answer.map((s, i) => (s && p.givens[i] === 0 ? i : -1)).filter(i => i >= 0);
        const state = mk(p, ships);
        expect(analyze(p, state.marks).solved).toBe(true);
        // 水の印を足しても同じ
        const waters = answer.map((s, i) => (!s && p.givens[i] === 0 ? i : -1)).filter(i => i >= 0).slice(0, 6);
        expect(analyze(p, mk(p, ships, waters).marks).solved).toBe(true);
        // 船を1つ足す・抜くと解けていない
        const extra = answer.findIndex((s, i) => !s && p.givens[i] === 0);
        expect(analyze(p, mk(p, [...ships, extra]).marks).solved).toBe(false);
        expect(analyze(p, mk(p, ships.slice(1)).marks).solved).toBe(false);
    });

    it('まちがい：斜めに接する船・行の数を超える船', () => {
        const p = { size: 5, rows: [1, 1, 0, 0, 0], cols: [1, 1, 0, 0, 0], fleet: [1, 1], givens: new Array(25).fill(0) };
        expect(analyze(p, mk(p, [0, 6]).marks).errors).toEqual([0, 6]);
        const over = analyze(p, mk(p, [0, 2]).marks).errors;
        expect(over).toEqual(expect.arrayContaining([0, 2]));
    });

    it('まちがい：長すぎる船と、ヒントの形と合わない船', () => {
        const p = { size: 5, rows: [4, 0, 0, 0, 0], cols: [1, 1, 1, 1, 0], fleet: [3, 1], givens: new Array(25).fill(0) };
        expect(analyze(p, mk(p, [0, 1, 2, 3]).marks).errors).toEqual([0, 1, 2, 3]);
        // 丸（単独）のとなりに船
        const q = { size: 4, rows: [2, 0, 0, 0], cols: [1, 1, 0, 0], fleet: [2], givens: new Array(16).fill(0) };
        q.givens[0] = 2;
        expect(analyze(q, mk(q, [1]).marks).errors).toEqual(expect.arrayContaining([0, 1]));
        // 水のヒントのマスには、船を置けない
        const w = { size: 4, rows: [1, 0, 0, 0], cols: [1, 0, 0, 0], fleet: [1], givens: new Array(16).fill(0) };
        w.givens[0] = 1;
        expect(bimaru.applyInput(w, bimaru.initialState(w), { type: 'mark', cell: 0, value: 2 }).marks[0]).toBe(0);
    });

    it('形：つながり方で、単独・端・途中が決まる', () => {
        const n = 5;
        const set = new Set([0, 1, 2, 4, 9, 14]); // 横3 / 縦3（4,9,14）
        const isShip = (i) => set.has(i);
        expect(pieceAt(isShip, n, 0, 0)).toBe(5); // 左の端
        expect(pieceAt(isShip, n, 0, 1)).toBe(7); // 途中
        expect(pieceAt(isShip, n, 0, 2)).toBe(6); // 右の端
        expect(pieceAt(isShip, n, 0, 4)).toBe(3); // 上の端
        expect(pieceAt(isShip, n, 2, 4)).toBe(4); // 下の端
        expect(pieceAt((i) => i === 12, n, 2, 2)).toBe(2); // 単独
    });

    it('入力：ヒントのマスは動かせず、おかしな入力は無視する', () => {
        const p = generate(2, 'easy');
        const state = bimaru.initialState(p);
        const given = p.givens.findIndex(g => g > 0);
        const free = p.givens.findIndex(g => g === 0);
        expect(bimaru.applyInput(p, state, { type: 'mark', cell: given, value: 2 })).toBe(state);
        const next = bimaru.applyInput(p, state, { type: 'mark', cell: free, value: 2 });
        expect(next).not.toBe(state);
        expect(state.marks[free]).toBe(0);
        expect(next.marks[free]).toBe(2);
        for (const bad of [null, { type: 'x' }, { type: 'mark', cell: -1, value: 1 }, { type: 'mark', cell: free, value: 7 }]) expect(bimaru.applyInput(p, state, bad)).toBe(state);
    });

    it('ヒント：理屈の1手は、答えと食い違わない。まちがった印は外すよう言う', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const p = generate(6, difficulty);
            const answer = solutionShips(p);
            let state = bimaru.initialState(p);
            for (let step = 0; step < 300 && !bimaru.check(p, state).solved; step++) {
                const hint = bimaru.hint(p, state);
                expect(hint).not.toBeNull();
                const { cell, value } = hint.input;
                if (value !== 0) expect(answer[cell] === 1).toBe(value === SHIP);
                expect(hint.message.length).toBeGreaterThan(5);
                state = bimaru.applyInput(p, state, hint.input);
            }
            expect(bimaru.check(p, state).solved).toBe(true);
        }
        const p = generate(6, 'easy');
        const answer = solutionShips(p);
        const water = answer.findIndex((s, i) => !s && p.givens[i] === 0);
        const ship = answer.findIndex((s, i) => s && p.givens[i] === 0);
        const wrongShip = bimaru.applyInput(p, bimaru.initialState(p), { type: 'mark', cell: water, value: SHIP });
        expect(bimaru.hint(p, wrongShip).input).toEqual({ type: 'mark', cell: water, value: 0 });
        const wrongWater = bimaru.applyInput(p, bimaru.initialState(p), { type: 'mark', cell: ship, value: WATER });
        expect(bimaru.hint(p, wrongWater).input).toEqual({ type: 'mark', cell: ship, value: 0 });
    });

    it('理屈：船のななめは水・数が合った行は残りが水', () => {
        const p = { size: 5, rows: [1, 0, 0, 1, 0], cols: [1, 0, 1, 0, 0], fleet: [1, 1], givens: new Array(25).fill(0) };
        const st = statusOf(p, mk(p, [0]).marks);
        const items = directDeductions(p, st);
        expect(items.find(d => d.cell === 6)).toMatchObject({ value: 0, rule: 'diag' });
        expect(items.find(d => d.cell === 3)).toMatchObject({ value: 0, rule: 'line-full' });
    });

    it('ステージ：難しさごとに10面で、同じシードは同じ問題になり、どれも別の問題', () => {
        for (const difficulty of Object.keys(SPECS)) {
            const seeds = STAGES[difficulty];
            expect(seeds).toHaveLength(10);
            expect(new Set(seeds.map(seed => JSON.stringify(generate(seed, difficulty)))).size).toBe(10);
        }
        expect(bimaru.stages).toHaveLength(30);
    });

    it('遊び方の図：どの例も、検査で ok の例はまちがいがなく、ng の例はまちがいが示される', () => {
        expect(bimaru.examples.length).toBeGreaterThanOrEqual(4);
        expect(bimaru.examples.length).toBeLessThanOrEqual(8);
        for (const example of bimaru.examples) {
            const { errors, solved } = bimaru.check(example.puzzle, example.state);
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
        let state = bimaru.initialState(puzzle);
        for (let step = 0; step < 300 && !bimaru.check(puzzle, state).solved; step++) {
            expect(errorReason(puzzle, state)).toBeNull();
            state = bimaru.applyInput(puzzle, state, bimaru.hint(puzzle, state).input);
        }
        expect(bimaru.check(puzzle, state).solved).toBe(true);
        expect(errorReason(puzzle, state)).toBeNull();
    });

    it('破っている決まりを、1つだけ言う', () => {
        expect(errorReason({ size: 4, rows: [4, 4, 4, 4], cols: [4, 4, 4, 4], fleet: [2, 1, 1], givens: Array(16).fill(0) }, { marks: marks(16, [], [0, 5]) })).toBe('船が斜めに接しています');
        expect(errorReason({ size: 4, rows: [1, 4, 4, 4], cols: [4, 4, 4, 4], fleet: [2, 1, 1], givens: Array(16).fill(0) }, { marks: marks(16, [], [0, 2, 7]) })).toBe('船が斜めに接しています');
        expect(errorReason({ size: 4, rows: [1, 4, 4, 4], cols: [4, 4, 4, 4], fleet: [2, 1, 1], givens: Array(16).fill(0) }, { marks: marks(16, [], [0, 2]) })).toBe('行の船のマスが、数字より多いです');
        expect(errorReason({ size: 4, rows: [4, 4, 4, 4], cols: [1, 4, 4, 4], fleet: [2, 1, 1], givens: Array(16).fill(0) }, { marks: marks(16, [], [0, 8]) })).toBe('列の船のマスが、数字より多いです');
        expect(errorReason({ size: 4, rows: [4, 4, 4, 4], cols: [4, 4, 4, 4], fleet: [2, 1, 1], givens: Array(16).fill(0) }, { marks: marks(16, [], [0, 1, 2]) })).toBe('船が長すぎます');
        expect(errorReason({ size: 4, rows: [4, 4, 4, 4], cols: [4, 4, 4, 4], fleet: [2, 1, 1], givens: Array(16).fill(0) }, { marks: marks(16, [2, 10], [0, 1, 8, 9]) })).toBe('同じ長さの船が多すぎます');
        expect(errorReason({ size: 4, rows: [4, 4, 4, 4], cols: [4, 4, 4, 4], fleet: [2, 1, 1], givens: Array(16).fill(0).map((c, v) => (v === 0 ? 2 : c)) }, { marks: marks(16, [], [1]) })).toBe('ヒントの船の形と合いません');
    });
});

describe('艦隊の一覧', () => {
    const open = { size: 5, rows: [3, 0, 1, 0, 0], cols: [2, 1, 1, 0, 0], fleet: [3, 1], givens: new Array(25).fill(0) };

    it('両はしが水か盤の外に決まった船だけを数える', () => {
        expect(foundShips(open, mk(open, [0, 1]).marks)).toEqual([0, 0, 0, 0]);
        expect(foundShips(open, mk(open, [0, 1], [2]).marks)).toEqual([0, 0, 1, 0]);
        expect(foundShips(open, mk(open, [10], [5, 15]).marks)).toEqual([0, 0, 0, 0]);
        expect(foundShips(open, mk(open, [10], [5, 15, 11]).marks)).toEqual([0, 1, 0, 0]);
    });

    it('丸のヒントは、水の印がなくても1マスの船に数える', () => {
        const givens = open.givens.slice();
        givens[10] = 2;
        expect(foundShips({ ...open, givens }, new Array(25).fill(0))).toEqual([0, 1, 0, 0]);
    });

    it('行と列の数が合い、艦隊が合わないときは、理由がまちがいに出る', () => {
        const p = { size: 4, rows: [2, 0, 0, 0], cols: [1, 0, 1, 0], fleet: [2], givens: new Array(16).fill(0) };
        expect(analyze(p, mk(p, [0, 2]).marks).errors).toEqual([0, 2]);
        expect(errorReason(p, mk(p, [0, 2]))).toBe('同じ長さの船が多すぎます');
    });
});
