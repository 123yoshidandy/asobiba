import { describe, it, expect } from 'vitest';
import slitherlink from '../public/js/puzzles/slitherlink/index.js';
import { CROSS, LINE, EMPTY } from '../public/js/puzzles/slitherlink/logic.js';
import { hintSteps } from '../public/js/cpu-player.js';

describe('スリザーリンクのヒント', () => {
    it('どの局面でも、× を付ける手は示さず、線を引く手（か、まちがった印を消す手）だけを示す', () => {
        for (const size of ['easy', 'normal', 'hard']) {
            const puzzle = slitherlink.generate(7 + size.length, size);
            let state = slitherlink.initialState(puzzle);
            for (let i = 0; i < 400; i++) {
                const hint = slitherlink.hint(puzzle, state);
                if (!hint) break;
                expect(hint.input.value).not.toBe(CROSS);
                expect([LINE, EMPTY]).toContain(hint.input.value);
                state = slitherlink.applyInput(puzzle, state, hint.input);
            }
            expect(slitherlink.check(puzzle, state).solved).toBe(true);
            expect(hintSteps('slitherlink', puzzle)).toBeGreaterThan(0);
        }
    });
});
