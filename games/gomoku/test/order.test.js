import { describe, it, expect } from 'vitest';
import Game, { resultText, orderConflict } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { WINDOWS, fivePossible, chooseOrderMove } from '../public/js/order.js';
import { decide, runCpuStep } from '../public/js/cpu-player.js';

const players = [{ name: 'A' }, { name: 'B' }];
const create = (options = {}) => new Game(players, { variant: 'order', black: 0, ...options });
const put = (game, sq, stone) => game.applyCommand(game.current, { type: 'move', sq, stone });

describe('秩序と混沌', () => {
    it('6×6 で、5つ並ぶ場所は32', () => {
        expect(create({ size: 15 }).size).toBe(6);
        expect(WINDOWS).toHaveLength(32);
    });

    it('混沌が置いた石で五がそろっても、秩序の勝ち', () => {
        const game = create();
        for (const [sq, stone] of [[0, 1], [1, 1], [2, 1], [3, 1], [12, 2]]) expect(put(game, sq, stone)).toBe(true);
        expect(game.current).toBe(1);
        expect(put(game, 4, 1)).toBe(true);
        expect(game.winner).toBe(0);
        expect(resultText(game)).toBe('秩序の勝ち（五連）');
    });

    it('色がないと置けない', () => {
        const game = create();
        expect(game.applyCommand(0, { type: 'move', sq: 0 })).toBe(false);
    });

    it('五ができなくなったら混沌の勝ち。記録から再現できる', () => {
        const game = create();
        // 横2つずつの市松模様は、どの5つの並びにも両方の色が入る
        const board = Array.from({ length: 36 }, (_, sq) => 1 + ((Math.floor((sq % 6) / 2) + Math.floor(sq / 6)) % 2));
        expect(fivePossible(board)).toBe(false);
        for (let sq = 0; sq < 36 && !game.isOver(); sq++) expect(put(game, sq, board[sq])).toBe(true);
        expect(game.result.reason).toBe('chaos');
        expect(resultText(game)).toBe('混沌の勝ち（五ができない）');
        const { options, commands } = game.persist();
        expect(Game.replay(players, options, commands).board).toEqual(game.board);
        expect(createGameView(game, 0).marks).toEqual(commands.map(c => c.command.stone));
    });

    it('スワップ・協力・盤の形・3人とは組み合わせない', () => {
        expect(orderConflict({})).toBe(null);
        expect(() => create({ swap: true })).toThrow();
        expect(() => create({ field: 'holes' })).toThrow();
        expect(() => create({ coop: true })).toThrow();
        expect(() => create({ trio: true })).toThrow();
    });

    it('CPU は、秩序なら五を決め、混沌なら止める', () => {
        const board = Array(36).fill(0);
        [0, 1, 2, 3].forEach(sq => { board[sq] = 1; });
        expect(chooseOrderMove(board, 'order', { level: 'strong' })).toEqual({ sq: 4, stone: 1 });
        expect(chooseOrderMove(board, 'chaos', { level: 'normal' })).toEqual({ sq: 4, stone: 2 });
    });

    it('どの強さでも終局まで進む', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(players.map(p => ({ ...p, isCPU: true, cpuLevel: level })), { variant: 'order', seed: 5 });
            for (let i = 0; i < 40 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
            expect(game.isOver()).toBe(true);
        }
    });

    it('ヒントは置く色も返す', () => {
        const command = decide(createGameView(create(), 0), 'normal', { slip: false });
        expect(command.type).toBe('move');
        expect([1, 2]).toContain(command.stone);
    });
});
