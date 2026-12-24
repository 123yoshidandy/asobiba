import { test, expect } from 'vitest';
import Game from '../public/js/game.js';
import { QUESTIONS } from '../public/js/questions.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame } from './helpers.js';

const choose = (game, sides) => sides.forEach((side, seat) => game.applyCommand(seat, { type: 'choose', side }));

test('お題は100問以上で、重なりがない', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(100);
    expect(new Set(QUESTIONS.map(q => q[0])).size).toBe(QUESTIONS.length);
});

test('少ないほうに点が入る', () => {
    const game = makeGame(1, 5);
    choose(game, ['a', 'a', 'b', 'b', 'b']);
    expect(game.phase).toBe('reveal');
    expect(game.players.map(p => p.total)).toEqual([1, 1, 0, 0, 0]);
});

test('同じ人数や全員一致は持ち越す', () => {
    const game = makeGame(2, 4);
    choose(game, ['a', 'a', 'b', 'b']);
    game.applyCommand(0, { type: 'next' });
    choose(game, ['a', 'a', 'a', 'a']);
    game.applyCommand(0, { type: 'next' });
    expect(game.stake).toBe(3);
});

test('開く前の答えは、本人のビューにしか入らない', () => {
    const game = makeGame(3, 4);
    game.applyCommand(1, { type: 'choose', side: 'b' });
    expect(createGameView(game, 1).myPick).toBe('b');
    for (const seat of [0, null]) {
        const view = createGameView(game, seat);
        expect(view.myPick).toBeNull();
        expect(view.result).toBeNull();
        expect(JSON.stringify(view)).not.toContain('"picks"');
        expect(view.chosen).toEqual([false, true, false, false]);
    }
});

test('記録から同じ局面を再現できる', () => {
    const game = makeGame(4, 3);
    choose(game, ['a', 'b', 'b']);
    game.applyCommand(0, { type: 'next' });
    game.applyCommand(2, { type: 'choose', side: 'a' });
    const saved = JSON.parse(JSON.stringify(game.persist()));
    const back = Game.replay(saved.players, saved.options, saved.commands);
    expect(back.picks).toEqual(game.picks);
    expect(back.players).toEqual(game.players);
});
