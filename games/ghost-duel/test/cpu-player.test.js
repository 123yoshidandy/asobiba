import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import { decide, inferGood, normalizeLevel, CPU_LEVELS } from '../public/js/cpu-player.js';
import { exitsOf } from '../public/js/rules.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { started, setBoard, move } from './helpers.js';

describe('CPU', () => {
    it('3段階で、知らない id はふつう', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(normalizeLevel('x')).toBe('normal');
    });

    it('相手の正体を見ない：相手の並べ方が違っても、同じ手を選ぶ', () => {
        const a = started({ seed: 2, goods: [[0, 1, 2, 3], [0, 1, 2, 3]] });
        const b = started({ seed: 2, goods: [[0, 1, 2, 3], [4, 5, 6, 7]] });
        a.current = 0;
        b.current = 0;
        for (const level of CPU_LEVELS) expect(decide(createGameView(a, 0), level, 7)).toEqual(decide(createGameView(b, 0), level, 7));
    });

    it('推し量った確からしさの合計は、残りの良いおばけの数', () => {
        const game = started({ seed: 5 });
        for (let i = 0; i < 10 && !game.isOver(); i++) {
            const [m] = game.moves().filter(x => x.to >= 0);
            move(game, m.from, m.to);
        }
        const view = createGameView(game, 0);
        const sum = [...inferGood(view).values()].reduce((s, v) => s + v, 0);
        expect(sum).toBeCloseTo(4 - view.lost[1].good, 3);
    });

    it('どの強さでも、出口の良いおばけは外へ出す', () => {
        const [exit] = exitsOf(0);
        const game = setBoard(started(), [[0, 'good', exit], [0, 'bad', 25], [1, 'bad', 20]]);
        for (const level of CPU_LEVELS) expect(decide(createGameView(game, 0), level)).toEqual({ type: 'move', from: exit, to: -1 });
    });

    it('どの強さでも、CPU どうしは最後まで進む', () => {
        for (const level of CPU_LEVELS) expect(playMatch({ levels: [level, level], seed: 3 }).game.isOver(), level).toBe(true);
    });

    it('強さの順に勝ち越す', () => {
        expect(runMatches({ games: 20, a: 'strong', b: 'normal' }).winsA).toBeGreaterThanOrEqual(13);
        expect(runMatches({ games: 20, a: 'normal', b: 'easy' }).winsA).toBeGreaterThanOrEqual(14);
    });
});
