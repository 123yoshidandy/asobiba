import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/car-escape/index.js';
import { validPuzzle, reachable, startPositions, solveFrom } from '../public/js/puzzles/car-escape/logic.js';

describe('車の出口あけのロジック', () => {
    const puzzle = { cars: [[2, 1, 2, 0], [1, 3, 2, 1], [0, 0, 3, 0]] };

    it('車は向きの方向にだけ、ほかの車や壁の手前まで動く', () => {
        expect(validPuzzle(puzzle)).toBe(true);
        expect(validPuzzle({ cars: [[2, 0, 2, 0], [2, 1, 2, 1]] })).toBe(false); // 重なる
        const start = startPositions(puzzle.cars);
        expect(reachable(puzzle.cars, start, 0)).toEqual([0]);
        expect(reachable(puzzle.cars, start, 1).sort()).toEqual([0, 2, 3, 4]);
    });

    it('何マス動かしても1手。赤い車が右のはしに着けばクリア', () => {
        const solved = type.applyInput(puzzle, type.applyInput(puzzle, type.initialState(puzzle), { car: 1, to: 3 }), { car: 0, to: 4 });
        expect(type.check(puzzle, solved).solved).toBe(true);
        expect(solveFrom(puzzle.cars, startPositions(puzzle.cars)).moves).toHaveLength(2);
    });

    it('問題の最短の手数は、解き手の手順の長さと同じ', () => {
        ['easy', 'normal', 'hard'].forEach(difficulty => {
            const made = type.generate(4321, difficulty);
            expect(solveFrom(made.cars, startPositions(made.cars)).moves.length).toBe(made.best);
        });
    });
});
