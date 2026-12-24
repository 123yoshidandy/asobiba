import { describe, it, expect } from 'vitest';
import { generate, completable, findTrail, trimPath, neighborsOf, SPECS } from '../public/js/puzzles/one-stroke/logic.js';
import oneStroke from '../public/js/puzzles/one-stroke/index.js';

describe('一筆書きのロジック', () => {
    it('引けるかの判定：奇点が4つの図と、離れた図は引けない', () => {
        expect(completable([[0, 1], [0, 2], [0, 3]])).toBe(false);
        expect(completable([[0, 1], [2, 3]])).toBe(false);
        expect(completable([[0, 1], [1, 2]], 1)).toBe(false);
        expect(completable([[0, 1], [1, 2]], 0)).toBe(true);
    });

    it('線は、同じ辺を2回通る手前で切れる', () => {
        const puzzle = { width: 2, height: 2, edges: [[0, 1], [1, 3]] };
        expect(trimPath(puzzle, [0, 1, 0])).toEqual([0, 1]);
        expect(trimPath(puzzle, [0, 3])).toEqual([0]);
        expect(trimPath(puzzle, [2, 0])).toEqual([]);
    });

    it('どの難しさでも、線の本数が範囲の中で、引き切れる', () => {
        for (const [difficulty, spec] of Object.entries(SPECS)) {
            for (let seed = 1; seed <= 10; seed++) {
                const puzzle = generate(seed, difficulty);
                expect(puzzle.edges.length).toBeGreaterThanOrEqual(spec.min);
                expect(puzzle.edges.length).toBeLessThanOrEqual(spec.max);
                if (spec.odd !== null) expect(neighborsOf(puzzle).filter(list => list.length % 2)).toHaveLength(spec.odd);
                expect(oneStroke.check(puzzle, { paths: [findTrail(puzzle)] }).solved).toBe(true);
            }
        }
    });

    it('引き切れない始め方をしたら、ヒントは戻すように言う', () => {
        const puzzle = { width: 2, height: 2, edges: [[0, 1], [0, 2], [0, 3], [1, 3], [2, 3]] };
        const hint = oneStroke.hint(puzzle, { paths: [[1, 0]] });
        expect(hint.input).toEqual({ type: 'path', cells: [] });
    });
});
