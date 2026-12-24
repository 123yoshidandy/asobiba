import { describe, expect, it } from 'vitest';
import { applyVersus, createVersus, stepVersus, CPU_VERSUS } from '../public/js/versus.js';

// 下は動かさず、打ち出す番だけ打ち出して、最後まで進める
function run(seed, cpu) {
    const game = createVersus(seed, { cpu });
    for (let i = 0; i < 60 * 600 && game.phase !== 'over'; i++) {
        if (game.phase === 'serve' && game.server === 0) applyVersus(game, { type: 'launch', who: 0 });
        stepVersus(game);
    }
    return game;
}

describe('2人で打ち合う', () => {
    it('CPU の3段階と、最後まで進んで決着する', () => {
        for (const cpu of Object.keys(CPU_VERSUS)) {
            const game = run(3, cpu);
            expect(game.phase, cpu).toBe('over');
            expect(game.lives.filter(n => n === 0)).toHaveLength(1);
        }
    });

    it('同じシードなら、同じ展開になる', () => {
        const a = run(11, 'normal');
        const b = run(11, 'normal');
        expect([a.frame, a.score, a.winner]).toEqual([b.frame, b.score, b.winner]);
    });

    it('CPU の席は、人の操作を受けない。打ち出すのは、番の人だけ', () => {
        const game = createVersus(1, { cpu: 'easy' });
        expect(applyVersus(game, { type: 'aim', who: 1, x: 10 })).toBe(false);
        expect(applyVersus(game, { type: 'launch', who: 1 })).toBe(false);
        expect(applyVersus(game, { type: 'launch', who: 0 })).toBe(true);
    });
});
