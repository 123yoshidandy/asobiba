import { describe, it, expect } from 'vitest';
import Game, { rankOf, deckFor, COUNTS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { players, snapshot } from './helpers.js';

const makeTriple = (seed = 1, size = 2) => new Game(players(size), { seed, count: 24, triple: true });
const indexesOf = (game, rank) => game.cards.flatMap((card, i) => (rankOf(card) === rank ? [i] : []));
const flip = (game, index) => expect(game.applyCommand(game.turn, { type: 'flip', index }), game.lastError).toBe(true);

describe('3枚そろえる', () => {
    it('どの枚数の設定でも、各数字が3枚ずつ', () => {
        for (const count of COUNTS) {
            const deck = deckFor(count, true);
            expect(deck.length % 3).toBe(0);
            for (const rank of new Set(deck.map(rankOf))) expect(deck.filter(c => rankOf(c) === rank).length).toBe(3);
        }
    });

    it('3枚そろうと取れる。2枚では、まだ決まらない', () => {
        const game = makeTriple();
        const seat = game.turn;
        const [a, b, c] = indexesOf(game, 'A');
        flip(game, a);
        flip(game, b);
        expect(game.open.length).toBe(2);
        expect(game.players[seat].pairs).toBe(0);
        flip(game, c);
        expect(game.players[seat].pairs).toBe(1);
        expect(game.turn).toBe(seat);
        expect(game.taken[c]).toBe(seat);
    });

    it('違う数字が出た時点で、次の人の番になる。伏せた札はビューに入らない', () => {
        const game = makeTriple();
        const seat = game.turn;
        flip(game, indexesOf(game, 'A')[0]);
        flip(game, indexesOf(game, '2')[0]);
        expect(game.turn).not.toBe(seat);
        expect(game.open).toEqual([]);
        const view = createGameView(game, 0);
        expect(view.size).toBe(3);
        expect(view.cards).toBeUndefined();
    });

    it('CPU 同士で最後まで進み、記録から同じ状態になる。古い保存は2枚のまま', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(players(2, true), { seed: 4, count: 24, triple: true });
            for (let i = 0; i < 20000 && !game.isOver(); i++) runCpuStep(game, game.turn, PROFILES[level]);
            expect(game.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(game.persist()));
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        }
        expect(new Game(players(2), { seed: 1, count: 24 }).size).toBe(2);
    });
});
