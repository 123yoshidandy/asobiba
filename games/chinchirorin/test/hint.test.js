import { describe, it, expect } from 'vitest';
import { suggest, chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

const snapshot = (game) => JSON.stringify(game.persist());

describe('ヒント（suggest）', () => {
    it('自分の番に、CPU（つよい）と同じ手をすすめ、その手が通る。強さの設定には関係しない', () => {
        const game = makeGame(3, 5, { rounds: 5 });
        let steps = 0;
        while (game.phase !== 'end' && steps++ < 5000) {
            const seat = game.actors()[0];
            const before = snapshot(game);
            const command = suggest(game, seat);
            expect(snapshot(game)).toBe(before); // すすめるだけでは状態を変えない
            expect(command).toEqual(chooseCpuCommand(game, seat, PROFILES.strong));
            expect(game.applyCommand(seat, command), `${game.phase}: ${game.lastError}`).toBe(true);
        }
        expect(game.phase).toBe('end');
    });

    it('自分の番でなければ null。賭けの前は、賭け点をすすめる', () => {
        const game = makeGame(2, 5);
        expect(suggest(game, 0)).toBe(null); // 親は賭けない
        expect(suggest(game, 1)).toMatchObject({ type: 'bet' });
    });
});
