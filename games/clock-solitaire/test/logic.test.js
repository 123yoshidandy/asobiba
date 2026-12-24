import { test, expect } from 'vitest';
import clock from '../public/js/puzzles/clock-solitaire/index.js';
import { playedState, canFinish } from '../public/js/puzzles/clock-solitaire/logic.js';

const piles = (entries) => ({ piles: Array.from({ length: 13 }, (_, i) => entries[i] ?? []) });

test('選んだ札の番号の場所が、次の山になる', () => {
    const puzzle = piles({ 12: [2, 4], 2: [25] });
    expect(playedState(puzzle, { moves: '0' }).at).toBe(2);
    expect(clock.applyInput(puzzle, { moves: '' }, { pick: 3 })).toEqual({ moves: '' });
});

test('空の山へ行く選び方は、選びきれないと分かる', () => {
    const puzzle = piles({ 12: [2, 4], 2: [25] });
    expect(canFinish(puzzle, playedState(puzzle, { moves: '1' }))).toBe(false);
});

test('配りは解けて、同じシードから同じ配り', () => {
    for (const difficulty of ['easy', 'normal', 'hard']) {
        const puzzle = clock.generate(11, difficulty);
        expect(clock.generate(11, difficulty)).toEqual(puzzle);
        expect(clock.check(puzzle, clock.solve(puzzle).solution).solved).toBe(true);
    }
});
