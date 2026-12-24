import { describe, it, expect } from 'vitest';
import { generate, countSolutions, isSolution, shapeIdOf, placementsFor, deduce, blackGridOf, formedPieces, validPuzzle, SPECS, PAINT, DOT, EMPTY } from '../public/js/puzzles/statue-park/logic.js';
import statuePark from '../public/js/puzzles/statue-park/index.js';
import { createRandom } from '../public/js/random.js';

// 5×5：T と L（黒丸 (1,0)(4,2)・白丸 (2,2)(0,3)）。答えは T が上の左、L が右下（L は裏返し）
const PUZZLE = {
    width: 5, height: 5, pieces: ['L', 'T'],
    clues: [0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0]
};
const ANSWER_BLACK = [1, 1, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 1];

describe('スタチューパークのロジック', () => {
    it('テトロミノの形：回す・裏返すで I・L・O・T・S になるものだけを形と認める', () => {
        expect(shapeIdOf([[0, 0], [1, 0], [2, 0], [3, 0]])).toBe('I');
        expect(shapeIdOf([[0, 0], [0, 1], [0, 2], [0, 3]])).toBe('I');
        expect(shapeIdOf([[1, 0], [1, 1], [1, 2], [0, 2]])).toBe('L'); // J（L の裏返し）
        expect(shapeIdOf([[0, 0], [1, 0], [2, 0], [2, 1]])).toBe('L');
        expect(shapeIdOf([[0, 0], [1, 0], [1, 1], [2, 1]])).toBe('S'); // Z（S の裏返し）
        expect(shapeIdOf([[1, 0], [2, 0], [0, 1], [1, 1]])).toBe('S');
        expect(shapeIdOf([[0, 0], [1, 0], [0, 1], [1, 1]])).toBe('O');
        expect(shapeIdOf([[0, 1], [1, 0], [1, 1], [2, 1]])).toBe('T');
        expect(shapeIdOf([[0, 0], [1, 0], [2, 0]])).toBe(null);
        expect(shapeIdOf([[0, 0], [1, 0], [2, 0], [4, 0]])).toBe(null);
    });

    it('置き方の数：5×5 の I は 20（たて・よこ）、O は 16、T は 48', () => {
        const all = placementsFor(5, 5);
        expect(all.I).toHaveLength(20);
        expect(all.O).toHaveLength(16);
        expect(all.T).toHaveLength(48);
    });

    it('難しさごとの大きさ・形の数で問題を作り、解は1つで、答えとシードは含まない', () => {
        for (const [difficulty, spec] of Object.entries(SPECS)) {
            for (const seed of [1, 2, 3]) {
                const puzzle = generate(seed, difficulty);
                expect(puzzle.width).toBe(spec.size);
                expect(puzzle.pieces).toHaveLength(spec.count);
                expect(validPuzzle(puzzle)).toBe(true);
                expect(Object.keys(puzzle).sort()).toEqual(['clues', 'height', 'pieces', 'width']);
                const { count, grids } = countSolutions(puzzle, 2);
                expect(count).toBe(1);
                expect(isSolution(puzzle, grids[0])).toBe(true);
            }
        }
    });

    it('数え上げは、全部の塗り方を試した結果と同じ（小さな盤）', () => {
        const random = createRandom(11);
        for (let t = 0; t < 30; t++) {
            const [width, height] = t % 2 ? [3, 5] : [4, 4];
            const n = width * height;
            const pieces = [['L', 'T'], ['I', 'O'], ['S'], ['T', 'O']][t % 4];
            const clues = new Array(n).fill(0);
            for (let k = Math.floor(random() * 4); k > 0; k--) clues[Math.floor(random() * n)] = 1 + Math.floor(random() * 2);
            const puzzle = { width, height, clues, pieces };
            let brute = 0;
            for (let mask = 0; mask < (1 << n); mask++) {
                if (isSolution(puzzle, Array.from({ length: n }, (_, i) => (mask >> i) & 1))) brute++;
            }
            expect(countSolutions(puzzle, 100000).count).toBe(brute);
        }
    });

    it('決まり：接している・同じ形が2つ・丸のとおりでない・白いマスが分かれるものは、答えにならない', () => {
        expect(isSolution(PUZZLE, ANSWER_BLACK)).toBe(true);
        const touching = ANSWER_BLACK.slice();
        touching[11] = 1; // T の下を伸ばして、L に近づけるのではなく T に1マス足す
        expect(isSolution(PUZZLE, touching)).toBe(false);
        const noClue = ANSWER_BLACK.slice();
        noClue[1] = 0; // 黒丸のマスを塗らない
        expect(isSolution(PUZZLE, noClue)).toBe(false);
        const whiteClue = ANSWER_BLACK.slice();
        whiteClue[12] = 1; // 白丸のマスを塗る
        expect(isSolution(PUZZLE, whiteClue)).toBe(false);
        const twice = { ...PUZZLE, pieces: ['T', 'T'] };
        expect(validPuzzle(twice)).toBe(false);
    });

    it('白いマスがつながらなければ答えにならない', () => {
        const puzzle = { width: 4, height: 4, pieces: ['I'], clues: new Array(16).fill(0) };
        // 1 本の I で盤を左右に分けることはできない（4×4 の I は縁か内側の列で、白は2つに分かれない）
        const column = new Array(16).fill(0);
        [1, 5, 9, 13].forEach(i => { column[i] = 1; });
        expect(isSolution(puzzle, column)).toBe(false); // 内側の列は白が左右に分かれる
        const edge = new Array(16).fill(0);
        [0, 4, 8, 12].forEach(i => { edge[i] = 1; });
        expect(isSolution(puzzle, edge)).toBe(true);
    });

    it('check：まちがいのマスと完成', () => {
        const solved = { cells: new Array(25).fill(EMPTY) };
        ANSWER_BLACK.forEach((v, i) => { if (v && !PUZZLE.clues[i]) solved.cells[i] = PAINT; });
        expect(statuePark.check(PUZZLE, solved)).toEqual({ solved: true, errors: [] });
        // 接した形（T の右に L のような塊ができる）は塗ったかたまり全体が赤
        const touch = { cells: solved.cells.slice() };
        touch.cells[3] = PAINT; // T の右に1マス足す（5マスのかたまり）
        const result = statuePark.check(PUZZLE, touch);
        expect(result.solved).toBe(false);
        expect(result.errors).toEqual([0, 1, 2, 3, 6]);
        // 同じ形が2つ
        const twice = { cells: new Array(25).fill(EMPTY) };
        [0, 2, 6, 16, 17, 18, 22].forEach(i => { twice.cells[i] = PAINT; }); // T が2つ（黒丸の 1 を含む）
        expect(statuePark.check(PUZZLE, twice).errors).toEqual([0, 1, 2, 6, 16, 17, 18, 22]);
    });

    it('丸のマスには印を付けられない。同じ印の入力は状態を変えない', () => {
        const state = statuePark.initialState(PUZZLE);
        expect(statuePark.applyInput(PUZZLE, state, { cells: [1, 12], value: PAINT })).toBe(state);
        const next = statuePark.applyInput(PUZZLE, state, { cells: [1, 3, 4], value: PAINT });
        expect(next.cells.filter(v => v === PAINT)).toHaveLength(2);
        expect(state.cells.every(v => v === EMPTY)).toBe(true);
        expect(statuePark.applyInput(PUZZLE, next, { cells: [3], value: PAINT })).toBe(next);
        expect(statuePark.applyInput(PUZZLE, next, { cells: [3], value: 9 })).toBe(next);
    });

    it('一覧の形は、盤の上にちょうど1つできたときだけ「できた」になる', () => {
        const marks = new Array(25).fill(EMPTY);
        [0, 6].forEach(i => { marks[i] = PAINT; }); // 黒丸と合わせて T の途中（3マス）
        expect(formedPieces(PUZZLE, marks).size).toBe(0);
        marks[2] = PAINT; // 黒丸（1番）と合わせて T の4マス
        expect(formedPieces(PUZZLE, marks)).toEqual(new Set(['T']));
    });

    it('理屈で決まるマスは、答えと食い違わない（ヒントを当て続けて解ける）', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const puzzle = generate(4, difficulty);
            const answer = countSolutions(puzzle, 1).grids[0];
            let state = statuePark.initialState(puzzle);
            for (let i = 0; i < 80; i++) {
                const step = deduce(puzzle, state.cells);
                if (!step) break;
                step.cells.forEach(c => expect(Boolean(answer[c])).toBe(step.value === PAINT));
                state = statuePark.applyInput(puzzle, state, { cells: step.cells, value: step.value });
            }
            for (let i = 0; i < 200 && !statuePark.check(puzzle, state).solved; i++) {
                const hint = statuePark.hint(puzzle, state);
                state = statuePark.applyInput(puzzle, state, hint.input);
            }
            expect(statuePark.check(puzzle, state).solved).toBe(true);
            expect(blackGridOf(puzzle, state.cells)).toEqual(answer);
        }
    });

    it('白い印を付けただけでは、塗ったマスにならない', () => {
        const state = { cells: new Array(25).fill(EMPTY) };
        state.cells[3] = DOT;
        expect(blackGridOf(PUZZLE, state.cells)[3]).toBe(0);
    });
});

