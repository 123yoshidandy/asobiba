import { describe, it, expect } from 'vitest';
import { applyCommand, createGame } from '../public/js/game.js';

describe('ヒント', () => {
    it('クロスワードは、選んだ1マスに正しい字が入る', () => {
        const state = createGame({ mode: 'cross', seed: 2 });
        const cell = state.puzzle.cells.findIndex((c) => c);
        applyCommand(state, { type: 'hint', cell });
        expect(state.values[cell]).toBe(state.puzzle.cells[cell]);
        expect(state.hints).toBe(1);
    });

    it('言葉探しは、まだ光っていない言葉の始まりを光らせる', () => {
        const state = createGame({ mode: 'search', seed: 2 });
        for (let i = 0; i < state.puzzle.words.length; i++) expect(applyCommand(state, { type: 'hint' })).toBe(true);
        expect(new Set(state.hinted).size).toBe(state.puzzle.words.length);
        expect(applyCommand(state, { type: 'hint' })).toBe(false);
    });
});
