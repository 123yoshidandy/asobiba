import { describe, it, expect } from 'vitest';
import { LEVELS, STAGES, FPS, FALL_FRAMES, CLEAR_FRAMES, createGame, step, startOf, boardOf } from '../public/js/game.js';

describe('玉ころがしの穴・旗・得点', () => {
    // そのマスがある面を探して、玉をまん中に置く
    const on = (tile) => {
        for (const level of LEVELS) for (let stage = 0; stage < STAGES; stage++) {
            const board = boardOf(level, stage);
            const y = board.findIndex(row => row.includes(tile));
            if (y < 0) continue;
            const state = createGame({ level });
            state.stage = stage;
            state.flag = startOf(board);
            put(state, board[y].indexOf(tile), y);
            return state;
        }
        throw new Error(tile + ' がない');
    };
    const put = (state, x, y) => { state.ball = { x: x + 0.5, y: y + 0.5, vx: 0, vy: 0 }; };
    const run = (state, n) => { for (let i = 0; i < n; i++) step(state); };

    it('穴に落ちると、旗を通っていなければはじめから', () => {
        const state = on('o');
        step(state);
        expect([state.falls, state.waiting]).toEqual([1, 'fall']);
        run(state, FALL_FRAMES);
        const start = startOf(boardOf(state.level, state.stage));
        expect([state.ball.x, state.ball.y, state.phase]).toEqual([start.x, start.y, 'play']);
    });

    it('旗を通ったあとに落ちると、旗から', () => {
        const state = on('F');
        step(state);
        const flag = { ...state.flag };
        expect(flag).toEqual({ x: state.ball.x, y: state.ball.y });
        Object.assign(state, { wait: 1, waiting: 'fall' });
        put(state, 1, 1);
        step(state);
        expect([state.ball.x, state.ball.y]).toEqual([flag.x, flag.y]);
    });

    it('1面は 1000 点から、1秒5点・落ちた1回50点を引く。最低100点', () => {
        const finish = (frames, falls) => {
            const state = on('G');
            Object.assign(state, { frame: frames - 1, stageStart: 0, stageFalls: falls });
            step(state);
            return state.score;
        };
        expect(finish(10 * FPS, 2)).toBe(1000 - 50 - 100);
        expect(finish(600 * FPS, 0)).toBe(100);
    });

    it('ゴールすると次の面へ進み、落ちた回数は面ごと。最後の面で終わる', () => {
        const state = on('G');
        state.stageFalls = 3;
        const stage = state.stage;
        step(state);
        run(state, CLEAR_FRAMES);
        expect([state.stage, state.stageFalls, state.phase]).toEqual([stage + 1, 0, 'play']);
        Object.assign(state, { stage: STAGES - 1, wait: 1, waiting: 'clear' });
        step(state);
        expect(state.phase).toBe('over');
    });
});
