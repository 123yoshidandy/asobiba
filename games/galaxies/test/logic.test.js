import { describe, it, expect } from 'vitest';
import {
    generate, countSolutions, dotCells, mirrorCell, edgeBetween, edgeEnds, edgeCells, edgeCount, edgesOfOwners, regionsOf, analyze, SIZES
} from '../public/js/puzzles/galaxies/logic.js';
import galaxies from '../public/js/puzzles/galaxies/index.js';

// 4×4：A A B B / C D B B / C E E E / C F F F（白丸は、辺の真ん中・角の点・マスの中心）
const GRID = { width: 4, height: 4, dots: [[2, 1], [6, 2], [1, 5], [3, 3], [5, 5], [5, 7]] };
const LAYOUT = [0, 0, 1, 1, 2, 3, 1, 1, 2, 4, 4, 4, 2, 5, 5, 5]; // 白丸の並び（Y, X の順）の番号
const SORTED = { ...GRID, dots: GRID.dots.slice().sort((a, b) => a[1] - b[1] || a[0] - b[0]) };

describe('ギャラクシーのロジック', () => {
    it('白丸が接するマスと、180度回したときの行き先', () => {
        expect(dotCells(GRID, [1, 1])).toEqual([0]);
        expect(dotCells(GRID, [2, 1])).toEqual([0, 1]);
        expect(dotCells(GRID, [2, 2])).toEqual([0, 1, 4, 5]);
        expect(mirrorCell(GRID, [2, 1], 0)).toBe(1);
        expect(mirrorCell(GRID, [6, 2], 2)).toBe(7);
        expect(mirrorCell(GRID, [1, 1], 1)).toBe(-1);
        expect(mirrorCell(GRID, [3, 3], 5)).toBe(5);
    });

    it('辺の番号は、点・辺・マスの間で行き来できる', () => {
        for (let e = 0; e < edgeCount(GRID); e++) {
            const [x1, y1, x2, y2] = edgeEnds(GRID, e);
            expect(edgeBetween(GRID, x1, y1, x2, y2)).toBe(e);
            const [a, b] = edgeCells(GRID, e);
            expect(Math.abs(a - b) === 1 || Math.abs(a - b) === 4).toBe(true);
        }
        expect(edgeCount(GRID)).toBe(24);
        expect(edgeBetween(GRID, 0, 0, 1, 0)).toBe(-1);
    });

    it('正しい分け方で解け、答えは1つ。線の引き方が決まる', () => {
        const owners = LAYOUT;
        const puzzle = SORTED;
        const sorted = puzzle.dots.map(dot => GRID.dots.findIndex(d => d[0] === dot[0] && d[1] === dot[1]));
        const mine = owners.map(i => sorted.indexOf(i));
        const state = { edges: edgesOfOwners(puzzle, mine) };
        expect(galaxies.check(puzzle, state)).toEqual({ solved: true, errors: [] });
        expect(countSolutions(puzzle, 2).count).toBe(1);
        expect(regionsOf(puzzle, state.edges).regions.length).toBe(6);
        expect(galaxies.solve(puzzle).solution).toEqual(state);
    });

    it('点対称でない領域・白丸のない領域・白丸をまたぐ線はまちがい。白丸が2つ入る領域はまだ未完成', () => {
        const only = (cells) => ({ edges: edgesOfOwners(SORTED, Array.from({ length: 16 }, (_, c) => (cells.includes(c) ? 9 : -1))) });
        expect(galaxies.check(SORTED, only([0, 1, 4])).errors).toEqual([0, 1, 4]);
        expect(galaxies.check(SORTED, only([15])).errors).toEqual([15]);
        expect(galaxies.check(SORTED, only([0])).errors).toEqual([0, 1]);
        const two = galaxies.check(SORTED, only([2, 3, 6, 7, 10, 11]));
        expect(two.solved).toBe(false);
        expect(analyze(SORTED, only([2, 3, 6, 7, 10, 11]).edges).regions.some(r => r.touching.length === 2)).toBe(true);
    });

    it('よけいな線が残っていると、解けたことにならない', () => {
        const owners = [0, 0, 1, 1, 2, 3, 1, 1, 2, 4, 4, 4, 2, 5, 5, 5];
        const sorted = SORTED.dots.map(dot => GRID.dots.findIndex(d => d[0] === dot[0] && d[1] === dot[1]));
        const state = { edges: edgesOfOwners(SORTED, owners.map(i => sorted.indexOf(i))) };
        const extra = { edges: [...state.edges, edgeBetween(SORTED, 2, 1, 3, 1)].sort((a, b) => a - b) };
        const result = galaxies.check(SORTED, extra);
        expect(result.solved).toBe(false);
        expect(result.errors.length).toBeGreaterThan(0);
    });

    it('問題は難しさごとの大きさで、解が1つ', () => {
        for (const level of ['easy', 'normal', 'hard']) {
            for (const seed of [1, 2, 3]) {
                const puzzle = generate(seed, level);
                expect(puzzle.width).toBe(SIZES[level]);
                expect(puzzle.dots.length).toBeGreaterThan(1);
                expect(countSolutions(puzzle, 2).count).toBe(1);
            }
        }
    });

    it('同じ白丸のマスに2つの白丸が接する問題には、解がない', () => {
        expect(countSolutions({ width: 3, height: 3, dots: [[3, 3], [4, 3]] }).count).toBe(0);
    });
});

describe('ヒントの理由', () => {
    it('最後まで、答えを見せずに理由を付けて正しい線で進む', () => {
        for (const seed of [1, 2, 3]) {
            const puzzle = generate(seed, 'normal');
            const { solution } = galaxies.solve(puzzle);
            let state = galaxies.initialState(puzzle);
            for (let i = 0; i < 100 && !galaxies.check(puzzle, state).solved; i++) {
                const { input, cells, message } = galaxies.hint(puzzle, state);
                // 引く辺は、そのまま画面に渡す
                expect(cells.filter(x => x?.k === 'edge').map(x => x.i)).toEqual(input.edges);
                expect(message).not.toContain('答えを示します');
                for (const edge of input.edges) expect(solution.edges).toContain(edge);
                state = galaxies.applyInput(puzzle, state, input);
            }
            expect(galaxies.check(puzzle, state).solved).toBe(true);
        }
    });

    it('ちがう線のヒントは、その線を示す', () => {
        const puzzle = generate(1, 'easy');
        const { solution } = galaxies.solve(puzzle);
        const wrong = Array.from({ length: edgeCount(puzzle) }, (_, e) => e).find(e => !solution.edges.includes(e));
        const hint = galaxies.hint(puzzle, { edges: [wrong] });
        expect(hint.input).toEqual({ edges: [wrong], value: 0 });
        expect(hint.cells).toContainEqual({ k: 'edge', i: wrong, wrong: true });
    });
});
