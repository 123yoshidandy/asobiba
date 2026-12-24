import { describe, it, expect } from 'vitest';
import {
    SPECS, SHAPES, shapeOfCells, generate, bankSize, countSolutions, solutionShaded, judge, deduceShade,
    createPuzzle, encodeRegions, decodeRegions, colorRegions, LEGACY_SEED
} from '../public/js/puzzles/lits/logic.js';
import { BANK } from '../public/js/puzzles/lits/bank.js';
import lits from '../public/js/puzzles/lits/index.js';
import { createRandom } from '../public/js/random.js';

const DIFFICULTIES = ['easy', 'normal', 'hard'];

// 6×6 の手書きの盤（examples.js と同じ）：領域 0 は上の1行、1 は左上、2 は右上、3 は下
const HAND = {
    size: 6,
    regions: [
        0, 0, 0, 0, 0, 0,
        1, 1, 1, 2, 2, 2,
        1, 1, 1, 2, 2, 2,
        3, 3, 3, 3, 3, 3,
        3, 3, 3, 3, 3, 3,
        3, 3, 3, 3, 3, 3
    ]
};
const stateOf = (cells) => ({ marks: Array.from({ length: 36 }, (_, i) => (cells.includes(i) ? 1 : 0)) });
const FULL = [0, 1, 2, 3, 6, 12, 13, 14, 9, 10, 11, 16, 20, 21, 27, 28];

describe('形（L・I・T・S）', () => {
    it('回転・裏返しも同じ形に数え、4マスでない・O の形は形にならない', () => {
        const at = (list) => SHAPES[shapeOfCells(list, 6)];
        expect(at([0, 6, 12, 13])).toBe('L');
        expect(at([1, 7, 13, 12])).toBe('L'); // J
        expect(at([0, 1, 2, 3])).toBe('I');
        expect(at([0, 6, 12, 18])).toBe('I');
        expect(at([0, 1, 2, 7])).toBe('T');
        expect(at([1, 6, 7, 13])).toBe('T');
        expect(at([1, 2, 6, 7])).toBe('S');
        expect(at([0, 1, 7, 8])).toBe('S'); // Z
        expect(shapeOfCells([0, 1, 6, 7], 6)).toBe(-1);
        expect(shapeOfCells([0, 1, 2], 6)).toBe(-1);
        expect(shapeOfCells([0, 1, 3, 4], 6)).toBe(-1);
    });
});

