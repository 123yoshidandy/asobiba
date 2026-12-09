import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';

const newGame = (n, seed) => new Game(Array.from({ length: n }, (_, i) => ({ name: `P${i}` })), { seed });

describe('ヒント（おすすめの手）', () => {
    it('振る局面では「振る」、駒を選ぶ局面では動かせる駒を返す。状態は変えない', () => {
        const g = newGame(2, 1);
        const s = g.current;
        expect(suggest(g, s)).toEqual({ type: 'roll' });
        for (let i = 0; i < 300 && !g.isOver(); i++) {
            const before = JSON.stringify(g.persist());
            const c = suggest(g, g.current);
            expect(JSON.stringify(g.persist())).toBe(before);
            if (c.type === 'move') expect(g.legalActions().some(a => a.piece === c.piece)).toBe(true);
            expect(g.applyCommand(g.current, c), g.lastError).toBe(true);
        }
    });

    it('おすすめだけを打っても最後まで進む', () => {
        const g = newGame(2, 5);
        for (let i = 0; i < 5000 && !g.isOver(); i++) g.applyCommand(g.current, suggest(g, g.current));
        expect(g.isOver()).toBe(true);
    });

    it('手番でない人には出さない', () => {
        const g = newGame(3, 2);
        expect(suggest(g, (g.current + 1) % 3)).toBe(null);
    });

    it('CPU の強さによらない（つよいと同じ読みで、揺れなしに選ぶ）', () => {
        const g = newGame(2, 4);
        for (let i = 0; i < 30; i++) g.applyCommand(g.current, suggest(g, g.current));
        if (g.phase === 'roll') g.applyCommand(g.current, { type: 'roll' });
        if (g.phase !== 'move') return;
        g.level = 'easy';
        expect(suggest(g, g.current)).toEqual(chooseCpuCommand(g, g.current, { ...PROFILES.strong, randomRate: 0 }));
    });
});
