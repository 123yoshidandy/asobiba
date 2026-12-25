import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import adapter from '../public/js/race-adapter.js';
import { createSeededRandom } from 'netplay-kit/server/testing.js';

describe('同じ盤で競うオンラインの定義', () => {
    it('知らない盤の大きさ・時間は断る', () => {
        const defaults = definition.settings.defaults();
        expect(() => adapter.settings.validate({ ...defaults, size: 'huge' })).toThrow();
        expect(() => adapter.settings.validate({ ...defaults, minutes: 7 })).toThrow();
    });

    it('CPU は、つよいほど同じ時間で多く見つける', () => {
        const found = (level) => {
            const game = adapter.create({ seed: 8, settings: { size: 'normal' } });
            const random = createSeededRandom(1);
            for (let t = adapter.cpu.msPerStep(level); t <= 180000; t += adapter.cpu.msPerStep(level)) adapter.cpu.step(game, { level, random });
            return adapter.measure(game).score;
        };
        expect(found('strong')).toBeGreaterThan(found('normal'));
        expect(found('normal')).toBeGreaterThan(found('easy'));
    });
});
