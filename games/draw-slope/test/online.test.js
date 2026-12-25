import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { testSoloRace } from '../../../packages/solo-race-kit/testing.js';
import definition from '../server/src/game-definition.js';
import adapter, { encodeStrokes, decodeStrokes } from '../public/js/race-adapter.js';
import { MAX_STROKES, MAX_POINTS, W, H, stageData } from '../public/js/game.js';
import { RACE_STAGES, advance, solves } from '../public/js/race.js';
import { createSoloRace, checkSoloRaceCommand, COUNTDOWN_MS } from '../public/js/solo-race/solo-race.js';

// 手は定義の CPU（試験の道具のときだけ、人の席の記録をのばした操作を作る）に選ばせる
testOnline({ definition });
testSoloRace({ definition, adapter });

describe('いちばん長い線の記録', () => {
    // 盤の隅の小さな往復。玉には当たらない
    const filler = Array.from({ length: MAX_POINTS }, (_, i) => [i % 2, 0]);

    it('点を3文字に詰めて、そのまま戻せる', () => {
        const strokes = [[[0, 0], [W, H], [180, 239]], [[1, 2], [3, 4]]];
        expect(decodeStrokes(encodeStrokes(strokes))).toEqual(strokes);
        for (const bad of ['', 'AAAA', 'AAA..AAA', 'AAA*', 5, [[[0, 0]]]]) expect(decodeStrokes(bad)).toBe(null);
    });

    it('5面すべてで線を上限まで描いても、サーバーが受け付ける', () => {
        const settings = { difficulty: 'normal', minutes: 3, cpuLevel: 'normal' };
        const game = createSoloRace({ adapter, players: [{ name: 'a' }, { name: 'b' }], settings, random: () => 0.5, now: 0 });
        const local = adapter.create({ seed: game.seed, settings });
        for (let i = 0; i < RACE_STAGES; i++) {
            const { solution } = stageData(local.level, local.stage);
            const entry = [...solution, ...Array(MAX_STROKES - solution.length).fill(filler)];
            expect(solves(local.level, local.stage, entry)).toBe(true);
            advance(local, entry);
        }
        const log = adapter.logOf(local);
        const checked = checkSoloRaceCommand(adapter, game, 0, { type: 'finish', log }, COUNTDOWN_MS + 1000);
        expect(checked.ok).toBe(true);
        expect(checked.measure.clears).toBe(RACE_STAGES);

        // すべての線が120点でも、上限の中
        const longest = encodeStrokes(Array(MAX_STROKES).fill(filler));
        const size = JSON.stringify(Array(RACE_STAGES).fill(longest)).length;
        expect(size).toBeLessThan(adapter.maxLogChars);
    });
});
