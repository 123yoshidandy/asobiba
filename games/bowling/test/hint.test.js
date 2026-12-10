import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, bestAim } from '../public/js/cpu-player.js';
import { normalizeParams } from '../public/js/physics.js';

const newGame = (n, seed) => new Game(Array.from({ length: n }, (_, i) => ({ name: `P${i}` })), { seed });

describe('ヒント（狙う位置と強さの目安）', () => {
    it('自分の番なら、投げ方（位置・角度・強さ・ひねり）を返す。状態は変えない', () => {
        const g = newGame(2, 1);
        for (let i = 0; i < 12 && !g.isOver(); i++) {
            const before = JSON.stringify(g.persist());
            const c = suggest(g, g.current);
            expect(JSON.stringify(g.persist())).toBe(before);
            expect(c.type).toBe('throw');
            expect(c).toEqual({ type: 'throw', ...normalizeParams(c) });
            expect(g.applyCommand(g.current, c), g.lastError).toBe(true);
        }
    });

    it('おすすめだけを打っても、最後まで進む。1 本残りは、よく倒れる', () => {
        const g = newGame(2, 5);
        let spares = 0;
        let singles = 0;
        for (let i = 0; i < 400 && !g.isOver(); i++) {
            const seat = g.current;
            const single = g.standing !== 1023 && (g.standing & (g.standing - 1)) === 0;
            g.applyCommand(seat, suggest(g, seat));
            if (single) {
                singles++;
                if (g.events.at(-1).down === g.events.at(-1).standing) spares++;
            }
        }
        expect(g.isOver()).toBe(true);
        if (singles >= 3) expect(spares / singles).toBeGreaterThan(0.5);
    });

    it('手番でない人・終わったあとには出さない', () => {
        const g = newGame(3, 2);
        expect(suggest(g, 1)).toBe(null);
        expect(suggest(g, 2)).toBe(null);
        for (let i = 0; i < 300 && !g.isOver(); i++) g.applyCommand(g.current, suggest(g, g.current));
        expect(suggest(g, 0)).toBe(null);
    });

    it('同じ局面なら同じ目安（CPU の強さによらない・ぶれなし）', () => {
        const g = newGame(2, 4);
        const a = suggest(g, 0);
        g.level = 'easy';
        expect(suggest(g, 0)).toEqual(a);
        expect(a).toEqual({ type: 'throw', ...bestAim(g.standing) });
    });
});
