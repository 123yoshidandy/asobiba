import { describe, it, expect } from 'vitest';
import Game, { DECK, pointsOf, winningPlay, teamOf } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, play, playOut, players } from './helpers.js';

describe('ルール', () => {
    it('40枚で、点の合計は120', () => {
        expect(DECK).toHaveLength(40);
        expect(DECK.reduce((s, c) => s + pointsOf(c), 0)).toBe(120);
    });

    it('切り札が出ていなければ、最初の札のスートで一番強い札の勝ち', () => {
        const trick = [{ seat: 0, card: '7C' }, { seat: 1, card: 'AS' }, { seat: 2, card: '3C' }];
        expect(winningPlay(trick, 'D').seat).toBe(2);
    });

    it('切り札は、ほかのスートの A にも勝つ', () => {
        expect(winningPlay([{ seat: 0, card: 'AC' }, { seat: 1, card: '2D' }], 'D').seat).toBe(1);
    });

    it('同じスートを出す義務はない', () => {
        const game = makeGame(3);
        expect(game.legalFor(game.turn)).toHaveLength(3);
    });

    it('3枚ずつ配り、表の1枚が切り札で、山札の一番下になる', () => {
        const game = makeGame(5, 4);
        expect(game.players.every(p => p.hand.length === 3)).toBe(true);
        expect(game.deck).toHaveLength(28);
        expect(game.deck.at(-1)).toBe(game.trumpCard);
        expect(game.trumpCard[1]).toBe(game.trump);
    });

    it.each([2, 3, 4])('%d人で最後まで進み、取った点の合計は120', (count) => {
        const game = playOut(makeGame(7, count));
        expect(game.players.reduce((s, p) => s + p.points, 0)).toBe(120);
        expect(game.gone).toHaveLength(count === 3 ? 39 : 40);
    });

    it('60対60は引き分け、61点以上は勝ち', () => {
        const game = makeGame(1);
        game.players[0].points = 60;
        game.players[1].points = 60;
        game.finish();
        expect(game.winners).toEqual([]);
        game.players[0].points = 61;
        game.players[1].points = 59;
        game.finish();
        expect(game.winners).toEqual([0]);
    });

    it('4人は向かい合う2人が組で、点を足す', () => {
        const game = playOut(makeGame(9, 4));
        const [a, b] = game.teamPoints();
        expect(a + b).toBe(120);
        game.winners.forEach(id => expect(teamOf(id, 4)).toBe(a > b ? 0 : 1));
    });

    it('番でない人・持っていない札は断って、状態を変えない', () => {
        const game = makeGame(2);
        const before = JSON.stringify(createGameView(game, 0));
        expect(play(game, 1 - game.turn, game.players[1 - game.turn].hand[0])).toBe(false);
        expect(play(game, game.turn, 'ZZ')).toBe(false);
        expect(JSON.stringify(createGameView(game, 0))).toBe(before);
    });
});

describe('記録からの再現', () => {
    it('保存した記録から、同じ局面になる', () => {
        const game = makeGame(11, 4);
        for (let i = 0; i < 17; i++) play(game, game.turn, game.players[game.turn].hand[0]);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const back = Game.replay(saved.players, saved.options, saved.commands);
        expect(createGameView(back, 0)).toEqual(createGameView(game, 0));
    });
});

describe('ビュー', () => {
    it('ほかの人の手札と山札の中身は入らない', () => {
        const game = new Game(players(2), { seed: 4 });
        const view = createGameView(game, 0);
        const text = JSON.stringify(view);
        game.players[1].hand.forEach(card => expect(text).not.toContain(`"${card}"`));
        game.deck.slice(0, -1).forEach(card => expect(text).not.toContain(`"${card}"`));
        expect(createGameView(game, null).hand).toEqual([]);
    });
});
