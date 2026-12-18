import { describe, it, expect } from 'vitest';
import { resultOf } from 'netplay-kit/server/stats.js';
import definition from '../server/src/game-definition.js';

const players = [{ id: 'a', name: 'A', isCPU: false }, { id: 'b', name: 'B', isCPU: false }];
const room = { players };

const newGame = () => {
    const settings = definition.settings?.defaults?.() ?? {};
    return definition.create({ players, settings: definition.settings?.forStart ? definition.settings.forStart(settings) : settings, carry: null, matchId: 1, random: () => 0.3, now: 0 });
};

describe('オンラインの結果（引き分けも利用者の記録に出る）', () => {
    it('終わる前は null、勝ちは勝った席だけ、引き分けは全員が同じ順位', () => {
        const game = newGame();
        expect(definition.result(game)).toBe(null);
        game.state.result = { winner: game.state.current, reason: 'queen' };
        const winner = game.winner;
        expect([0, 1]).toContain(winner);
        expect(definition.result(game)).toEqual({ winners: [winner] });
        expect(resultOf(definition, game, room).ranks[winner]).toBe(1);
        expect(resultOf(definition, game, room).ranks[1 - winner]).toBe(2);
        game.state.result = { winner: null, reason: 'repetition' };
        expect(definition.result(game)).toEqual({ draw: true });
        expect(resultOf(definition, game, room)).toEqual({ ranks: [1, 1] });
    });
});
