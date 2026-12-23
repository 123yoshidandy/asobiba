import { describeHint } from 'test-kit/hint.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { suggest, runCpuStep } from '../public/js/cpu-player.js';
import { players } from './helpers.js';

describeHint({
    makeGame: (seed) => new Game(players(3), { seed }),
    // ヒントはビューから選ぶ
    suggest: (game, seat) => suggest(createGameView(game, seat)),
    step: runCpuStep,
    seeds: [5]
});
