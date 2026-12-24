// 立体と手の記録の決まり
import { describe, it, expect } from 'vitest';
import Game, { normalizeLevel, normalizeSize } from '../public/js/game.js';
import { MOVES, solvedColors, applyMoves, applyMove, isSolved } from '../public/js/cube.js';
import { distance, solve } from '../public/js/solver.js';
import { createRandom } from '../public/js/random.js';

describe('最短の手数', () => {
    it('完成は0手、1回回した形は1手、同じ面を2回は2手', () => {
        expect(distance(solvedColors(2))).toBe(0);
        for (const move of MOVES) {
            expect(distance(applyMove(solvedColors(2), 2, move))).toBe(1);
            expect(distance(applyMoves(solvedColors(2), 2, [move, move]))).toBe(2);
        }
    });

    it('向かいの面を逆に回した形は、持ち方を変えただけなので0手', () => {
        for (const moves of [['U', 'D\''], ['R', 'L\''], ['F', 'B\'']]) {
            const colors = applyMoves(solvedColors(2), 2, moves);
            expect(isSolved(colors, 2)).toBe(true);
            expect(distance(colors)).toBe(0);
        }
    });

    it('どれだけ混ぜても14手以内で解ける', () => {
        const random = createRandom(1);
        for (let i = 0; i < 100; i++) {
            const moves = Array.from({ length: 40 }, () => MOVES[Math.floor(random() * MOVES.length)]);
            const colors = applyMoves(solvedColors(2), 2, moves);
            const solution = solve(colors);
            expect(solution.length).toBeLessThanOrEqual(14);
            expect(isSolved(applyMoves(colors, 2, solution), 2)).toBe(true);
        }
    });
});

describe('手の記録', () => {
    it('できない操作は断り、記録に残さない', () => {
        const game = new Game({ n: 2, level: 'normal', seed: 2 });
        for (const command of [null, { type: 'undo' }, { type: 'turn', move: 'X' }, { type: 'fly' }]) {
            expect(game.applyCommand(command)).toBe(false);
        }
        expect(game.commands).toHaveLength(0);
        expect(() => Game.replay(game.options, [{ type: 'undo' }])).toThrow();
    });

    it('ヒントは数えるだけで形を変えず、決まりにない設定は既定にする', () => {
        const game = new Game({ n: 2, level: 'normal', seed: 2 });
        const colors = [...game.colors];
        game.applyCommand({ type: 'hint' });
        expect(game.hints).toBe(1);
        expect(game.colors).toEqual(colors);
        expect(normalizeSize(4)).toBe(2);
        expect(normalizeLevel('hard')).toBe('normal');
    });
});
