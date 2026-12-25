import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';

// 時計は2人分なので、4人では使わない（使うと、3人目の番で止まる）
describe('4人と持ち時間', () => {
    const create = (count) => {
        const settings = definition.settings.validate({ clock: '3m', level: 'easy' }, definition.settings.defaults());
        const players = Array.from({ length: count }, (_, i) => ({ name: `P${i}`, isCPU: true }));
        return { settings, game: definition.create({ players, settings, random: createRandom(3), now: 0 }) };
    };

    it('4人は、持ち時間を選んでいても時計なしで進む', () => {
        const { settings, game } = create(4);
        for (let i = 0; i < 12 && !definition.isOver(game); i++) {
            definition.cpu.step(game, { random: createRandom(i + 1), settings, now: (i + 1) * 1000 });
            expect(definition.deadline(game)).toBeNull();
            expect(definition.view(game, 0, { now: (i + 1) * 1000 }).clock ?? null).toBeNull();
        }
    });

    it('2人は、今までどおり時計が動く', () => {
        expect(definition.deadline(create(2).game)).toBeGreaterThan(0);
    });
});
