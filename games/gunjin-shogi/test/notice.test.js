import { describe, it, expect } from 'vitest';
import { refereeFrom, logLines } from '../public/js/game-view.js';

const view = (over) => ({
    you: 1,
    pieces: { 0: { type: null }, 21: { type: 'shosa' } },
    clashes: [{ seat: 0, attackerId: 0, defenderId: 21, outcome: 'win' }],
    events: [{ type: 'clash', seat: 0, attackerId: 0, defenderId: 21, outcome: 'win' }],
    logs: ['A：1列4段→1列3段にぶつかる。審判：攻め手の勝ち'],
    ...over
});

describe('審判の知らせと記録', () => {
    it('自分の駒の種類だけを出し、自分が指すまで残る', () => {
        expect(refereeFrom(view())).toEqual({ outcome: 'lose', name: '少佐' });
        const after = view();
        after.events = [...after.events, { type: 'move', seat: 0 }];
        expect(refereeFrom(after)).toEqual({ outcome: 'lose', name: '少佐' });
        after.events = [...after.events, { type: 'move', seat: 1 }];
        expect(refereeFrom(after)).toBe(null);
    });

    it('記録のマスは自分の向きにする', () => {
        expect(logLines(view())).toEqual(['A：7列5段→7列6段にぶつかる。審判：攻め手の勝ち（あなたの少佐）']);
    });
});
