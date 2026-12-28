import { describe, it, expect } from 'vitest';
import type from '../public/js/puzzles/water-sort/index.js';
import { playedState, pourCount, solveTubes, isDone, hasMove } from '../public/js/puzzles/water-sort/logic.js';

describe('色水そろえのロジック', () => {
    const puzzle = { tubes: ['abab', 'baba', ''] };

    it('移せるのは、空のびんか、上が同じ色で空きのあるびんだけ。同じ色のかたまりはまとめて、入るだけ移る', () => {
        expect(pourCount(['aabb', 'ab', ''], 0, 1)).toBe(2);
        expect(pourCount(['aabb', 'abb', ''], 0, 1)).toBe(1);
        expect(pourCount(['aabb', 'a', ''], 0, 1)).toBe(0);
        expect(pourCount(['aabb', 'abab', ''], 0, 1)).toBe(0);
        expect(pourCount(['', 'a'], 0, 1)).toBe(0);
    });

    it('移せない入力では状態が変わらず、反則の手を含む状態は読まない', () => {
        const state = type.initialState(puzzle);
        expect(type.applyInput(puzzle, state, { from: 0, to: 1 })).toBe(state);
        expect(playedState(puzzle, { moves: '01' })).toBeNull();
        expect(type.applyInput(puzzle, state, { from: 0, to: 2 })).toEqual({ moves: '02' });
        expect(type.applyInput(puzzle, { moves: '02' }, { back: true })).toEqual({ moves: '' });
    });

    it('問題の最短の手数は、解き手の手順の長さと同じで、難しさの順に長い', () => {
        const lengths = ['easy', 'normal', 'hard'].map(difficulty => {
            const made = type.generate(4321, difficulty);
            const result = solveTubes(made.tubes);
            expect(result.moves.length).toBe(made.best);
            return made.best;
        });
        expect(lengths[0]).toBeLessThan(lengths[1]);
        expect(lengths[1]).toBeLessThan(lengths[2]);
    });

    it('解けなくなった盤は、ヒントが戻るように伝える', () => {
        const stuck = { tubes: ['abab', 'baba'] };
        expect(solveTubes(stuck.tubes).status).toBe('dead');
        expect(isDone(stuck.tubes)).toBe(false);
        expect(type.hint(stuck, { moves: '' })).toBeNull();
    });
});

describe('移せる手があるか', () => {
    it('どのびんにも移せないときは、手がない', () => {
        expect(hasMove(['abab', 'baba'])).toBe(false);
        expect(hasMove(['abab', 'baba', ''])).toBe(true);
    });
});
