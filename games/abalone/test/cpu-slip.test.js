import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { chooseCpuCommand, suggest, PROFILES } from '../public/js/cpu-player.js';

const CAREFUL = { ...PROFILES.normal, slip: 0 };
// 乱数の使い方は同じで、見落としだけしない
const SAME_RANDOM = { ...PROFILES.normal, slip: Number.MIN_VALUE };
const cpuGame = (seed) => new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed });

describe('ふつうの見落とし', () => {
    it('ときどき読みと違う手を指し、ほかは読みどおりに指す', () => {
        let differ = 0;
        for (let seed = 1; seed <= 20; seed++) {
            const game = cpuGame(seed);
            const a = chooseCpuCommand(game, game.current, PROFILES.normal);
            if (JSON.stringify(a) !== JSON.stringify(chooseCpuCommand(game, game.current, SAME_RANDOM))) differ++;
        }
        expect(differ).toBeGreaterThan(0);
        expect(differ).toBeLessThan(20);
    });

    it('おすすめの手は見落とさない', () => {
        for (let seed = 1; seed <= 6; seed++) {
            const game = cpuGame(seed);
            expect(suggest(game, game.current)).toEqual(chooseCpuCommand(game, game.current, CAREFUL));
        }
    });
});
