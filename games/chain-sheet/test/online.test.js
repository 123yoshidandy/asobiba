import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';
import { resultSound as resultSoundOf } from '../public/js/game-view.js';

testOnline({ definition, suggest });

describe('ロビーの設定', () => {
    it('選んだ CPU の強さが、部屋の対局と保存から戻した対局に入る', () => {
        const players = [{ name: 'A' }, { name: 'B', isCPU: true }];
        for (const cpuLevel of ['easy', 'strong']) {
            const settings = definition.settings.validate({ cpuLevel }, definition.settings.defaults());
            const game = definition.create({ players, settings, random: () => 0.4 });
            expect(game.cpuLevel).toBe(cpuLevel);
            expect(definition.restore(definition.persist(game)).cpuLevel).toBe(cpuLevel);
        }
        expect(definition.view(definition.create({ players, settings: {}, random: () => 0.4 }), 0)).not.toHaveProperty('seed');
    });
});

describe('決着の音', () => {
    it('席のない観戦の人には、負けの音を鳴らさない', () => {
        expect(resultSoundOf({ viewer: null, players: [{}, {}], result: { winners: [0] } })).toBe('notify');
        expect(resultSoundOf({ viewer: 1, players: [{}, {}], result: { winners: [0] } })).toBe('lose');
        expect(resultSoundOf({ viewer: 0, players: [{}, {}], result: { winners: [0] } })).toBe('win');
    });
});
