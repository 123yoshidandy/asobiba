import { test, expect } from 'vitest';
import { LEVELS, countOf, stageData, simulate, starsFor, lengthOf, createGame, applyCommand, step, replay, restore } from '../public/js/game.js';

test('どの面も、手本の線で星3つで解け、線がないと失敗する', () => {
    for (const level of LEVELS) {
        expect(countOf(level)).toBeGreaterThanOrEqual(10);
        for (let stage = 0; stage < countOf(level); stage++) {
            const { solution } = stageData(level, stage);
            expect(simulate(level, stage, solution)?.phase, `${level} ${stage + 1}`).toBe('clear');
            expect(starsFor(level, stage, lengthOf(solution))).toBe(3);
            expect(simulate(level, stage, []).phase).toBe('fail');
        }
    }
});

test('同じ線なら同じ結果になり、記録から再現でき、途中の保存を読み直せる', () => {
    const { solution } = stageData('normal', 0);
    expect(simulate('normal', 0, solution)).toEqual(simulate('normal', 0, solution));
    const state = createGame({ level: 'normal', stage: 0 });
    applyCommand(state, { type: 'stroke', points: solution[0] });
    expect(restore(JSON.parse(JSON.stringify(state)))).toEqual(state);
    applyCommand(state, { type: 'drop' });
    for (let i = 0; i < 30; i++) step(state);
    expect(replay(state, state.log, 30)).toEqual(state);
    expect(restore({ version: 1, level: 'easy', stage: 99 })).toBeNull();
});

test('描き直しは一手戻すで戻り、玉の近くには描けない', () => {
    const state = createGame({ level: 'easy', stage: 0 });
    const [x, y] = stageData('easy', 0).ball;
    expect(applyCommand(state, { type: 'stroke', points: [[x - 20, y], [x + 20, y]] })).toBe(false);
    expect(applyCommand(state, { type: 'stroke', points: [[10, 300], [90, 320]] })).toBe(true);
    applyCommand(state, { type: 'clear' });
    expect(state.strokes).toEqual([]);
    applyCommand(state, { type: 'undo' });
    expect(state.strokes).toHaveLength(1);
});
