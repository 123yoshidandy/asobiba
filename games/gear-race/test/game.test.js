import { test, expect } from 'vitest';
import Game, { HEAT, ENGINE, canShift, needCards } from '../public/js/game.js';
import { drive, slipFrom } from '../public/js/track.js';
import { createGameView } from '../public/js/game-view.js';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

test('角を超えた分だけ熱、足りなければスピンして角の手前へ', () => {
    expect(drive('port', 5, 8, ENGINE)).toEqual({ to: 13, cost: 3, spin: false });
    expect(drive('port', 5, 8, 1)).toEqual({ to: 10, cost: 1, spin: true });
    expect(drive('port', 11, 8, 0)).toEqual({ to: 19, cost: 0, spin: false });
});

test('すぐ前に車がいると2マス。角で熱が要るときは付かない', () => {
    expect(slipFrom('port', 3, 4, [4])).toBe(2);
    expect(slipFrom('port', 3, 4, [6])).toBe(0);
    expect(slipFrom('port', 10, 8, [10])).toBe(0);
});

test('ギアは1段が自由、2段は熱1枚、3段は変えられない', () => {
    expect(canShift(1, 2, 0)).toBe(true);
    expect(canShift(1, 3, 0)).toBe(false);
    expect(canShift(1, 3, 1)).toBe(true);
    expect(canShift(1, 4, 6)).toBe(false);
    expect(needCards(4, [HEAT, HEAT, 1])).toBe(1);
});

test('全員がそろうまで動かない。ほかの人の手札と選択はビューに入らない', () => {
    const game = makeGame(3, 3);
    const command = suggest(game, 0);
    expect(game.applyCommand(0, command)).toBe(true);
    expect(game.turns).toBe(0);
    expect(game.applyCommand(0, command)).toBe(false);
    const view = createGameView(game, 1);
    expect(view.plan).toBeNull();
    expect(view.players[0]).toEqual({ id: 0, name: 'P1', isCPU: false, gear: 1, engine: ENGINE, progress: 0, ready: true });
    expect(JSON.stringify(view)).not.toContain('seed');
    expect(view.deck).toBeUndefined();
});

test('設定がなければ港町の2周。熱の札は増えも減りもしない', () => {
    const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 5 });
    expect([game.options.course, game.options.laps]).toEqual(['port', '2']);
    for (let i = 0; i < 400 && !game.isOver(); i++) {
        const seat = game.actors()[0];
        expect(game.applyCommand(seat, suggest(game, seat)), game.lastError).toBe(true);
        for (const p of game.players) expect(p.engine + [...p.hand, ...p.deck, ...p.discard].filter(c => c === HEAT).length).toBe(ENGINE + 1);
    }
    expect(game.isOver()).toBe(true);
});
