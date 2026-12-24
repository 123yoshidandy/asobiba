import { describe, it, expect } from 'vitest';
import { DURATION, createGame, step, applyCommand, outcomeOf } from '../public/js/game.js';

describe('もぐらたたきの得点と終わり', () => {
    const up = (type) => ({ type, left: 30, hit: false });
    const hit = (state, hole, type) => {
        const before = state.score;
        state.holes[hole] = up(type);
        applyCommand(state, { type: 'hit', hole });
        return state.score - before;
    };

    it('もぐらは10点、王冠は50点。続けて当てると上乗せがあり、上乗せには上限がある', () => {
        const state = createGame();
        expect([hit(state, 0, 'mole'), hit(state, 1, 'mole'), hit(state, 2, 'gold')]).toEqual([10, 11, 52]);
        state.combo = 40;
        expect(hit(state, 3, 'mole')).toBe(20);
    });

    it('同じもぐらは2回数えない。ひよこの減点で0より下がらない', () => {
        const state = createGame();
        hit(state, 0, 'mole');
        expect(applyCommand(state, { type: 'hit', hole: 0 })).toBe(false);
        expect(hit(state, 1, 'chick')).toBe(-10);
        expect(state.score).toBe(0);
    });

    it('空の穴は、少したつとまた押せる', () => {
        const state = createGame();
        applyCommand(state, { type: 'hit', hole: 4 });
        expect(applyCommand(state, { type: 'hit', hole: 4 })).toBe(false);
        for (let i = 0; i < 18; i++) step(state);
        expect(applyCommand(state, { type: 'hit', hole: 4 })).toBe(true);
    });

    it('45秒ちょうどで終わり、あとからは点が入らない', () => {
        const state = createGame();
        state.frame = DURATION - 1;
        state.holes[0] = up('mole');
        step(state);
        expect(state.phase).toBe('over');
        expect(applyCommand(state, { type: 'hit', hole: 0 })).toBe(false);
        expect(state.score).toBe(0);
    });

    it('ノルマちょうどで達成', () => {
        for (const [level, quota] of [['easy', 400], ['normal', 900], ['strong', 1500]]) {
            const state = createGame({ level });
            state.score = quota;
            expect(outcomeOf(state).won).toBe(true);
            state.score = quota - 1;
            expect(outcomeOf(state).won).toBe(false);
        }
    });
});
