import { describe, it, expect } from 'vitest';
import Game, { DECK, takenBy, scoresOf } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

const c = (color, value) => color * 11 + value;
const play = (game, until) => {
    while (game.phase !== until && !game.isOver()) {
        const seat = game.actors()[0];
        expect(game.applyCommand(seat, suggest(game, seat)), game.lastError).toBe(true);
    }
};

describe('ぎょうれつ札のルール', () => {
    it('66枚。手札5枚と、列の6枚で始まる', () => {
        expect(DECK).toHaveLength(66);
        const game = makeGame(1, 5);
        expect(game.line).toHaveLength(6);
        expect(game.players.every(p => p.hand.length === 5)).toBe(true);
        expect(game.deck).toHaveLength(66 - 6 - 25);
    });

    it('出した数の枚数は安全。それより前の、同じ色か数が以下の札を引き取る', () => {
        const line = [c(0, 8), c(1, 2), c(2, 9), c(3, 7), c(4, 1), c(5, 0)];
        expect(takenBy(line, c(0, 3))).toEqual([c(0, 8), c(1, 2)]);
        expect(takenBy(line, c(0, 0))).toEqual([c(0, 8), c(5, 0)]);
        expect(takenBy(line, c(2, 10))).toEqual([]);
    });

    it('多数の色は1枚1点。2人のときは2枚以上多いときだけ', () => {
        expect(scoresOf([[c(0, 9), c(0, 7)], [c(0, 5)], [c(1, 4)]])).toEqual([2, 5, 1]);
        expect(scoresOf([[c(0, 9), c(0, 7)], [c(0, 5)]])).toEqual([16, 5]);
        expect(scoresOf([[c(0, 9), c(0, 7)], []])).toEqual([2, 0]);
    });

    it.each([2, 3, 5])('%i人：最後は4枚ずつになり、2枚を選んで終わる', (count) => {
        const game = makeGame(count, count);
        play(game, 'keep');
        expect(game.players.every(p => p.hand.length === 4)).toBe(true);
        const before = game.players.map(p => p.taken.length);
        play(game, 'end');
        expect(game.players.map(p => p.taken.length)).toEqual(before.map(n => n + 2));
        expect(game.winners.length).toBeGreaterThan(0);
    });

    it('ほかの人の手札・山札・選んでいる最中の2枚は、ビューに入らない', () => {
        const game = makeGame(4, 3);
        play(game, 'keep');
        const seat = game.turn;
        game.applyCommand(seat, suggest(game, seat));
        const other = createGameView(game, (seat + 1) % 3);
        expect(other.hand).toEqual(game.players[(seat + 1) % 3].hand);
        expect(other.players[seat].chosen).toBe(true);
        expect(other.players[seat].hand).toBeUndefined();
        expect(other.players[seat].kept).toBeUndefined();
        expect(other.logs.join()).not.toContain('加えた札');
        expect(createGameView(game, null).hand).toEqual([]);
    });

    it('記録から同じ局面を再現できる', () => {
        const game = makeGame(8, 4);
        play(game, 'keep');
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const back = Game.replay(saved.players, saved.options, saved.commands);
        expect(back.line).toEqual(game.line);
        expect(back.players).toEqual(game.players);
    });
});
