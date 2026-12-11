import { describe, it, expect } from 'vitest';
import { suggest, chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';
import { BOARD_IDS } from '../public/js/boards.js';
import { makeGame, place } from './helpers.js';

const snapshot = (game) => JSON.stringify(game.persist());

describe('ヒント（suggest）', () => {
    it('自分の番に、CPU（つよい）と同じ手をすすめ、その手が通る。強さの設定には関係しない', () => {
        BOARD_IDS.forEach(board => {
            const game = makeGame(2, 5, { board });
            let steps = 0;
            while (game.phase !== 'end' && steps++ < 5000) {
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

    it('自分の番でなければ null。大きなはしごが狙える所では、券で目を決めることをすすめる', () => {
        const game = makeGame(2, 5, { board: 'classic' });
        expect(suggest(game, 1)).toBe(null);
        expect(suggest(game, 0)).toEqual({ type: 'roll' }); // 始めは券を取っておく
        place(game, 0, 22);
        expect(suggest(game, 0)).toEqual({ type: 'pick', value: 6 });
    });

    it('券がなければ、振ることをすすめる', () => {
        const game = makeGame(2, 5, { board: 'small', tickets: 0 });
        place(game, 0, 1);
        expect(suggest(game, 0)).toEqual({ type: 'roll' });
    });
});
