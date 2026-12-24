import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { players, started } from './helpers.js';

describe('ヒント', () => {
    it('人がおすすめの手だけを打っても、合法手で最後まで進む', () => {
        const game = new Game(players([false, true]), { seed: 11 });
        for (let step = 0; step < 260 && !game.isOver(); step++) {
            if (game.actors().includes(0)) expect(game.applyCommand(0, suggest(game, 0))).toBe(true);
            else runCpuStep(game, 1);
        }
        expect(game.isOver()).toBe(true);
    });

    it('番でない人には出さない', () => {
        const game = started();
        expect(suggest(game, 1 - game.current)).toBeNull();
    });
});
