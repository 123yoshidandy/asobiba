import { test, expect } from 'vitest';
import { stageData, strokeProblem, LEVELS, countOf } from '../public/js/game.js';

test('手本の線は、どれも画面で描ける線', () => {
    for (const level of LEVELS) {
        for (let stage = 0; stage < countOf(level); stage++) {
            for (const s of stageData(level, stage).solution) expect(strokeProblem(level, stage, s)).toBeNull();
        }
    }
});
