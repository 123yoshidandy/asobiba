import { describe, it, expect } from 'vitest';
import Game, { DEPTH_2, LENGTH_3, LEVELS } from '../public/js/game.js';
import { MOVES, solvedColors, applyMoves, isSolved, inverse, simplify } from '../public/js/cube.js';
import { solve } from '../public/js/solver.js';
import { swipeMove, VIEWS } from '../public/js/view3d.js';
import { geometry } from '../public/js/cube.js';

describe('立体を回す', () => {
    it('同じ手を4回、手と逆の手で、元に戻る', () => {
        for (const n of [2, 3]) {
            const start = solvedColors(n);
            for (const move of MOVES) {
                expect(applyMoves(start, n, [move, move, move, move])).toEqual(start);
                expect(applyMoves(start, n, [move, inverse(move)])).toEqual(start);
            }
        }
        expect(simplify(['U', 'U', 'U', 'R', 'R\''])).toEqual(['U\'']);
    });

    it('前の面の上の段を左へなぞると、上の面が時計回り', () => {
        const { stickers } = geometry(2);
        const index = stickers.findIndex((s) => s.face === 'F' && s.pos[0] === 1 && s.pos[1] === 1);
        expect(swipeMove(2, index, -50, 0, VIEWS.front)).toBe('U');
        expect(swipeMove(2, index, 50, 0, VIEWS.front)).toBe('U\'');
    });
});

describe('2×2×2 の最短', () => {
    it('手順どおりに回すと完成し、混ぜた手数を超えない', () => {
        const scramble = ['R', 'U', 'F\'', 'D', 'L', 'B\''];
        const colors = applyMoves(solvedColors(2), 2, scramble);
        const solution = solve(colors);
        expect(solution.length).toBeLessThanOrEqual(scramble.length);
        expect(isSolved(applyMoves(colors, 2, solution), 2)).toBe(true);
    });
});

describe('問題', () => {
    it('seed が同じなら同じ形で、難しさの幅に入る', () => {
        for (const level of LEVELS) {
            const game = new Game({ n: 2, level, seed: 5 });
            expect(new Game({ n: 2, level, seed: 5 }).colors).toEqual(game.colors);
            expect(game.par()).toBeGreaterThanOrEqual(DEPTH_2[level][0]);
            expect(game.par()).toBeLessThanOrEqual(DEPTH_2[level][1]);
            expect(new Game({ n: 3, level, seed: 5 }).scramble).toHaveLength(LENGTH_3[level]);
        }
    });

    it('ヒントに従うと完成し、記録から同じ形になる', () => {
        for (const n of [2, 3]) {
            const game = new Game({ n, level: 'normal', seed: 8 });
            game.applyCommand({ type: 'turn', move: 'R' });
            game.applyCommand({ type: 'turn', move: 'U' });
            game.applyCommand({ type: 'undo' });
            expect(Game.replay(game.options, game.commands).colors).toEqual(game.colors);
            for (let i = 0; i < 60 && !game.solved; i++) game.applyCommand({ type: 'turn', move: game.solution()[0] });
            expect(game.solved).toBe(true);
            expect(game.applyCommand({ type: 'turn', move: 'R' })).toBe(false);
        }
    });
});
