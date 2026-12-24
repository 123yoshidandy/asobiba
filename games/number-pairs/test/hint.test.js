import { it, expect } from 'vitest';
import { createGame, suggest, pairProblem, applyCommand } from '../public/js/game.js';

it('おすすめの組は、いつもルールに合う', () => {
    const state = createGame({ level: 'easy', seed: 11 });
    for (let i = 0; i < 40; i++) {
        const move = suggest(state);
        if (!move) break;
        expect(pairProblem(state, move.a, move.b)).toBeNull();
        applyCommand(state, { type: 'pair', ...move });
    }
});
