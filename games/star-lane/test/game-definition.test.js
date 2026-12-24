import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import adapter from '../public/js/race-adapter.js';

describe('オンラインの定義', () => {
    it('知らない設定は断る', () => {
        const current = definition.settings.defaults();
        expect(() => definition.settings.validate({ difficulty: 'x' }, current)).toThrow();
    });

    it('おかしな記録は再生で投げる', () => {
        const settings = adapter.settings.defaults();
        for (const log of ['', '0S1A', '0Szzzz', ['0S']]) expect(() => adapter.replay({ seed: 1, settings, log }), JSON.stringify(log)).toThrow();
    });

    it('CPU の自動対局が進み、途中と最後の記録を再生すると同じ結果になる', () => {
        const settings = adapter.settings.defaults();
        const game = adapter.create({ seed: 303, settings });
        let value = 0.1;
        const random = () => (value = (value * 9301 + 0.49297) % 1);
        let middle = adapter.logOf(game);
        for (let i = 0; i < 200; i++) {
            if (adapter.measure(game).done || adapter.cpu.step(game, { level: 'normal', random }) === false) break;
            const log = adapter.logOf(game);
            if (i === 20) middle = log;
        }
        const log = adapter.logOf(game);
        expect(log.startsWith(middle)).toBe(true);
        const again = adapter.replay({ seed: 303, settings, log });
        expect(adapter.measure(again)).toEqual(adapter.measure(game));
        expect(adapter.logOf(again)).toBe(log);
    });
});
