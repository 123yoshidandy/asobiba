import { test, expect } from 'vitest';
import yukon from '../public/js/puzzles/yukon/index.js';
import { canMove, startBoard, move, playedState, hasMove } from '../public/js/puzzles/yukon/logic.js';

test('番号がそろっていない札も、上に乗せたまま動かせる。同じ色の上には置けない', () => {
    const puzzle = { ranks: 8, columns: [[0, 45, 16, 2], [20], [5]], down: [0, 0, 0] };
    const board = startBoard(puzzle);
    expect(canMove(puzzle, board, 0, 1, 1)).toBe(true);
    expect(canMove(puzzle, board, 0, 1, 2)).toBe(false);
    expect(move(board, 0, 1, 1).columns[1]).toEqual([20, 45, 16, 2]);
});

test('伏せ札は動かせず、上の札がなくなると表になる', () => {
    const puzzle = { ranks: 8, columns: [[3, 17], [5]], down: [1, 0] };
    expect(canMove(puzzle, startBoard(puzzle), 0, 0, 1)).toBe(false);
    expect(playedState(puzzle, { moves: '011' }).down[0]).toBe(0);
});

test('配りは解けて、同じシードから同じ配り', () => {
    for (const difficulty of ['easy', 'normal', 'hard']) {
        const puzzle = yukon.generate(11, difficulty);
        expect(yukon.generate(11, difficulty)).toEqual(puzzle);
        expect(yukon.check(puzzle, yukon.solve(puzzle).solution).solved).toBe(true);
    }
});

test('動かせる手がないことが分かる', () => {
    // A と 2 が伏せ札の下にあり、表の2枚は同じ色（問題にない札は、組札に積んだ扱いになる）
    expect(hasMove({ ranks: 8 }, startBoard({ ranks: 8, columns: [[0, 3], [1, 5]], down: [1, 1] }))).toBe(false);
    expect(hasMove({ ranks: 8 }, startBoard({ ranks: 8, columns: [[0], [5]], down: [0, 0] }))).toBe(true);
});
