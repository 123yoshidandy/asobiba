import { describe, it, expect } from 'vitest';
import { FPS, DURATION, createGame, step, applyCommand, outcomeOf } from '../public/js/game.js';

describe('いそがし食堂の得点と終わり', () => {
    const guest = (order, left) => ({ order, show: 0, left, asked: false, face: 0, leave: 0, mood: 'wait' });
    const serve = (state) => {
        state.seats[0].order.forEach(dish => applyCommand(state, { type: 'add', dish }));
        applyCommand(state, { type: 'serve', seat: 0 });
        return state.score;
    };

    it('1品100点に、早さ・聞き直さない・連続の上乗せ（どれも最大50点・30点・50点）', () => {
        const fresh = createGame();
        fresh.seats[0] = guest(['rice', 'soup'], 34 * FPS);
        expect(serve(fresh)).toBe(200 + 50 + 30);
        const late = createGame();
        late.streak = 7;
        late.seats[0] = { ...guest(['rice'], 34 * FPS * 0.4), asked: true };
        expect(serve(late)).toBe(100 + 20 + 50);
    });

    it('待ちきれずに帰ると、連続が切れる（点は減らない）', () => {
        const state = createGame();
        Object.assign(state, { score: 500, streak: 3 });
        state.seats[0] = guest(['rice'], 1);
        step(state);
        expect([state.lost, state.streak, state.score, state.seats[0].mood]).toEqual([1, 0, 500, 'angry']);
        expect(applyCommand(state, { type: 'serve', seat: 0 })).toBe(false);
    });

    it('違う品の減点で、点は0より下がらない', () => {
        const state = createGame();
        state.score = 10;
        state.seats[0] = guest(['rice'], 1000);
        applyCommand(state, { type: 'add', dish: 'soup' });
        applyCommand(state, { type: 'serve', seat: 0 });
        expect(state.score).toBe(0);
    });

    it('3分ちょうどで終わり、同じ刻みに帰った客も数える。終わったあとは操作できない', () => {
        const state = createGame();
        state.frame = DURATION - 1;
        state.tray = ['rice'];
        state.seats[0] = guest(['rice'], 1);
        step(state);
        expect([state.phase, state.lost, state.tray.length]).toEqual(['over', 1, 0]);
        expect(applyCommand(state, { type: 'add', dish: 'rice' })).toBe(false);
    });

    it('終わりの8秒は、新しい客が来ない', () => {
        const state = createGame();
        Object.assign(state, { frame: DURATION - 8 * FPS, wait: 0 });
        step(state);
        expect(state.seats.filter(Boolean)).toHaveLength(0);
    });

    it('目標の点ちょうどで達成', () => {
        for (const [level, quota] of [['easy', 7000], ['normal', 9000], ['strong', 13000]]) {
            const state = createGame({ level });
            state.score = quota;
            expect(outcomeOf(state).won).toBe(true);
            state.score = quota - 10;
            expect(outcomeOf(state).won).toBe(false);
        }
    });
});
