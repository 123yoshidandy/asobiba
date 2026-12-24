import { describe, expect, it } from 'vitest';
import sokoban, { PULL_BASE } from '../public/js/puzzles/sokoban/index.js';
import { boardInfo, puzzleOf, solveFrom, step, boxesDone } from '../public/js/puzzles/sokoban/logic.js';
import PULL_STAGES from '../public/js/puzzles/sokoban/pull-stages.js';

describe('引くだけ', () => {
    it('荷物は押せず、下がると後ろの荷物がついて来る', () => {
        const info = boardInfo({ ...puzzleOf(['######', '# $@.#', '######']), pull: true });
        expect(step(info, info.boxes, info.player, 'l')).toBeNull();
        expect(step(info, info.boxes, info.player, 'r')).toMatchObject({ pushed: true, boxes: [info.player] });
    });

    it.each(['easy', 'normal', 'hard'])('%s：全部の面が解け、ヒントを当て続けても終わる', (level) => {
        expect(PULL_STAGES[level]).toHaveLength(12);
        PULL_STAGES[level].forEach((_, i) => {
            const puzzle = sokoban.generate(PULL_BASE + i, level);
            expect(puzzle.pull).toBe(true);
            const info = boardInfo(puzzle);
            expect(boxesDone(info, info.boxes)).toBe(false);
            expect(solveFrom(puzzle, info.boxes, info.player).status, `${level} ${i + 1}`).toBe('solved');
            let state = sokoban.initialState(puzzle);
            for (let n = 0; n < 500 && !sokoban.check(puzzle, state).solved; n++) state = sokoban.applyInput(puzzle, state, sokoban.hint(puzzle, state).input);
            expect(sokoban.check(puzzle, state).solved, `${level} ${i + 1}`).toBe(true);
        });
    });
});
