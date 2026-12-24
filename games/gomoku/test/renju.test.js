import { describe, it, expect } from 'vitest';
import { renjuFoul, createBoard, BLACK, WHITE } from '../public/js/rules.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';

// 15路の盤。点は [列, 行]
const foul = (black, [x, y], white = []) => {
    const board = createBoard(15);
    for (const [c, r] of black) board[r * 15 + c] = BLACK;
    for (const [c, r] of white) board[r * 15 + c] = WHITE;
    return renjuFoul(board, 15, y * 15 + x);
};
const CROSS = [[6, 7], [8, 7], [7, 6], [7, 8]];

describe('連珠の禁じ手', () => {
    it('三々・四々・長連', () => {
        expect(foul(CROSS, [7, 7])).toBe('threes');
        expect(foul([[4, 7], [5, 7], [6, 7], [7, 4], [7, 5], [7, 6]], [7, 7])).toBe('fours');
        expect(foul([[2, 7], [3, 7], [4, 7], [5, 7], [7, 7]], [6, 7])).toBe('overline');
        // 同じ直線の上の四々
        expect(foul([[3, 7], [5, 7], [7, 7], [9, 7]], [6, 7])).toBe('fours');
    });

    it('四三は打てる。五になる手は禁じ手より優先', () => {
        expect(foul([[4, 7], [5, 7], [6, 7], [7, 5], [7, 6]], [7, 7])).toBe(null);
        expect(foul([[3, 7], [4, 7], [5, 7], [6, 7], [7, 6], [7, 8], [6, 6], [8, 8]], [7, 7])).toBe(null);
    });

    it('端を止められた三と、伸ばす点が禁じ手の見せかけの三は数えない', () => {
        expect(foul(CROSS, [7, 7], [[5, 7]])).toBe(null);
        expect(foul(CROSS, [7, 7], [[4, 7]])).toBe('threes');
        // 右に伸ばす点が長連なので、横は三ではない
        expect(foul([...CROSS, [9, 4], [9, 5], [9, 6], [9, 8], [9, 9]], [7, 7], [[4, 7]])).toBe(null);
    });

    it('黒は禁じ手を打てず、白は打てる。ビューに禁じ手の点が出る', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], { variant: 'renju', black: 0 });
        const at = (x, y) => y * 15 + x;
        const moves = [at(6, 7), at(0, 0), at(8, 7), at(2, 0), at(7, 6), at(4, 0), at(7, 8), at(6, 0)];
        moves.forEach(sq => expect(game.applyCommand(game.current, { type: 'move', sq })).toBe(true));
        expect(createGameView(game, 0).forbidden).toContainEqual({ sq: at(7, 7), type: 'threes' });
        expect(game.applyCommand(0, { type: 'move', sq: at(7, 7) })).toBe(false);
    });

    it('10路・盤の形・3人とは併用できない', () => {
        const two = [{ name: 'a' }, { name: 'b' }];
        expect(() => new Game(two, { variant: 'renju', size: 10 })).toThrow();
        expect(() => new Game(two, { variant: 'renju', field: 'torus' })).toThrow();
    });

    it('CPU どうしで最後まで進み、再現できる', () => {
        const game = new Game([{ name: 'a', isCPU: true, cpuLevel: 'normal' }, { name: 'b', isCPU: true, cpuLevel: 'normal' }], { variant: 'renju', seed: 3 });
        for (let i = 0; i < 225 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
        expect(game.isOver()).toBe(true);
        const { players, options, commands } = game.persist();
        expect(Game.replay(players, options, commands).board).toEqual(game.board);
    });
});
