import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createState, applyTo, movesFrom, boardOf, CORE } from '../public/js/rules.js';

// 空の盤に、置き場ごとの [上の色, 高さ] を置く
const state = (values) => {
    const s = createState();
    s.h.fill(0);
    s.top.fill(0);
    s.core.fill(0);
    for (const [pt, [top, h]] of Object.entries(values)) {
        s.top[pt] = top;
        s.h[pt] = h;
        s.core[pt] = top === CORE ? 1 : 0;
    }
    return s;
};

describe('つながりの塔の決まり', () => {
    it('39か所と49か所。並びは点対称で、同じ種なら同じ', () => {
        for (const [variant, count] of [['small', 39], ['large', 49]]) {
            const s = createState(variant, 5);
            expect(s.h.length).toBe(count);
            expect(s.top.filter(v => v === CORE).length).toBe(3);
            expect(s.top.filter(v => v === 1).length).toBe((count - 3) / 2);
            expect(s).toEqual(createState(variant, 5));
        }
    });

    it('高さの分だけ先の塔にだけ載せられる', () => {
        const line = [0, 1, 2, 3];
        expect(boardOf(createState()).next[0][3]).toBe(1);
        const s = state({ [line[0]]: [1, 2], [line[1]]: [2, 1], [line[2]]: [CORE, 1], [line[3]]: [2, 1] });
        expect(movesFrom(s, 0)).toEqual([2]);
    });

    it('芯とつながらない塔は消え、動かせなくなったら駒の数で決まる', () => {
        const s = state({ 0: [CORE, 1], 1: [2, 1], 2: [1, 1], 3: [2, 1] });
        const next = applyTo(s, { type: 'move', from: 2, to: 1 });
        expect([next.h[1], next.h[2], next.h[3]]).toEqual([2, 0, 0]);
        const cut = applyTo(state({ 0: [CORE, 1], 1: [1, 1], 2: [2, 1], 4: [2, 1] }), { type: 'move', from: 1, to: 0 });
        expect(cut.h[2]).toBe(0);
        expect(cut.h[4]).toBe(0);
        expect([cut.winner, cut.reason]).toEqual([1, 'score']);
    });

    it('種は保存され、記録から同じ並びになる', () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }], { seed: 99 });
        const saved = game.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).state).toEqual(game.state);
    });
});
