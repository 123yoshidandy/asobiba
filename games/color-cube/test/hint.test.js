// ヒント（次の1手）。2×2×2 は最短の手順、3×3×3 は混ぜた手と回した手を逆にたどる
import { describe, it, expect } from 'vitest';
import Game, { LEVELS } from '../public/js/game.js';
import { distance } from '../public/js/solver.js';

const follow = (game, each = () => {}) => {
    for (let i = 0; i < 200 && !game.solved; i++) {
        const before = JSON.stringify([game.colors, game.history]);
        const solution = game.solution();
        expect(JSON.stringify([game.colors, game.history])).toBe(before);
        each(solution);
        expect(game.applyCommand({ type: 'turn', move: solution[0] })).toBe(true);
    }
    expect(game.solved).toBe(true);
    expect(game.solution()).toEqual([]);
};

describe('ヒント', () => {
    it('2×2×2 は、1手ごとに残りの最短の手数が1つ減る', () => {
        for (const level of LEVELS) {
            for (let seed = 1; seed <= 5; seed++) {
                const game = new Game({ n: 2, level, seed });
                game.applyCommand({ type: 'turn', move: 'R' });
                follow(game, solution => expect(solution).toHaveLength(distance(game.colors)));
            }
        }
    });

    it('3×3×3 は、回したあとでも、戻す手順で完成する', () => {
        for (const level of LEVELS) {
            const game = new Game({ n: 3, level, seed: 3 });
            for (const move of ['R', 'U', 'F\'', 'F\'']) game.applyCommand({ type: 'turn', move });
            game.applyCommand({ type: 'undo' });
            follow(game);
        }
    });
});
