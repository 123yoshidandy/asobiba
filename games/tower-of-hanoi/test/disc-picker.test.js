import { describe, it, expect } from 'vitest';
import { discChoices, chosenDiscs, seedFor } from '../public/js/disc-picker.js';
import { createSession, replay } from '../public/js/session.js';
import { PLAN } from '../public/js/puzzles/tower-of-hanoi/logic.js';

describe('枚数の指定', () => {
    it('どの難しさ・枚数でも、選んだ枚数の問題で始まり、続きからも同じ枚数になる', () => {
        for (const difficulty of Object.keys(PLAN)) {
            for (const discs of discChoices(difficulty)) {
                // main.js が pickSeed のシードから作る組と同じ形
                const setup = { mode: 'free', plan: [{ type: 'tower-of-hanoi', difficulty, seed: seedFor({ [difficulty]: discs }, difficulty) }] };
                expect(createSession(setup).puzzles[0].puzzle).toEqual({ pegs: PLAN[difficulty].pegs, discs });
                expect(replay(setup, []).puzzles[0].puzzle.discs).toBe(discs);
            }
        }
    });

    it('その難しさにない枚数や壊れた保存は、おまかせ', () => {
        expect(chosenDiscs({ easy: 4 }, 'easy')).toBe(4);
        expect(chosenDiscs({ easy: 8 }, 'easy')).toBeNull();
        expect(chosenDiscs({ easy: '4' }, 'easy')).toBeNull();
        expect(chosenDiscs(null, 'easy')).toBeNull();
        expect(chosenDiscs({}, 'unknown')).toBeNull();
        expect(seedFor({ easy: 8 }, 'easy')).toBeNull();
    });
});
