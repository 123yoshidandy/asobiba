import { describe, it, expect } from 'vitest';
import {
    generate, countSolutions, shapeOf, cellsOf, edgeBetween, edgeEnds, edgeCells, edgeCount, rectEdges, edgesOfRects, regionsOf, crossesOf, SIZES
} from '../public/js/puzzles/tatamibari/logic.js';
import tatamibari from '../public/js/puzzles/tatamibari/index.js';

// 4×4：A A B B / A A C D / E E C D / E E C D
const GRID = { width: 4, height: 4, clues: [[0, 's'], [3, 'h'], [7, 'v'], [10, 'v'], [12, 's']] };
const RECTS = [[0, 0, 1, 1], [0, 2, 0, 3], [1, 2, 3, 2], [1, 3, 3, 3], [2, 0, 3, 1]];

describe('タタミバリのロジック', () => {
    it('長方形の形・マス', () => {
        expect(shapeOf([0, 0, 1, 1])).toBe('s');
        expect(shapeOf([0, 0, 0, 1])).toBe('h');
        expect(shapeOf([0, 0, 2, 0])).toBe('v');
        expect(cellsOf([0, 1, 1, 2], 4)).toEqual([1, 2, 5, 6]);
    });

    it('辺の番号は、点・辺・マスの間で行き来できる', () => {
        const edges = new Set();
        for (let e = 0; e < edgeCount(GRID); e++) {
            const [x1, y1, x2, y2] = edgeEnds(GRID, e);
            expect(edgeBetween(GRID, x1, y1, x2, y2)).toBe(e);
            expect(edgeBetween(GRID, x2, y2, x1, y1)).toBe(e);
            const [a, b] = edgeCells(GRID, e);
            expect(Math.abs(a - b) === 1 || Math.abs(a - b) === 4).toBe(true);
            edges.add(e);
        }
        expect(edges.size).toBe(24);
        // 盤面のふちの上は辺ではない
        expect(edgeBetween(GRID, 0, 0, 1, 0)).toBe(-1);
        expect(edgeBetween(GRID, 0, 0, 0, 1)).toBe(-1);
        expect(edgeBetween(GRID, 4, 1, 4, 2)).toBe(-1);
    });

    it('長方形のふちの辺（盤面のふちは除く）', () => {
        expect(rectEdges(GRID, [0, 0, 1, 1]).length).toBe(4);
        expect(rectEdges(GRID, [1, 1, 2, 2]).length).toBe(8);
    });

    it('正しい分け方で解け、答えは1つ', () => {
        const state = { edges: edgesOfRects(GRID, RECTS) };
        expect(tatamibari.check(GRID, state)).toEqual({ solved: true, errors: [] });
        expect(countSolutions(GRID, 2).count).toBeGreaterThanOrEqual(1);
        const { regions } = regionsOf(GRID, state.edges);
        expect(regions.length).toBe(5);
    });

    it('記号と形がちがう領域・記号のない領域・十字はまちがい', () => {
        const wrongShape = tatamibari.check(GRID, { edges: edgesOfRects(GRID, [[0, 0, 0, 1]]) });
        expect(wrongShape.solved).toBe(false);
        expect(wrongShape.errors).toEqual([0, 1]);
        const none = tatamibari.check(GRID, { edges: edgesOfRects(GRID, [[1, 0, 1, 0]]) });
        expect(none.errors).toEqual([4]);
        const cross = [[1, 2, 2, 2], [2, 2, 3, 2], [2, 1, 2, 2], [2, 2, 2, 3]].map(([a, b, c, d]) => edgeBetween(GRID, a, b, c, d));
        expect(crossesOf(GRID, cross)).toEqual([[2, 2]]);
        expect(tatamibari.check(GRID, { edges: cross.sort((x, y) => x - y) }).errors).toEqual([5, 6, 9, 10]);
    });

    it('まだ分けていない（領域が大きい）うちは、まちがいを出さない', () => {
        expect(tatamibari.check(GRID, { edges: [] })).toEqual({ solved: false, errors: [] });
        expect(tatamibari.check(GRID, { edges: edgesOfRects(GRID, [RECTS[0], RECTS[1]]) })).toEqual({ solved: false, errors: [] });
    });

    it('領域の中によけいな線があれば、解けたことにならない', () => {
        const stray = edgeBetween(GRID, 1, 0, 1, 1); // 長方形 A の中のマスの間
        const result = tatamibari.check(GRID, { edges: [...edgesOfRects(GRID, RECTS), stray].sort((x, y) => x - y) });
        expect(result.solved).toBe(false);
        expect(result.errors).toEqual([0, 1]);
    });

    it('線は、引く・消すで増減し、入力は状態を書き換えない', () => {
        const state = tatamibari.initialState(GRID);
        const drawn = tatamibari.applyInput(GRID, state, { edges: [5, 3], value: 1 });
        expect(drawn.edges).toEqual([3, 5]);
        expect(state.edges).toEqual([]);
        expect(tatamibari.applyInput(GRID, drawn, { edges: [3], value: 1 })).toBe(drawn);
        expect(tatamibari.applyInput(GRID, drawn, { edges: [3], value: 0 }).edges).toEqual([5]);
        expect(tatamibari.applyInput(GRID, drawn, { edges: [999], value: 1 })).toBe(drawn);
    });

    it('難しさごとの大きさで、記号が各長方形に1つの問題を作る', () => {
        for (const [difficulty, size] of Object.entries(SIZES)) {
            const puzzle = generate(5, difficulty);
            expect(puzzle.width).toBe(size);
            expect(puzzle.height).toBe(size);
            const { count, solutions } = countSolutions(puzzle, 2);
            expect(count).toBe(1);
            expect(solutions[0].length).toBe(puzzle.clues.length);
            // 答えの長方形は、どれも記号の形で、十字がない
            const edges = edgesOfRects(puzzle, solutions[0]);
            expect(crossesOf(puzzle, edges)).toEqual([]);
            solutions[0].forEach(rect => expect(puzzle.clues.some(([cell, type]) => cellsOf(rect, puzzle.width).includes(cell) && type === shapeOf(rect))).toBe(true));
            expect(tatamibari.check(puzzle, { edges }).solved).toBe(true);
        }
    });

    it('ヒントは、まちがった線を消してから、長方形のふちを引く', () => {
        const puzzle = generate(3, 'easy');
        const answer = tatamibari.solve(puzzle).solution;
        const wrong = [...Array(edgeCount(puzzle)).keys()].find(e => !answer.edges.includes(e));
        const hint = tatamibari.hint(puzzle, { edges: [wrong] });
        expect(hint.input).toEqual({ edges: [wrong], value: 0 });
        const first = tatamibari.hint(puzzle, tatamibari.initialState(puzzle));
        expect(first.input.value).toBe(1);
        first.input.edges.forEach(e => expect(answer.edges).toContain(e));
    });
});

describe('ヒントの理由', () => {
    it('ヒントを当て続けると解け、どの手も正しく、理由のない文を出さない', () => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const puzzle = generate(5, difficulty);
            const answer = tatamibari.solve(puzzle).solution;
            let state = tatamibari.initialState(puzzle);
            for (let i = 0; i < 300 && !tatamibari.check(puzzle, state).solved; i++) {
                const hint = tatamibari.hint(puzzle, state);
                hint.input.edges.forEach(edge => expect(answer.edges).toContain(edge));
                expect(hint.message).not.toContain('こうなります');
                expect(hint.message).not.toContain('undefined');
                // 文が指すマスは、長方形の中にあっても渡す
                if (hint.message.includes('点線の丸のマス')) expect(hint.cells.some(x => x.why !== undefined)).toBe(true);
                state = tatamibari.applyInput(puzzle, state, hint.input);
            }
            expect(tatamibari.check(puzzle, state).solved).toBe(true);
        }
    });
});
