import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { decide, runCpuStep, normalizeLevel, CPU_LEVELS } from '../public/js/cpu-player.js';
import { winningCells } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { newGame, give, place, play } from './helpers.js';

describe('CPU', () => {
    it('3段階で、知らない id はふつう', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        ['x', null, undefined].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
    });

    it('ふつうとつよいは、そろう場所があれば置く', () => {
        const game = play(newGame(), [[0, 0], [1, 1], [2, 2]]);
        give(game, 3);
        for (const level of ['normal', 'strong']) expect(decide(createGameView(game, game.current), level)).toEqual({ type: 'place', to: 3 });
    });

    it('ふつうとつよいは、相手がすぐそろえられる駒を渡さない', () => {
        const game = play(newGame(), [[0, 0], [1, 1], [2, 2]]);
        for (const level of ['normal', 'strong']) {
            const command = decide(createGameView(game, game.current), level);
            expect(command.type).toBe('give');
            expect(winningCells([...game.board], command.piece)).toEqual([]);
        }
    });

    it('どの強さでも、CPU どうしは最後まで進み、記録から再現できる', () => {
        for (const level of CPU_LEVELS) {
            for (const square of [false, true]) {
                const { game } = playMatch({ levels: [level, level], seed: 3, opening: 0, square });
                expect(game.isOver(), level).toBe(true);
            }
        }
    });

    it('同じ局面なら同じ手（乱数は局面から作る）', () => {
        const game = play(newGame(), [[0, 0]]);
        for (const level of CPU_LEVELS) {
            const view = createGameView(game, game.current);
            expect(decide(view, level)).toEqual(decide(view, level));
        }
    });

    it('CPU の番でなければ打たない', () => {
        const game = newGame([false, true]);
        expect(runCpuStep(game)).toBe(false);
        expect(place(game, 0)).toBe(false);
    });

    it('強さの順に勝ち越す', () => {
        const strong = runMatches({ games: 20, a: 'strong', b: 'normal' });
        expect(strong.winsA).toBeGreaterThanOrEqual(12);
        const normal = runMatches({ games: 20, a: 'normal', b: 'easy' });
        expect(normal.winsA).toBeGreaterThanOrEqual(16);
    });
});
