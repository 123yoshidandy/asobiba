import { describe, it, expect } from 'vitest';
import { suggest, chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';
import { isWinning, applyMove } from '../public/js/nim-math.js';
import { makeGame } from './helpers.js';

const snapshot = (game) => JSON.stringify(game.persist());

describe('ヒント（suggest）', () => {
    it('自分の番に、CPU（つよい）と同じ手をすすめ、その手が通る。強さの設定には関係しない', () => {
        [{}, { rule: 'misere' }, { limit: 3, piles: 5 }].forEach((options, k) => {
            const game = makeGame(5 + k, options);
            let steps = 0;
            while (game.phase !== 'end' && steps++ < 1000) {
                const seat = game.turn;
                const before = snapshot(game);
                const command = suggest(game, seat);
                expect(snapshot(game)).toBe(before); // すすめるだけでは状態を変えない
                expect(command).toEqual(chooseCpuCommand(game, seat, PROFILES.strong));
                expect(game.applyCommand(seat, command)).toBe(true);
            }
            expect(game.phase).toBe('end');
        });
    });

    it('勝てる局面では、すすめる手を打つと相手が負けの局面になる', () => {
        const game = makeGame(2);
        const rules = { misere: game.misere, limit: game.limit };
        expect(isWinning(game.piles, rules)).toBe(true);
        const { pile, count } = suggest(game, 0);
        expect(isWinning(applyMove(game.piles, { pile, count }), rules)).toBe(false);
    });

    it('自分の番でなければ null。終わったあとも null', () => {
        const game = makeGame(5);
        expect(suggest(game, 1)).toBe(null);
        expect(suggest(game, 0)).toMatchObject({ type: 'take' });
        let steps = 0;
        while (game.phase !== 'end' && steps++ < 1000) game.applyCommand(game.turn, suggest(game, game.turn));
        expect(suggest(game, 0)).toBe(null);
    });
});
