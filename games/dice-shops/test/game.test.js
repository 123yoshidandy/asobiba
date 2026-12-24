import { describe, it, expect } from 'vitest';
import Game, { NOTES, payout, whiteDice, ROUNDS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { suggest, runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

describe('さいころ六軒のルール', () => {
    it('店には合計5万以上の札が、大きい順に並ぶ', () => {
        expect(NOTES).toHaveLength(54);
        const game = makeGame(1, 4);
        for (const shop of game.shops) {
            expect(shop.notes.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(5);
            expect(shop.notes).toEqual([...shop.notes].sort((a, b) => b - a));
        }
    });

    it('同じ数の人は打ち消し合い、残りが多い順に受け取る', () => {
        expect(payout([3, 3, 1], [7, 2])).toEqual([{ who: 2, value: 7 }]);
        expect(payout([1, 4, 2], [9, 3])).toEqual([{ who: 1, value: 9 }, { who: 2, value: 3 }]);
        expect(payout([2, 2], [5])).toEqual([]);
    });

    it('2人と3人は白いサイコロも持つ。出た目は自分の分と一緒に置く', () => {
        expect([2, 3, 4, 5].map(whiteDice)).toEqual([4, 2, 0, 0]);
        const game = makeGame(2, 2);
        const seat = game.turn;
        game.applyCommand(seat, { type: 'roll' });
        const face = game.rolled.own[0];
        const white = game.rolled.white.filter(f => f === face).length;
        game.applyCommand(seat, { type: 'place', face });
        expect(game.shops[face].counts[2]).toBe(white);
        expect(game.players[seat].white).toBe(4 - white);
    });

    it('出ていない目には置けない', () => {
        const game = makeGame(3, 5);
        game.applyCommand(game.turn, { type: 'roll' });
        const missing = [0, 1, 2, 3, 4, 5].find(f => !game.rolled.own.includes(f));
        if (missing !== undefined) expect(game.applyCommand(game.turn, { type: 'place', face: missing })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'roll' })).toBe(false);
    });

    it('4回戦で終わる。記録から同じ局面を再現できる', () => {
        const game = makeGame(4, 3);
        while (!game.isOver()) runCpuStep(game, game.actors()[0], PROFILES.normal);
        expect(game.round).toBe(ROUNDS);
        expect(game.winners.length).toBeGreaterThan(0);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const back = Game.replay(saved.players, saved.options, saved.commands);
        expect(back.players).toEqual(game.players);
        expect(back.logs).toEqual(game.logs);
    });

    it('札の山の中身は、ビューに入らない', () => {
        const game = makeGame(5, 3);
        game.applyCommand(game.turn, suggest(game, game.turn));
        const view = createGameView(game, 0);
        expect(view.deck).toBeUndefined();
        expect(view.options).toBeUndefined();
    });
});
