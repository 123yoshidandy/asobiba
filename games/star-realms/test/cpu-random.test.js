import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCommand, runCpuStep } from '../public/js/cpu-player.js';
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

describe('つよいの試し打ち', () => {
    it('相手の手札と山札の分かれ方・山札と交易デッキの並び・ゲームの乱数を変えても、同じ手を選ぶ', () => {
        const game = new Game(players(true), { seed: 8 });
        for (let step = 0; step < 90 && !game.isOver(); step++) {
            const seat = game.actors()[0];
            const other = Game.replay(game.persist().players, game.options, game.persist().commands);
            const opp = other.players[1 - seat];
            if (opp.hand.length && opp.deck.length) [opp.hand[0], opp.deck[0]] = [opp.deck[0], opp.hand[0]];
            other.players.forEach(p => p.deck.reverse());
            other.tradeDeck.reverse();
            other.random = () => 0.5;
            other.cpuSalt += 1;
            const mine = runCpuStep(game, seat, 'strong');
            expect(runCpuStep(other, seat, 'strong')).toEqual(mine);
        }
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
