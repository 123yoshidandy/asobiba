import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/water-sort/index.js';
import { hiddenCounts, solveTubes, variantSeed, variantOfSeed } from '../public/js/puzzles/water-sort/logic.js';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';

describe('下の色が見えない問題', () => {
    it.each(['easy', 'normal', 'hard'])('%s：同じシードから同じ問題で、解ける', (difficulty) => {
        const seed = variantSeed('hidden', 11);
        expect(variantOfSeed(seed)).toBe('hidden');
        const puzzle = type.generate(seed, difficulty);
        expect(type.generate(seed, difficulty)).toEqual(puzzle);
        expect(puzzle.variant).toBe('hidden');
        expect(solveTubes(puzzle.tubes).status).toBe('solved');
        expect(type.generate(11, difficulty).variant).toBeUndefined();
    });

    it('いちばん上に出た色（続く同じ色も）だけが見える', () => {
        const puzzle = { tubes: ['abba', 'baab', ''], variant: 'hidden' };
        expect(hiddenCounts(puzzle, { moves: '' })).toEqual([3, 3, 0]);
        expect(hiddenCounts(puzzle, { moves: '02' })).toEqual([1, 3, 0]);
    });

    it('部屋で選ぶと、その問題になり、CPU は時間が長くなる', () => {
        const players = [{ name: 'あ' }, { name: 'CPU', isCPU: true }];
        const times = (variant) => definition.create({ players, settings: { ...definition.settings.defaults(), variant }, random: createRandom(3), now: 0 });
        const hidden = times('hidden');
        expect(hidden.puzzles.every(p => p.puzzle.variant === 'hidden')).toBe(true);
        const at = hidden.players[1].solvedAt;
        expect(at.every((t, i) => t > (at[i - 1] ?? 0))).toBe(true);
        expect(definition.settings.defaults().variant).toBe('standard');
    });
});
