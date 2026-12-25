import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCommand } from '../public/js/cpu-player.js';
import { players } from './helpers.js';

describe('CPU の獲得', () => {
    it('つよいは、終盤はエクスプローラーを取らずに手番を終える（ふつうは取る）', () => {
        const game = new Game(players(true), { seed: 5 });
        const view = createGameView(game, game.actors()[0]);
        view.players[view.you].hand = [];
        view.turnNumber = 30;
        view.turn.trade = 2;
        view.tradeRow = [];
        expect(chooseCommand(view, 'strong')).toEqual({ type: 'end' });
        expect(chooseCommand(view, 'normal')).toEqual({ type: 'buy', card: 'explorer' });
    });
});

describe('CPU の乱数', () => {
    it('乱数を渡さなくても、同じ局面なら同じ手を選ぶ（Math.random を使わない）', () => {
        const game = new Game(players(true), { seed: 5 });
        const seat = game.actors()[0];
        const command = chooseCommand(createGameView(game, seat));
        expect(command).toBeTruthy();
        expect(chooseCommand(createGameView(game, seat))).toEqual(command);
    });
});