describe('判定', () => {
    it('4つの形がそろい、つながっていれば解けている。形の文字は領域ごとに出る', () => {
        const { solved, errors, regionShapes } = judge(HAND, stateOf(FULL));
        expect(solved).toBe(true);
        expect(errors).toEqual([]);
        expect(regionShapes.map(c => SHAPES[c])).toEqual(['I', 'L', 'T', 'S']);
    });

    it('形の色づけの元：4マスで形になった領域だけ形の番号が付き、未完成・塗りすぎ・つながらないは -1', () => {
        const shapes = (cells) => judge(HAND, stateOf(cells)).regionShapes.map(c => (c >= 0 ? SHAPES[c] : '-'));
        expect(shapes([0, 1, 2, 3])).toEqual(['I', '-', '-', '-']);
        expect(shapes([0, 1, 2])).toEqual(['-', '-', '-', '-']);
        expect(shapes([0, 1, 2, 3, 4])).toEqual(['-', '-', '-', '-']);
        expect(shapes([0, 2, 4, 5])).toEqual(['-', '-', '-', '-']);
        expect(shapes([6, 7, 8, 12])).toEqual(['-', 'L', '-', '-']);
        expect(shapes([9, 10, 11, 16])).toEqual(['-', '-', 'T', '-']);
    });

    it('塗りすぎ・2×2・同じ形の隣りあい・つながらないは、まちがいにする', () => {
        expect(judge(HAND, stateOf([6, 12, 13, 14, 7])).errors).toEqual([6, 7, 12, 13, 14]);
        const square = judge(HAND, stateOf([6, 7, 12, 13]));
        expect(square.errors).toEqual([6, 7, 12, 13]);
        const sameShape = judge(HAND, stateOf([0, 1, 2, 3, 6, 12, 13, 14, 9, 10, 11, 16, 21, 22, 23, 28]));
        expect(sameShape.solved).toBe(false);
        expect(sameShape.errors).toEqual(expect.arrayContaining([16, 22]));
        const apart = judge(HAND, stateOf([0, 1, 2, 3, 6, 12, 13, 14, 9, 10, 11, 16, 30, 31, 32, 33]));
        expect(apart.solved).toBe(false);
        expect(apart.errors).toEqual([30, 31, 32, 33]);
    });

    it('まちがいの理由は、破っている決まりを1つだけ言う', () => {
        const reason = (cells) => judge(HAND, stateOf(cells)).reason;
        expect(reason([6, 7, 12, 13])).toContain('2×2');
        expect(reason([6, 12, 13, 14, 7])).toContain('2×2'); // いくつも破っていても1つ
        expect(reason([0, 1, 2, 3, 4])).toContain('5マス以上');
        expect(reason([0, 1, 4, 5])).toContain('4マスの形になりません');
        expect(reason([0, 1, 2, 3, 6, 12, 13, 14, 9, 10, 11, 16, 30, 31, 32, 33])).toContain('つながっていません');
        expect(reason(FULL)).toBeNull();
    });

    it('なぞった入力は、まとめて1回で付ける', () => {
        const empty = lits.initialState(HAND);
        const next = lits.applyInput(HAND, empty, { type: 'mark', cells: [0, 1, 2], value: 2 });
        expect(next.marks.slice(0, 4)).toEqual([2, 2, 2, 0]);
        expect(lits.applyInput(HAND, next, { type: 'mark', cells: [0, 1], value: 2 })).toBe(next);
        expect(lits.applyInput(HAND, next, { type: 'mark', cells: [99], value: 1 })).toBe(next);
    });

    it('途中の塗りは、まだまちがいにしない（4マスに足せる形なら）', () => {
        expect(judge(HAND, stateOf([0, 1])).errors).toEqual([]);
        expect(judge(HAND, stateOf([0, 1, 2, 3])).solved).toBe(false);
        // 領域 1 の 6 と 8 は、3マスのつながりに収まらない（間の 7 がなくても、4マスで両方を通る形がある）ので、まだよい
        expect(judge(HAND, stateOf([6, 8])).errors).toEqual([]);
    });
});

