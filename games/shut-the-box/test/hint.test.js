import { describe, it, expect } from 'vitest';
import { suggest, chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

const snapshot = (game) => JSON.stringify(game.persist());

describe('ヒント（suggest）', () => {
    it('自分の番に、期待値で選んだ手をすすめ、その手が通る（終わるまで）', () => {
        const game = makeGame(2, 5);
        let steps = 0;
        while (game.phase !== 'end' && steps++ < 400) {
            const seat = game.actors()[0];
            const before = snapshot(game);
            const command = suggest(game, seat);
            expect(snapshot(game)).toBe(before); // すすめるだけでは状態を変えない
            expect(command).toEqual(chooseCpuCommand(game, seat, PROFILES.strong));
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.phase).toBe('end');
    });

    it('CPU の強さに関係なく同じ手をすすめる', () => {
        const game = makeGame(2, 8);
        const first = suggest(game, 0);
        expect(first).toEqual(chooseCpuCommand(game, 0, PROFILES.strong));
    });

    it('自分の番でなければ null', () => {
        const game = makeGame(2, 5);
        expect(suggest(game, 1)).toBe(null);
    });
});
