import { test, expect } from 'vitest';
import Game from '../public/js/game.js';
import { analyze, bonusesFor, priceOf, CELLS, COLS } from '../public/js/hotel.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame } from './helpers.js';

const empty = () => Array(CELLS).fill(null);

test('土地の置き方を見分ける', () => {
    const grid = empty();
    expect(analyze(grid, 0).type).toBe('lone');
    grid[1] = -1;
    expect(analyze(grid, 0).type).toBe('found');
    grid[1] = 0;
    expect(analyze(grid, 0).type).toBe('grow');
    grid[COLS] = 1;
    expect(analyze(grid, 0).type).toBe('merge');
});

test('大きなホテルどうしをつなぐ土地は置けない', () => {
    const grid = empty();
    for (let c = COLS; c < COLS * 2; c++) grid[c] = 0;
    for (let c = COLS * 3; c < COLS * 4; c++) grid[c] = 1;
    expect(analyze(grid, COLS * 2).type).toBe('dead');
});

test('配当は1位と2位、同数は山分け', () => {
    const p = priceOf(0, 3);
    expect(bonusesFor(0, 3, [3, 1, 0])).toEqual([p * 10, p * 5, 0]);
    expect(bonusesFor(0, 3, [2, 0])).toEqual([p * 15, 0]);
    expect(bonusesFor(0, 3, [2, 2, 1])).toEqual([Math.ceil(p * 7.5 / 100) * 100, Math.ceil(p * 7.5 / 100) * 100, 0]);
});

test('株は1回に3枚まで。断った操作は状態を変えない', () => {
    const game = makeGame(1, 2);
    const cell = game.players[game.turn].hand[0];
    expect(game.applyCommand(game.turn, { type: 'place', cell })).toBe(true);
    const before = JSON.stringify(game.players);
    expect(game.applyCommand(game.turn, { type: 'buy', stocks: [4, 0, 0, 0, 0, 0] })).toBe(false);
    expect(JSON.stringify(game.players)).toBe(before);
    expect(game.applyCommand(game.turn, { type: 'buy', stocks: [0, 0, 0, 0, 0, 0] })).toBe(true);
});

test('ビューに、山札・シード・ほかの人の手札は入らない。見えない設定では株とお金も入らない', () => {
    const open = createGameView(makeGame(2, 3), 0);
    expect(open.bag).toBeUndefined();
    expect(JSON.stringify(open)).not.toContain('seed');
    expect(open.players[1].hand).toBeUndefined();
    expect(open.players[1].cash).toBe(6000);
    const closed = createGameView(makeGame(2, 3, { open: 'off' }), 0);
    expect(closed.players[1].cash).toBeNull();
    expect(closed.players[1].shares).toBeNull();
    expect(closed.players[0].cash).toBe(6000);
});

test('設定がなければ、見える', () => {
    expect(new Game([{ name: 'a' }, { name: 'b' }], { seed: 1 }).options.open).toBe('on');
});

test('建てるホテルは、番号でなければ断る', () => {
    const game = makeGame(1, 3);
    game.phase = 'found';
    game.pending = { cell: 0, cells: [0] };
    expect(game.applyCommand(game.turn, { type: 'found', hotel: '2' })).toBe(false);
    expect(game.lastError).toBe('そのホテルは建てられません');
});