describe('作り置きの問題', () => {
    it('どの難しさも、解がちょうど1つで、大きさと領域の数が決まりどおり', () => {
        for (const difficulty of DIFFICULTIES) {
            expect(BANK[difficulty].length).toBeGreaterThanOrEqual(12);
            for (const text of BANK[difficulty]) {
                const puzzle = { size: SPECS[difficulty].size, regions: decodeRegions(text) };
                expect(puzzle.regions.length).toBe(puzzle.size * puzzle.size);
                expect(Math.max(...puzzle.regions) + 1).toBe(SPECS[difficulty].regions);
                expect(countSolutions(puzzle, 2).count).toBe(1);
            }
        }
    }, 120000);

    it('同じシードなら同じ問題。向きを変えても、解は1つのまま', () => {
        for (const difficulty of DIFFICULTIES) {
            const n = bankSize(difficulty);
            expect(generate(3, difficulty)).toEqual(generate(3, difficulty));
            expect(encodeRegions(generate(3, difficulty).regions)).toBe(BANK[difficulty][3]);
            const seen = new Set();
            for (let kind = 0; kind < 8; kind++) {
                const puzzle = generate(5 + kind * n, difficulty);
                seen.add(JSON.stringify(puzzle));
                expect(countSolutions(puzzle, 2).count).toBe(1);
            }
            expect(seen.size).toBeGreaterThan(4);
        }
    }, 60000);

    it('問題を足す前の出し方のシード（LEGACY_SEED を足したもの）は、前の元の数で引く', () => {
        const counts = { easy: 28, normal: 24, hard: 15 };
        for (const difficulty of DIFFICULTIES) {
            const n = counts[difficulty];
                        expect(encodeRegions(generate(LEGACY_SEED + 3, difficulty).regions)).toBe(BANK[difficulty][3]);
            expect(generate(LEGACY_SEED + 3 + 8 * n, difficulty)).toEqual(generate(LEGACY_SEED + 3, difficulty));
        }
    });

    it('足した問題は、何も塗らない盤から、理屈だけで最後まで塗れる', () => {
        for (const difficulty of DIFFICULTIES) {
            const counts = { easy: 28, normal: 24, hard: 15 };
            for (const text of BANK[difficulty].slice(counts[difficulty], counts[difficulty] + 3)) {
                const puzzle = { size: SPECS[difficulty].size, regions: decodeRegions(text) };
                const marks = new Array(puzzle.size * puzzle.size).fill(0);
                for (let i = 0; i < 100 && !judge(puzzle, { marks }).solved; i++) {
                    const item = deduceShade(puzzle, marks);
                    expect(item).not.toBeNull();
                    marks[item.cell] = 1;
                }
                expect(judge(puzzle, { marks }).solved).toBe(true);
            }
        }
    }, 60000);

    it('領域の色は、隣りあう領域で別になる', () => {
        const puzzle = generate(2, 'hard');
        const colors = colorRegions(puzzle, 5);
        const { regions, size } = puzzle;
        for (let i = 0; i < regions.length; i++) {
            for (const j of [i + 1, i + size]) {
                if (j < regions.length && (j !== i + 1 || (i + 1) % size) && regions[i] !== regions[j]) {
                    expect(colors[regions[i]]).not.toBe(colors[regions[j]]);
                }
            }
        }
    });
});

describe('ヒント', () => {
    it('どの難しさも、何も塗っていない盤から、ヒントを当て続けると解ける。まちがいがあれば、先に外すように言う', () => {
        for (const difficulty of DIFFICULTIES) {
            const puzzle = generate(1, difficulty);
            let state = lits.initialState(puzzle);
            let steps = 0;
            while (!lits.check(puzzle, state).solved && steps < 200) {
                const hint = lits.hint(puzzle, state);
                expect(hint).not.toBeNull();
                state = lits.applyInput(puzzle, state, hint.input);
                steps++;
            }
            expect(lits.check(puzzle, state).solved).toBe(true);
            // まちがいから
            const answer = solutionShaded(puzzle);
            const wrong = answer.findIndex(b => !b);
            const broken = lits.applyInput(puzzle, lits.initialState(puzzle), { type: 'mark', cell: wrong, value: 1 });
            expect(lits.hint(puzzle, broken).input).toEqual({ type: 'mark', cell: wrong, value: 0 });
        }
    }, 60000);

    it('理屈で決まる塗るマスは、答えの塗るマスだけ', () => {
        const puzzle = generate(4, 'normal');
        const answer = solutionShaded(puzzle);
        const item = deduceShade(puzzle, new Array(puzzle.size * puzzle.size).fill(0));
        if (item) expect(answer[item.cell]).toBe(true);
    });
});

describe('問題を作る', () => {
    it('やさしい盤なら、その場でも解が1つの問題が作れる', () => {
        const puzzle = createPuzzle(createRandom(7), SPECS.easy);
        expect(puzzle).not.toBeNull();
        expect(countSolutions(puzzle, 2).count).toBe(1);
    }, 60000);
});

describe('ステージ', () => {
    it('どの面も、ヒントが理由を示せないことなく解ける', () => {
        for (const { difficulty, seed } of lits.stages) {
            const puzzle = lits.generate(seed, difficulty);
            let state = lits.initialState(puzzle);
            for (let i = 0; i < 200 && !lits.check(puzzle, state).solved; i++) {
                const hint = lits.hint(puzzle, state);
                expect(hint.answerOnly, `${difficulty}:${seed}`).toBeUndefined();
                state = lits.applyInput(puzzle, state, hint.input);
            }
            expect(lits.check(puzzle, state).solved).toBe(true);
        }
    }, 60000);
});
