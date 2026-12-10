import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';
import { newGame } from './helpers.js';

describe('ヒント（おすすめの打ち方）', () => {
    it('自分の番なら、角度と強さの目安を返す。状態は変えない', () => {
        const g = newGame(2, 1);
        const before = JSON.stringify(g.persist());
        const c = suggest(g, g.current);
        expect(JSON.stringify(g.persist())).toBe(before);
        expect(c.type).toBe('shot');
        expect(Number.isFinite(c.angle)).toBe(true);
        expect(c.power).toBeGreaterThan(0);
        expect(c.power).toBeLessThanOrEqual(1);
        expect(g.applyCommand(g.current, c), g.lastError).toBe(true);
    });

    it('おすすめだけを打っても最後まで進む', () => {
        const g = new Game([{ name: 'a' }], { seed: 5 });
        for (let i = 0; i < 200 && !g.isOver(); i++) expect(g.applyCommand(g.current, suggest(g, g.current)), g.lastError).toBe(true);
        expect(g.isOver()).toBe(true);
        expect(g.total(0)).toBeLessThan(30); // 9ホールで、パー（28）より少し多いくらいまで
    }, 60000);

    it('手番でない人には出さない', () => {
        const g = newGame(3, 2);
        expect(suggest(g, (g.current + 1) % 3)).toBe(null);
    });

    it('CPU の強さによらない（つよいと同じ読みで、ぶれなしに選ぶ）', () => {
        const g = newGame(2, 4);
        g.level = 'easy';
        const hint = suggest(g, g.current);
        g.level = 'strong';
        expect(suggest(g, g.current)).toEqual(hint);
        // つよいの手は、ぶれを入れるぶん、おすすめに近い（同じではない）
        const strong = chooseCpuCommand(g, g.current, PROFILES.strong);
        expect(Math.abs(strong.angle - hint.angle)).toBeLessThan(0.2);
    });
});
