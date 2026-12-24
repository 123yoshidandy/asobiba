import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import adapter from '../public/js/race-adapter.js';

describe('オンラインの定義', () => {
    it('知らない設定は断る', () => {
        const current = definition.settings.defaults();
        expect(() => definition.settings.validate({ level: 'x' }, current)).toThrow();
    });

    it('おかしな記録は再生で投げる', () => {
        const settings = adapter.settings.defaults();
        for (const log of ['1,1', ['999,999'], ['hint'], [[1, 1]]]) expect(() => adapter.replay({ seed: 1, settings, log }), JSON.stringify(log)).toThrow();
    });

    it('CPU の自動対局は終わり、記録を再生すると同じ結果になる', () => {
        const settings = adapter.settings.defaults();
        const game = adapter.create({ seed: 303, settings });
        let value = 0.1;
        const random = () => (value = (value * 9301 + 0.49297) % 1);
        for (let i = 0; i < 300; i++) {
            if (adapter.measure(game).done || adapter.cpu.step(game, { level: 'normal', random }) === false) break;
        }
        const again = adapter.replay({ seed: 303, settings, log: adapter.logOf(game) });
        expect(adapter.measure(again)).toEqual(adapter.measure(game));
    });
});