describe('ヒントの理由', () => {
    it('ヒントを当て続けると解け、どの手も正しく、理由のない文を出さない', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const puzzle = generate(5, difficulty);
            const answer = statuePark.solve(puzzle).solution;
            let state = statuePark.initialState(puzzle);
            for (let i = 0; i < 300 && !statuePark.check(puzzle, state).solved; i++) {
                const hint = statuePark.hint(puzzle, state);
                hint.input.cells.forEach(cell => expect(hint.input.value).toBe(answer.cells[cell]));
                expect(hint.message).not.toContain('行き詰まります');
                state = statuePark.applyInput(puzzle, state, hint.input);
            }
            expect(statuePark.check(puzzle, state).solved).toBe(true);
        }
    });
});

describe('ヒントの文と、理由のマス', () => {
    it('「点線」と言うときは、点線で示すマスがある', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            for (let seed = 1; seed <= 4; seed++) {
                const puzzle = statuePark.generate(seed, difficulty);
                let state = statuePark.initialState(puzzle);
                for (let i = 0; i < 300 && !statuePark.check(puzzle, state).solved; i++) {
                    const hint = statuePark.hint(puzzle, state);
                    expect(hint.message).not.toContain('色の');
                    if (hint.message.includes('点線')) expect(hint.cells.some(x => typeof x === 'object')).toBe(true);
                    state = statuePark.applyInput(puzzle, state, hint.input);
                }
            }
        }
    }, 60000);
});
