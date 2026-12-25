import { describe, it, expect } from 'vitest';
import Game, { failsNeeded } from '../public/js/game.js';
import { EXAMPLE, approved } from '../public/js/help-pictures.js';

const vote = ([yes, no]) => {
    const game = new Game(Array.from({ length: yes + no }, (_, i) => ({ name: `P${i + 1}`, isCPU: true })), { seed: 1 });
    const members = Array.from({ length: game.size }, (_, i) => i);
    expect(game.applyCommand(game.leader, { type: 'team', members })).toBeTruthy();
    for (let s = 0; s < yes + no; s++) expect(game.applyCommand(s, { type: 'vote', approve: s < yes })).toBeTruthy();
    return game.phase === 'mission';
};

describe('遊び方の図', () => {
    it('投票の見本は、ゲームの決まりのとおり', () => {
        expect(vote(EXAMPLE.votes)).toBe(approved(EXAMPLE.votes));
        expect(vote(EXAMPLE.tie)).toBe(approved(EXAMPLE.tie));
        expect([approved(EXAMPLE.votes), approved(EXAMPLE.tie)]).toEqual([true, false]);
    });
    it('失敗1枚で失敗。7人の4回目だけは2枚', () => {
        expect(failsNeeded(EXAMPLE.players, 0)).toBe(1);
        expect(failsNeeded(EXAMPLE.players, 3)).toBe(2);
    });
});
