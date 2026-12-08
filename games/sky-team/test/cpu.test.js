import { describe, it, expect } from 'vitest';
import Game, { CPU_LEVELS, normalizeLevel } from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu-player.js';

const wins = (level, seeds) => {
    let won = 0;
    for (let seed = 1; seed <= seeds; seed++) {
        const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed, airport: 'YUL' });
        for (let steps = 0; !game.isOver() && steps < 200; steps++) if (!runCpuStep(game, game.turn, () => level)) break;
        expect(game.isOver()).toBe(true);
        if (game.won) won++;
    }
    return won;
};

describe('CPU の強さ', () => {
    it('旧い強さの名前を読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['hard', 'expert', 'strong', 'normal', 'easy', 'zzz', undefined].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong', 'normal', 'easy', 'normal', 'normal']);
        expect(new Game([{ name: 'A' }, { name: 'B' }], { seed: 1, cpuLevel: 'hard' }).options.cpuLevel).toBe('strong');
    });

    it('やさしい < ふつう < つよい（決まったシードの着陸できた数。どの強さも最後まで進む）', () => {
        const easy = wins('easy', 20);
        const normal = wins('normal', 20);
        const strong = wins('strong', 20);
        expect(easy).toBeLessThanOrEqual(2);
        expect(normal).toBeGreaterThan(easy + 5);
        expect(strong).toBeGreaterThan(normal);
    });
});
