import { describe, it, expect } from 'vitest';
import { KINDS, polygon, overlaps, inside, outline, unpackLoops, snap, sign } from '../public/js/puzzles/seven-plates/logic.js';
import type, { PROBLEMS, buildProblem, solutionState } from '../public/js/puzzles/seven-plates/index.js';

const all = Object.entries(PROBLEMS).flatMap(([difficulty, list]) => list.map(problem => ({ difficulty, problem })));

describe('タングラムの形', () => {
    it('30題以上あり、id が重ならない', () => {
        expect(all.length).toBeGreaterThanOrEqual(30);
        expect(new Set(all.map(a => a.problem.id)).size).toBe(all.length);
    });

    it('どの形にも、すき間なく・重なりなく埋める答えがある', () => {
        for (const { difficulty, problem } of all) {
            const puzzle = buildProblem(problem, difficulty);
            expect(type.check(puzzle, solutionState(problem)), problem.id).toEqual({ solved: true, errors: [] });
        }
    });

    it('同じ形の板を入れ替えても解けている。ずらすと解けていない', () => {
        const { difficulty, problem } = all[0];
        const puzzle = buildProblem(problem, difficulty);
        const answer = solutionState(problem).p;
        const swapped = { p: [answer[1], answer[0], answer[2], answer[4], answer[3], answer[5], answer[6]] };
        expect(type.check(puzzle, swapped).solved).toBe(true);
        const moved = { p: answer.map((p, i) => (i === 0 ? [p[0] + 1, ...p.slice(1)] : p)) };
        expect(type.check(puzzle, moved).solved).toBe(false);
    });

    it('√2 を含む数の大小を、誤差なしで比べる', () => {
        expect(sign([3, -2])).toBe(1);   // 3 > 2√2
        expect(sign([-3, 2])).toBe(-1);
        expect(sign([7, -5])).toBe(-1);  // 7 < 5√2
        expect(sign([0, 0])).toBe(0);
    });

    it('45度に回した板も、触れるだけなら重ならない', () => {
        const a = polygon('Q', [0, 0, 0, 0, 1, 0]);
        const b = polygon('Q', [0, 2, 0, 0, 1, 0]);
        expect(overlaps(a, b)).toBe(false);
        expect(overlaps(a, polygon('Q', [0, 1, 0, 0, 1, 0]))).toBe(true);
        expect(inside(a, outline([a, b]))).toBe(true);
    });

    it('近くに置くと、角に吸いつく', () => {
        const { difficulty, problem } = all[0];
        const puzzle = buildProblem(problem, difficulty);
        const [x, , y, , r, f] = solutionState(problem).p[0];
        const to = snap(puzzle, type.initialState(puzzle), 0, [x + 0.3, y - 0.3], r, f, 0.8);
        const poly = polygon(KINDS[0], [...to, r, f]);
        expect(inside(poly, unpackLoops(puzzle.loops))).toBe(true);
    });
});
