import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/big-block-escape/index.js';
import { parseRows, reachable, solveFrom } from '../public/js/puzzles/big-block-escape/logic.js';
import { CLASSIC } from '../public/js/puzzles/big-block-escape/index.js';
import { planSet, variantOfSeed } from '../public/js/puzzle-set.js';

const solveRows = (rows) => {
    const pieces = parseRows(rows);
    return solveFrom(pieces.map(p => p.type), pieces.map(p => p.at));
};

describe('大駒の脱出のロジック', () => {
    it('駒は空いているマスへだけ、曲がりながらでも1手で動ける', () => {
        const pieces = parseRows(['BBVV', 'BBVV', 'SSS.', 'SSS.', 'SSSS']);
        const types = pieces.map(p => p.type);
        const positions = pieces.map(p => p.at);
        expect(reachable(types, positions, 0)).toEqual([]);
        const single = positions.indexOf(10);
        expect(reachable(types, positions, single).sort((a, b) => a - b)).toEqual([11, 15]);
    });

    it('名作の並びの最短の手数は、書いてある値と同じ', () => {
        Object.values(CLASSIC).flat().forEach(({ rows, best }) => expect(solveRows(rows).moves).toHaveLength(best));
    });

    it('作った問題の最短の手数は、解き手の手順の長さと同じ', () => {
        ['easy', 'normal', 'hard'].forEach(difficulty => {
            const made = type.generate(4321, difficulty);
            expect(solveRows(made.rows).moves.length).toBe(made.best);
        });
    });

    it('盤の種類が「名作」のシードは、名作の並びになる', () => {
        const [item] = planSet({ seed: 5, difficulty: 'hard', variant: 'classic' });
        expect(variantOfSeed(item.seed)).toBe('classic');
        expect(CLASSIC.hard.map(c => c.name)).toContain(type.generate(item.seed, 'hard').name);
    });
});
