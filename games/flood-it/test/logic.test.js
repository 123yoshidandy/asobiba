import { describe, it, expect } from 'vitest';
import floodIt from '../public/js/puzzles/flood-it/index.js';
import {
    PLAN, generate, validPuzzle, startBoard, boardAfter, options, isComplete, planFrom, movesLeft, starsFor, colorForKey
} from '../public/js/puzzles/flood-it/logic.js';

// 手書きの小さな盤（4×4・3色）。0 が左上
const SMALL = {
    size: 4, colors: 3, par: 3, limit: 5,
    cells: [
        0, 1, 1, 2,
        0, 0, 2, 2,
        1, 0, 1, 2,
        1, 1, 1, 0
    ]
};

describe('フラッドイットのロジック', () => {
    it('難しさごとの問題：やさしい 8×8・4色、ふつう 12×12・5色、むずかしい 14×14・6色。同じシードなら同じ問題', () => {
        for (const [difficulty, { size, colors, slack }] of Object.entries(PLAN)) {
            for (const seed of [0, 1, 7, 123456]) {
                const puzzle = generate(seed, difficulty);
                expect(validPuzzle(puzzle)).toBe(true);
                expect(puzzle.size).toBe(size);
                expect(puzzle.colors).toBe(colors);
                expect(puzzle.limit).toBe(puzzle.par + slack);
                expect(generate(seed, difficulty)).toEqual(puzzle);
                expect(new Set(puzzle.cells).size).toBeGreaterThan(1);
            }
        }
    });

    it('領域：左上と同じ色でつながったマス。塗ると、隣り合う同じ色のマスを飲み込んで広がる', () => {
        const board = startBoard(SMALL);
        expect(board.color).toBe(0);
        expect(board.count).toBe(4); // 左上の 0 が (0,0)(1,0)(1,1)(2,1) とつながる
        // 黄（1）に塗る：(0,1)(0,2)、(2,0)、(3,0)(3,1)(3,2)が加わる
        const after = boardAfter(SMALL, [1]);
        expect(after.color).toBe(1);
        expect(after.count).toBe(4 + 2 + 1 + 3 + 1); // (2,2) の 1 も、(2,1) の領域に接する
        expect(after.region[1]).toBe(1);
    });

    it('塗れる色は、領域の隣にあって、領域と別の色だけ', () => {
        const board = startBoard(SMALL);
        expect(options(board, 3).map(o => o.color).sort()).toEqual([1, 2]);
        expect(options(board, 4).map(o => o.color).sort()).toEqual([1, 2]); // 盤にない色は塗れない
    });

    it('目安の手順で、盤全体が1色になる。手数は残りの手数と同じ', () => {
        for (const difficulty of Object.keys(PLAN)) {
            for (let seed = 0; seed < 3; seed++) {
                const puzzle = generate(seed, difficulty);
                const plan = planFrom(startBoard(puzzle), puzzle.colors);
                expect(plan.length).toBe(puzzle.par);
                expect(isComplete(boardAfter(puzzle, plan))).toBe(true);
                expect(movesLeft(puzzle, [])).toBe(puzzle.par);
                expect(movesLeft(puzzle, plan.slice(0, 3))).toBe(puzzle.par - 3); // 次の手は盤だけで決まる
            }
        }
    });

    it('反則：領域と同じ色・隣にない色・手数を使い切ったあと・解けたあとは、塗れない', () => {
        const puzzle = { ...SMALL, limit: 3 };
        const start = { moves: [] };
        expect(floodIt.applyInput(puzzle, start, { color: 0 })).toBe(start);
        expect(floodIt.applyInput(puzzle, start, { color: 2 }).moves).toEqual([2]);
        const used = { moves: [1, 0, 1] }; // 3手使って、まだ1色でない
        expect(floodIt.check(puzzle, used).solved).toBe(false);
        expect(floodIt.applyInput(puzzle, used, { color: 2 })).toBe(used);
        expect(floodIt.applyInput(puzzle, used, { undo: true }).moves).toEqual([1, 0]);
        const done = { moves: [1, 2, 0] };
        expect(floodIt.check(puzzle, done).solved).toBe(true);
        expect(floodIt.applyInput(puzzle, done, { color: 1 })).toBe(done);
    });

    it('上限を超えた手数では、1色になっていてもクリアではない', () => {
        const puzzle = { ...SMALL, limit: 2 };
        expect(floodIt.check(puzzle, { moves: [1, 2, 0] }).solved).toBe(false);
    });

    it('ヒント：手数が足りなくなった盤からは、「待った」を勧める。戻していけば、また解ける', () => {
        const puzzle = { ...SMALL, limit: 3 };
        let state = { moves: [1, 0, 1] };
        const hint = floodIt.hint(puzzle, state);
        expect(hint.input).toEqual({ undo: true });
        for (let i = 0; i < 8 && !floodIt.check(puzzle, state).solved; i++) {
            state = floodIt.applyInput(puzzle, state, floodIt.hint(puzzle, state).input);
        }
        expect(floodIt.check(puzzle, state).solved).toBe(true);
    });

    it('★：目安の手数以内で3つ、余りが余裕の半分以上で2つ、それ以外は1つ', () => {
        const puzzle = { ...SMALL, par: 10, limit: 16 }; // 余裕 6
        expect(starsFor(puzzle, 10)).toBe(3);
        expect(starsFor(puzzle, 6)).toBe(3);
        expect(starsFor(puzzle, 11)).toBe(2);
        expect(starsFor(puzzle, 13)).toBe(2);
        expect(starsFor(puzzle, 14)).toBe(1);
        expect(starsFor(puzzle, 16)).toBe(1);
    });

    it('数字キー：1〜色の数が、色 0〜 に対応する', () => {
        expect(colorForKey('1', 4)).toBe(0);
        expect(colorForKey('4', 4)).toBe(3);
        expect(colorForKey('5', 4)).toBe(-1);
        expect(colorForKey('a', 4)).toBe(-1);
    });
});
