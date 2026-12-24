import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { applyMove, legalMoves, initialBoard } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = (level = null) => [0, 1].map(i => ({ name: `P${i}`, isCPU: Boolean(level), cpuLevel: level }));
const total = (board) => board.reduce((sum, n) => sum + n, 0);

describe('オワリ', () => {
    it('ストアには蒔かず、2個か3個になった相手の穴を続けて取る', () => {
        const board = [0, 0, 0, 0, 0, 3, 0, 1, 2, 4, 0, 0, 0, 0];
        const r = applyMove(board, 0, 5, 'oware');
        expect(r.path).toEqual([7, 8, 9]);
        expect(r.captured).toBeNull();   // 最後の穴が5個
        const r2 = applyMove([0, 0, 0, 0, 0, 2, 0, 1, 2, 4, 0, 0, 0, 0], 0, 5, 'oware');
        expect(r2.captured).toMatchObject({ count: 5, holes: [8, 7] });
        expect(r2.board[6]).toBe(5);
    });

    it('相手の種を全部取る手は、何も取らない', () => {
        const r = applyMove([1, 0, 0, 0, 0, 2, 0, 1, 2, 0, 0, 0, 0, 0], 0, 5, 'oware');
        expect(r.captured).toBeNull();
        expect(r.board[7]).toBe(2);
    });

    it('相手の側が空なら、種が渡る手だけ', () => {
        const board = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0];
        expect(legalMoves(board, 0, 'oware')).toEqual([5]);
        expect(legalMoves(board, 0)).toEqual([0, 5]);
    });

    it('CPU どうしの対局が最後まで進み、記録から同じ盤になる。種の数は変わらない', () => {
        for (const level of ['easy', 'normal']) {
            const game = new Game(players(level), { variant: 'oware' });
            for (let i = 0; i < 400 && !game.isOver(); i++) {
                expect(runCpuStep(game)).toBe(true);
                expect(total(game.board)).toBe(total(initialBoard()));
            }
            expect(game.isOver()).toBe(true);
            const { players: list, options, commands } = game.persist();
            expect(Game.replay(list, options, commands).board).toEqual(game.board);
            expect(createGameView(game, 0).variant).toBe('oware');
        }
    });

    it('部屋の設定で作れる。はじめはカラハで、記録に入れない', () => {
        const defaults = definition.settings.defaults();
        const make = (settings) => definition.create({ players: players(), settings, firstSeat: 0, now: 0 });
        expect(make(defaults).options.variant).toBeUndefined();
        expect(make(definition.settings.validate({ variant: 'oware' }, defaults)).options.variant).toBe('oware');
        expect(definition.settings.validate({ variant: 'x' }, defaults).variant).toBe('kalah');
    });
});
