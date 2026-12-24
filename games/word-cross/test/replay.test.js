import { describe, it, expect } from 'vitest';
import { applyCommand, createGame, replay } from '../public/js/game.js';
import { solve } from './helpers.js';

describe('記録からの再現', () => {
    it.each(['cross', 'search'])('%s：同じ問題と記録から、同じ局面になる', (mode) => {
        const state = createGame({ mode, seed: 11 });
        applyCommand(state, { type: 'hint', cell: state.puzzle.cells.findIndex((c) => c) });
        applyCommand(state, { type: 'check' });
        solve(state);
        expect(replay(mode, state.level, state.puzzle, state.log)).toEqual(state);
    });
});
