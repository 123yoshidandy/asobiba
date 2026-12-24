import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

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
