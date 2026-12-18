import { describe, it, expect } from 'vitest';
import { resultOf } from 'netplay-kit/server/stats.js';
import definition from '../server/src/game-definition.js';

const players = [{ id: 'a', name: 'A', isCPU: false }, { id: 'b', name: 'B', isCPU: false }];
const room = { players };

describe('オンラインの結果（引き分けも利用者の記録に出る）', () => {
    it('終わる前は null、勝ちは勝った席だけ、引き分け（winner が draw）は全員が同じ順位', () => {
        const game = definition.create({ players, random: () => 0.3 });
        expect(definition.result(game)).toBe(null);
        game.phase = 'end';
        game.winner = 1;
        expect(definition.result(game)).toEqual({ winners: [1] });
        expect(resultOf(definition, game, room)).toEqual({ ranks: [2, 1] });
        game.winner = 'draw';
        expect(definition.result(game)).toEqual({ draw: true });
        expect(resultOf(definition, game, room)).toEqual({ ranks: [1, 1] });
    });
});
