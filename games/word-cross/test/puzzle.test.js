import { describe, it, expect } from 'vitest';
import { CROSS_LEVELS, makeCrossword } from '../public/js/crossword.js';
import { SEARCH_LEVELS, makeSearch, lineCells } from '../public/js/search.js';
import { LEVELS } from '../public/js/game.js';
import { runs, connected } from './helpers.js';

const SEEDS = Array.from({ length: 60 }, (_, i) => i + 1);

describe('クロスワードの問題', () => {
    it.each(LEVELS)('%s：1つのかたまりで、隣り合う並びはすべて置いた言葉', (level) => {
        for (const seed of SEEDS) {
            const puzzle = makeCrossword(level, seed);
            expect(puzzle.words.length).toBeGreaterThanOrEqual(CROSS_LEVELS[level].min);
            const listed = puzzle.words.map((w) => `${w.dir}:${w.row * puzzle.size + w.col}:${w.word}`).sort();
            expect(runs(puzzle)).toEqual(listed);
            expect(connected(puzzle)).toBe(true);
        }
    });

    it('同じ種からは同じ問題。避ける言葉は使わない', () => {
        const first = makeCrossword('normal', 7);
        expect(makeCrossword('normal', 7)).toEqual(first);
        const avoid = first.words.map((w) => w.word);
        const next = makeCrossword('normal', 7, avoid);
        expect(next.words.some((w) => avoid.includes(w.word))).toBe(false);
    });
});

describe('言葉探しの問題', () => {
    it.each(LEVELS)('%s：言葉は表の決めた向きにならぶ', (level) => {
        const spec = SEARCH_LEVELS[level];
        for (const seed of SEEDS) {
            const puzzle = makeSearch(level, seed);
            expect(puzzle.words.length).toBe(spec.count);
            expect(puzzle.cells.every((c) => c.length === 1)).toBe(true);
            for (const { word, from, to } of puzzle.words) {
                expect(lineCells(puzzle.size, from, to).map((i) => puzzle.cells[i]).join('')).toBe(word);
                const dir = [Math.sign(to[0] - from[0]), Math.sign(to[1] - from[1])];
                expect(spec.dirs).toContainEqual(dir);
            }
        }
    });
});
