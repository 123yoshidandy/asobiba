import { test, expect } from 'vitest';
import tripleTile from '../public/js/puzzles/triple-tile/index.js';
import { playedState, addToTray } from '../public/js/puzzles/triple-tile/logic.js';

test('上に重なった札は取れず、同じ絵が3枚そろうと消える', () => {
    const puzzle = { tiles: [[0, 0, 0, 1], [1, 1, 1, 0], [4, 0, 0, 0]] };
    expect(tripleTile.applyInput(puzzle, { moves: '' }, { take: 0 })).toEqual({ moves: '' });
    expect(addToTray([0, 1, 0], 0)).toEqual([1]);
    expect(playedState(puzzle, { moves: '01' }).tray).toEqual([0]);
});

test('山は必ず解けて、同じシードから同じ山', () => {
    for (const difficulty of ['easy', 'normal', 'hard']) {
        const puzzle = tripleTile.generate(11, difficulty);
        expect(puzzle.tiles.length % 3).toBe(0);
        expect(tripleTile.generate(11, difficulty)).toEqual(puzzle);
        expect(tripleTile.check(puzzle, tripleTile.solve(puzzle).solution).solved).toBe(true);
    }
});
