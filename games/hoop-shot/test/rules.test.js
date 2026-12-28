import { describe, it, expect } from 'vitest';
import { SPOTS, createGame, step, applyCommand, pointsOf, outcomeOf } from '../public/js/game.js';

describe('シュート練習の得点と勝ち負け', () => {
    it('入ると2点、何にも触れないと3点、6m以上は1点多い。外れは0点', () => {
        const near = 0;
        const far = SPOTS.findIndex(([dist]) => dist >= 6);
        expect([pointsOf({ made: true, touched: true }, near), pointsOf({ made: true, touched: false }, near)]).toEqual([2, 3]);
        expect([pointsOf({ made: true, touched: true }, far), pointsOf({ made: true, touched: false }, far)]).toEqual([3, 4]);
        expect(pointsOf({ made: false, touched: false }, far)).toBe(0);
    });

    it('ひとりは目標の点ちょうどで達成。交互の同点は勝ちにならない', () => {
        for (const [level, target] of [['easy', 8], ['normal', 9], ['strong', 10]]) {
            const state = createGame({ level });
            state.score = [target, 0];
            expect(outcomeOf(state).won).toBe(true);
            state.score = [target - 1, 0];
            expect(outcomeOf(state).won).toBe(false);
        }
        const versus = createGame({ mode: 'versus' });
        versus.score = [12, 12];
        expect(outcomeOf(versus).won).toBe(false);
    });

    it('10本目を投げ終えると終わり、もう投げられない', () => {
        const state = createGame();
        state.shot = SPOTS.length - 1;
        applyCommand(state, { type: 'shot', power: 0, aim: 1000 });
        for (let i = 0; i < 1000 && state.phase === 'play'; i++) step(state);
        expect(state.phase).toBe('over');
        expect(applyCommand(state, { type: 'shot', power: 500, aim: 0 })).toBe(false);
    });
});

describe('引き分け', () => {
    it('対戦の同点だけを引き分けにする（終わりの音を分ける）', () => {
        expect(outcomeOf({ mode: 'versus', level: 'normal', score: [4, 4] })).toMatchObject({ won: false, draw: true });
        expect(outcomeOf({ mode: 'versus', level: 'normal', score: [5, 4] })).toMatchObject({ won: true, draw: false });
    });
});
