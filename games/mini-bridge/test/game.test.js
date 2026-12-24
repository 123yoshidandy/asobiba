import { describe, it, expect } from 'vitest';
import Game, { DECK, pointsOf, tricksNeeded, trickPoints, contractScore, chooseDeclarer, teamOf, partnerOf } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, declare } from './helpers.js';

describe('点と得点', () => {
    it('手札の点は A4・K3・Q2・J1 で、全部で40点', () => {
        expect(pointsOf(DECK)).toBe(40);
        expect(pointsOf(['AS', 'KH', 'QD', 'JC', '2S'])).toBe(10);
    });

    it('宣言者は、点の多い組の点の多い人。20対20は配り直し', () => {
        expect(chooseDeclarer([10, 5, 16, 9], 3)).toBe(2);
        expect(chooseDeclarer([4, 15, 6, 15], 3)).toBe(1);
        expect(chooseDeclarer([4, 15, 6, 15], 1)).toBe(3);
        expect(chooseDeclarer([10, 10, 10, 10], 3)).toBe(null);
    });

    it('約束のトリックと得点', () => {
        expect([tricksNeeded('N', 'game'), tricksNeeded('S', 'game'), tricksNeeded('C', 'game'), tricksNeeded('C', 'part')]).toEqual([9, 10, 11, 7]);
        expect(trickPoints('N', 3)).toBe(100);
        expect(contractScore('H', 'game', 10)).toEqual({ made: true, declarer: 420, defenders: 0 });
        expect(contractScore('D', 'part', 8)).toEqual({ made: true, declarer: 90, defenders: 0 });
        expect(contractScore('N', 'game', 7)).toEqual({ made: false, declarer: 0, defenders: 100 });
    });
});

describe('進行', () => {
    it('配ると、点の多い組が宣言者とダミーになる', () => {
        for (let seed = 1; seed <= 50; seed++) {
            const game = makeGame(seed);
            const total = (team) => game.points[team] + game.points[team + 2];
            expect(total(teamOf(game.declarer))).toBeGreaterThan(20);
            expect(game.dummy).toBe(partnerOf(game.declarer));
        }
    });

    it('宣言者だけが宣言でき、ダミーの札も宣言者が出す', () => {
        const game = makeGame(3);
        const other = (game.declarer + 1) % 4;
        expect(game.applyCommand(other, { type: 'contract', trump: 'S', level: 'game' })).toBe(false);
        expect(declare(game, 'S', 'game')).toBe(true);
        expect(game.turn).toBe(other);
        expect(game.applyCommand(other, { type: 'play', card: game.legalFor(other)[0] })).toBe(true);
        expect(game.turn).toBe(game.dummy);
        expect(game.actors()).toEqual([game.declarer]);
        const card = game.legalFor(game.declarer)[0];
        expect(game.players[game.dummy].hand).toContain(card);
        expect(game.applyCommand(game.dummy, { type: 'play', card })).toBe(false);
        expect(game.applyCommand(game.declarer, { type: 'play', card })).toBe(true);
    });

    it('決めた回数で終わる（手の先頭を出し続けても進む）', () => {
        const game = makeGame(9, { deals: 4 });
        for (let i = 0; i < 1000 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const ok = game.phase === 'contract' ? declare(game) : game.applyCommand(seat, { type: 'play', card: game.legalFor(seat)[0] });
            expect(ok, game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
        expect(game.history.length).toBe(4);
        const restored = Game.replay(game.persist().players, game.options, game.commands);
        expect(restored.scores).toEqual(game.scores);
        expect(restored.winners).toEqual(game.winners);
    });
});

describe('ビュー', () => {
    it('手札は本人の分とダミーだけ。観戦者には手札を送らない', () => {
        const game = makeGame(5);
        declare(game);
        for (const seat of [0, 1, 2, 3, null]) {
            const view = createGameView(game, seat);
            const text = JSON.stringify(view);
            game.players.forEach(p => {
                if (p.id === seat || p.id === game.dummy) return;
                p.hand.forEach(card => expect(text).not.toContain(`"${card}"`));
            });
            expect(text).not.toContain('"hands"');
        }
        expect(createGameView(game, null).hand).toEqual([]);
    });
});
