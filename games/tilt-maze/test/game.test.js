import { describe, it, expect } from 'vitest';
import { LEVELS, STAGES, FPS, createGame, step, applyCommand, replay, restore } from '../public/js/game.js';
import { createBot, distances } from '../public/js/bot.js';
import { COURSES } from '../public/js/courses.js';

function play(level, seed) {
    const state = createGame({ level });
    const bot = createBot({ seed });
    while (state.phase === 'play' && state.frame < FPS * 600) {
        const command = bot(state);
        if (command) applyCommand(state, command);
        step(state);
    }
    return state;
}

describe('盤', () => {
    it('15面とも大きさがそろい、穴を避けてはじめからゴールへ行ける', () => {
        const boards = LEVELS.flatMap(level => COURSES[level]);
        expect(boards).toHaveLength(15);
        for (const board of boards) {
            expect(board).toHaveLength(11);
            expect(board.every(row => row.length === 9)).toBe(true);
            const y = board.findIndex(row => row.includes('S'));
            expect(Number.isFinite(distances(board)[y * 9 + board[y].indexOf('S')])).toBe(true);
        }
    });

    it('どの難しさも、自動の打ち手が5面を終える', () => {
        for (const level of LEVELS) {
            const state = play(level, 1);
            expect(state.phase).toBe('over');
            expect(state.stage).toBe(STAGES - 1);
        }
    });
});

describe('記録からの再現', () => {
    it('同じ傾きの記録から同じ局面になる', () => {
        const state = play('normal', 2);
        expect(replay(state, state.log, state.frame)).toEqual(state);
    });

    it('途中の保存を読み直せる。壊れた保存は読まない', () => {
        const state = createGame();
        applyCommand(state, { type: 'tilt', x: 8, y: 0 });
        for (let i = 0; i < 30; i++) step(state);
        expect(restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
        expect(restore({ version: 1, phase: 'play' })).toBeNull();
    });
});
