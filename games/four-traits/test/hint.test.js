import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { newGame, give, play, players } from './helpers.js';

describe('ヒント', () => {
    it('人がおすすめの手だけを打っても、合法手で最後まで進む', () => {
        for (const level of ['easy', 'normal']) {
            const game = new Game(players([false, true], level));
            for (let step = 0; step < 40 && !game.isOver(); step++) {
                if (game.current === 0) {
                    const command = suggest(game, 0);
                    expect(game.applyCommand(0, command), JSON.stringify(command)).toBe(true);
                } else runCpuStep(game);
            }
            expect(game.isOver(), level).toBe(true);
        }
    });

    it('そろう場所があるとき、そこをおすすめする', () => {
        const game = play(newGame(), [[0, 0], [1, 1], [2, 2]]);
        give(game, 3);
        expect(suggest(game, game.current)).toEqual({ type: 'place', to: 3 });
    });

    it('番でない人には出さない', () => {
        const game = newGame();
        expect(suggest(game, 1)).toBeNull();
    });
});
