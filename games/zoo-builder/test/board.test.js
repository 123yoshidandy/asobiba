import { test, expect } from 'vitest';
import { message } from '../public/js/board.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame } from './helpers.js';

test('囲いがないのに動物を選んだら、置けるマスがないと出す', () => {
    const game = makeGame(1);
    const view = createGameView(game, game.turn);
    view.market[0] = { kind: 'animal', id: 0 };
    expect(message({ view, can: true, sel: { slot: 0 }, who: () => '' })).toContain('置けるマスがありません');
});
