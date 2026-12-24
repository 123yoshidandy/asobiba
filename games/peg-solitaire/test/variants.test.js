import { describe, it, expect } from 'vitest';
import { boardInfo, canJump, pegsOf, fullBoard, solveFrom, generate, variantSeed, variantOfSeed, VARIANT_PLAN } from '../public/js/puzzles/peg-solitaire/logic.js';
import pegSolitaire from '../public/js/puzzles/peg-solitaire/index.js';

describe('盤の種類', () => {
    it('斜めの盤だけ斜めに飛べる。三角の盤は辺にそって飛ぶ', () => {
        const pegs = pegsOf({ board: 'english', pegs: [16, 24] });
        expect(canJump('english', pegs, 16, 32)).toBe(false);
        expect(canJump('english-x', pegs, 16, 32)).toBe(true);
        expect(boardInfo('tri5').size).toBe(15);
        expect(boardInfo('tri5').moves).toHaveLength(36);
    });

    it('シードで盤が分かれ、ふだんのシードはふつうの盤', () => {
        expect([0, 2 ** 32 - 1].map(variantOfSeed)).toEqual(['standard', 'standard']);
        expect(generate(3, 'normal').board).toBe('english');
    });

    it('出題する空き穴は、どれも1個にできる', () => {
        for (const plans of Object.values(VARIANT_PLAN)) {
            for (const { board, holes } of Object.values(plans)) {
                for (const hole of holes ?? []) {
                    expect(solveFrom(board, pegsOf(fullBoard(board, hole))).status, `${board} の ${hole}`).toBe('solved');
                }
            }
        }
    });

    it.each(['diagonal', 'shape'])('%s：ヒントで1個まで減らせる', (variant) => {
        for (const difficulty of ['easy', 'normal', 'hard']) {
            const puzzle = generate(variantSeed(variant, 5), difficulty);
            let state = pegSolitaire.initialState(puzzle);
            while (!pegSolitaire.check(puzzle, state).solved) state = pegSolitaire.applyInput(puzzle, state, pegSolitaire.hint(puzzle, state).input);
            expect(state.moves).toHaveLength(puzzle.pegs.length - 1);
        }
    });
});
