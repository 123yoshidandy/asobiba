import { test, expect } from 'vitest';
import Game, { BAG, tileName } from '../public/js/game.js';
import { shapeCells, fenceCost, putTile, scoreOf } from '../public/js/zoo.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame } from './helpers.js';

const empty = () => Array(25).fill(null);
const pen = (grid, cells, area = 1) => cells.forEach(c => { grid[c] = { area, animal: null }; });

test('タイルは74枚で、市場に4枚並ぶ', () => {
    expect(BAG).toHaveLength(74);
    const game = makeGame(1, 4);
    expect(game.market).toHaveLength(4);
    expect(tileName(game.market[0])).toBeTruthy();
});

test('外周と共有の辺には柵が要らない', () => {
    const grid = empty();
    expect(fenceCost(grid, shapeCells(grid, 'h2', 0))).toBe(3);
    expect(fenceCost(grid, shapeCells(grid, 'sq', 6))).toBe(8);
    pen(grid, [5, 6]);
    expect(fenceCost(grid, shapeCells(grid, 'h2', 10))).toBe(3);
    expect(shapeCells(grid, 'h2', 4)).toBeNull();
    expect(shapeCells(grid, 'h2', 5)).toBeNull();
});

test('2匹目で子が生まれ、満員の囲いは1マス2点', () => {
    const grid = empty();
    pen(grid, [0, 1, 2]);
    expect(putTile(grid, { kind: 'animal', id: 0 }, 0)).toBe(false);
    expect(putTile(grid, { kind: 'animal', id: 0 }, 1)).toBe(true);
    grid[5] = { facility: 'shop' };
    const score = scoreOf(grid);
    expect([score.pens, score.variety, score.shop]).toEqual([6, 2, 2]);
});

test('決まった番の数で終わる', () => {
    const game = makeGame(2, 2, { length: '10' });
    for (let i = 0; i < 20; i++) expect(game.applyCommand(game.turn, { type: 'wood' })).toBe(true);
    expect(game.isOver()).toBe(true);
});

test('ビューに袋の中身とシードは入らない', () => {
    const view = createGameView(makeGame(3, 3), 0);
    expect(view.bag).toBeUndefined();
    expect(JSON.stringify(view)).not.toContain('seed');
});

test('記録から同じ局面を再現できる', () => {
    const game = makeGame(4, 2);
    game.applyCommand(game.turn, { type: 'fence', shape: 'h2', cell: 0 });
    game.applyCommand(game.turn, { type: 'wood' });
    const saved = JSON.parse(JSON.stringify(game.persist()));
    const back = Game.replay(saved.players, saved.options, saved.commands);
    expect(back.players).toEqual(game.players);
    expect(back.market).toEqual(game.market);
});
