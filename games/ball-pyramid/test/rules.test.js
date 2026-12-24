import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createState, applyTo, legalCommands, playable, POINTS, APEX } from '../public/js/rules.js';

const place = (state, pt) => applyTo(state, { type: 'place', pt });

describe('玉積みピラミッドの決まり', () => {
    it('置き場は30。上の段は、下の4つがそろうまで置けない', () => {
        expect(POINTS).toBe(30);
        let s = createState();
        expect(playable(s, 16)).toBe(false);
        for (const pt of [0, 1, 4, 5]) s = place(s, pt);
        expect(playable(s, 16)).toBe(true);
        expect(s.reserve).toEqual([13, 13]);
    });

    it('自分の色の四角ができたら、1個か2個戻してから相手の番になる', () => {
        let s = createState();
        for (const pt of [0, 8, 1, 12, 4, 15, 5]) s = place(s, pt);
        expect(s.phase).toBe('take');
        expect(legalCommands(s).some(c => c.type === 'done')).toBe(false);
        s = applyTo(s, { type: 'take', pt: 0 });
        expect(legalCommands(s).some(c => c.type === 'done')).toBe(true);
        s = applyTo(s, { type: 'done' });
        expect(s.turn).toBe(2);
        expect(s.reserve).toEqual([12, 12]);
    });

    it('頂上に置いたら勝ち。持ち玉も積み直しもなくなったら負け', () => {
        const top = { ...createState(), pts: Array(POINTS).fill(1) };
        top.pts[APEX] = 0;
        expect(place(top, APEX).winner).toBe(1);
        const empty = { ...createState(), reserve: [1, 0] };
        const next = place(empty, 0);
        expect([next.winner, next.reason]).toEqual([1, 'empty']);
    });

    it('列で戻す遊び方は、下の4つ並びでも戻せる', () => {
        for (const [variant, phase] of [['square', 'move'], ['line', 'take']]) {
            let s = createState(variant);
            for (const pt of [0, 8, 1, 9, 2, 10, 3]) s = place(s, pt);
            expect(s.phase).toBe(phase);
        }
    });

    it('知らない操作は断る', () => {
        const game = new Game([{ name: 'A' }, { name: 'B' }]);
        expect(game.applyCommand(0, { type: 'done' })).toBe(false);
        expect(game.applyCommand(0, { type: 'place', pt: APEX })).toBe(false);
    });
});
