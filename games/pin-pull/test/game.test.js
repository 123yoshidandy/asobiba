import { describe, it, expect } from 'vitest';
import * as rules from '../public/js/game.js';
import { LEVEL_DATA } from '../public/js/levels.js';

const play = (level, stage) => {
    const state = rules.createGame({ level, stage });
    for (const pin of rules.solve(rules.boardOf(state))) rules.applyCommand(state, { type: 'pull', pin });
    return state;
};

describe('ピン抜き玉わけ', () => {
    it.each(rules.LEVELS)('%s：12面以上あり、どれも解ける', (level) => {
        expect(rules.stageCount(level)).toBeGreaterThanOrEqual(12);
        for (let stage = 0; stage < rules.stageCount(level); stage++) {
            const state = play(level, stage);
            expect([level, stage, state.phase, state.failed]).toEqual([level, stage, 'over', null]);
        }
    });

    it('同じ面は置いていない', () => {
        const all = rules.LEVELS.flatMap((level) => LEVEL_DATA[level].map((b) => JSON.stringify(b)));
        expect(new Set(all).size).toBe(all.length);
    });

    it('違う色が同じ所に集まると失敗', () => {
        const board = { rows: 2, nodes: [{ r: 0, c: 0, out: 2, hold: true, color: 0, count: 3 }, { r: 0, c: 1, out: 2, hold: true, color: 1, count: 3 }, { r: 1, c: 0, out: -1, hold: true }], cups: [0, 1, -1] };
        const pos = rules.initialBoard(board);
        rules.pullPin(board, pos, 0);
        expect(pos.failed).toBe(null);
        rules.pullPin(board, pos, 1);
        expect(pos.failed).toBe('mix');
    });

    it('抜いたピンは、もう一度抜けない', () => {
        const state = rules.createGame({ level: 'normal' });
        const [first] = rules.solve(rules.boardOf(state));
        expect(rules.applyCommand(state, { type: 'pull', pin: first })).toBe(true);
        expect(rules.applyCommand(state, { type: 'pull', pin: first })).toBe(false);
    });
});

describe('記録からの再現', () => {
    it('同じ面と操作で、同じ結果になる', () => {
        const state = play('strong', 3);
        expect(rules.replay(state, state.log)).toEqual(state);
    });

    it('途中の保存から続けられる', () => {
        const state = rules.createGame({ level: 'strong', stage: 2, seed: 9 });
        rules.applyCommand(state, { type: 'pull', pin: rules.suggest(state) });
        expect(rules.restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
    });
});
