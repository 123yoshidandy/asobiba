import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { threeFlips, threeMoves, RED } from '../public/js/three.js';
import { reviewView } from '../public/js/review.js';
import { HOLE } from '../public/js/rules.js';

const three = (level) => ['A', 'B', 'C'].map(name => ({ name, isCPU: true, cpuLevel: level }));
const playOut = (game) => {
    while (!game.isOver()) expect(runCpuStep(game)).toBe(true);
    return game;
};

describe('3人で打つ', () => {
    it('はさんだ他の色は、まじっていてもすべて返る', () => {
        const board = Array(64).fill(0);
        board[1] = 2;
        board[2] = RED;
        board[3] = 1;
        expect(threeFlips(board, 0, 1)).toEqual([1, 2]);
    });

    it('はさめないときは、石のとなりに置ける', () => {
        const board = Array(64).fill(0);
        board[27] = 2;
        expect(threeMoves(board, 1).sort((a, b) => a - b)).toEqual([18, 19, 20, 26, 28, 34, 35, 36]);
    });

    it('どの強さも終局まで進み、記録から同じ盤になる。見直しで最初の盤に戻る', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(three(level), { three: true });
            const first = [...game.board];
            playOut(game);
            expect(game.counts().empty).toBe(0);
            const { players, options, commands } = game.persist();
            expect(Game.replay(players, options, commands).board).toEqual(game.board);
            expect(reviewView(createGameView(game, 0), 0).board).toEqual(first);
        }
    });

    it('協力・ミゼールとは組み合わせない', () => {
        expect(() => new Game(three('easy'), { three: true, misere: true })).toThrow();
        expect(() => new Game(three('easy'), { three: true, coop: true })).toThrow();
    });
});

describe('四隅なし', () => {
    it('四隅が穴になり、終局まで進む', () => {
        const game = new Game(three('easy').slice(0, 2), { noCorners: true });
        for (const sq of [0, 7, 56, 63]) expect(game.board[sq]).toBe(HOLE);
        playOut(game);
        expect(game.board[0]).toBe(HOLE);
    });

    it('指定のない記録は、四隅のある盤のまま', () => {
        const game = new Game(three('easy').slice(0, 2), {});
        expect(game.board[0]).toBe(0);
        expect(game.options).toEqual({});
    });
});
