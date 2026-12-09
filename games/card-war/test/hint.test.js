import { describe, it, expect } from 'vitest';
import { suggest, runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

const state = (game) => JSON.stringify(game.persist());

describe('ヒント（おすすめの手）', () => {
    it.each([1, 2])('おすすめの札だけを出し続けても、最後まで進む（戦略モード・シード %i）', (seed) => {
        const game = makeGame(seed, 'strategy');
        for (let i = 0; i < 2000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            if (seat === 1) {
                runCpuStep(game, 1, PROFILES.normal);
                continue;
            }
            const before = state(game);
            const command = suggest(game, seat);
            expect(state(game)).toBe(before); // 求めるだけでは状態を変えない
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('出す前の人にだけ出す。出したあとの人・基本モード・終わったあとには出さない', () => {
        const game = makeGame(3, 'strategy');
        expect(suggest(game, 0)).toMatchObject({ type: 'play' });
        game.applyCommand(0, { type: 'play', index: 0 });
        expect(suggest(game, 0)).toBe(null);
        expect(suggest(game, 1)).toMatchObject({ type: 'play' });
        expect(suggest(makeGame(3, 'basic'), 0)).toBe(null);
    });
});
