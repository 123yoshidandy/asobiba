import { describe, expect, it } from 'vitest';
import Game from '../public/js/game.js';
import { HOLES, HOLES_18 } from '../public/js/courses.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

describe('18ホールのコース', () => {
    it('前半は今の9ホール。指定がなければ9ホール', () => {
        expect(HOLES_18.slice(0, 9)).toEqual(HOLES);
        expect(HOLES_18.length).toBe(18);
        expect(new Game([{ name: 'a' }], { seed: 1 }).holes).toBe(HOLES);
        expect(new Game([{ name: 'a' }], { seed: 1 }).options).toEqual({ seed: 1 });
    });

    it('つよい CPU が、風のある面もすべて打ち切りなしで回り切り、記録から再現できる', () => {
        const g = new Game([{ name: 'c', isCPU: true }], { seed: 977, holes: 18 });
        for (let i = 0; i < 18 * 8 && !g.isOver(); i++) runCpuStep(g, PROFILES.strong);
        expect(g.isOver()).toBe(true);
        expect(g.state.scores[0].length).toBe(18);
        expect(Math.max(...g.state.scores[0])).toBeLessThan(8);
        const saved = g.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).state.scores).toEqual(g.state.scores);
    }, 60000);
});
