import { describe, it, expect } from 'vitest';
import { suggest } from '../public/js/cpu-player.js';
import { newGame, startedGame, snapshot } from './helpers.js';

describe('ヒント（おすすめの手）', () => {
    it.each([1, 2])('両者がおすすめの手だけを打っても、手が通る（シード %i）', (seed) => {
        const game = startedGame(seed, [false, false]);
        for (let i = 0; i < 40 && !game.isOver(); i++) {
            const seat = game.current;
            const before = snapshot(game);
            const command = suggest(game, seat);
            expect(snapshot(game)).toBe(before); // 求めるだけでは状態を変えない
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
    });

    it('手番でない人には出さない', () => {
        const game = startedGame(7, [false, false]);
        expect(suggest(game, 1 - game.current)).toBe(null);
    });

    it('配置の時間には、配置を出す', () => {
        const game = newGame(3, [false, false]);
        const command = suggest(game, 0);
        expect(command.type).toBe('setup');
        expect(game.applyCommand(0, command)).toBe(true);
        expect(suggest(game, 0)).toBe(null);
    });
});
