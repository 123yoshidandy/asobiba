import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { RIVER_SPRING, RIVER_LAKE, RIVER_TYPES, riverTiles, rotatedTile, tileCount } from '../public/js/tiles.js';
import definition from '../server/src/game-definition.js';
import { players } from './helpers.js';

const cpus = n => players(n).map(p => ({ ...p, isCPU: true }));

describe('川', () => {
    it('12枚で、泉から始まり、川の10枚のあとに湖が出る', () => {
        expect(RIVER_TYPES.reduce((n, t) => n + tileCount(t), 0)).toBe(12);
        expect(riverTiles()).toHaveLength(10);
        const game = new Game(cpus(2), { seed: 3, river: true });
        expect(game.board.get(0, 0).type).toBe(RIVER_SPRING);
        const drawn = [];
        while (game.board.cells.size < 13) {
            drawn.push(game.tile);
            expect(runCpuStep(game, () => 'normal')).toBe(true);
        }
        expect([...drawn].sort()).toEqual([...riverTiles(), RIVER_LAKE, ...drawn.slice(11)].sort());
        expect(drawn[10]).toBe(RIVER_LAKE);
        expect(game.discarded).toEqual([]);
        expect(game.board.riverEnd()).toBeNull();
    });

    it('同じ向きに続けて曲がる置き方は、まっすぐをはさんでもできない', () => {
        const game = new Game(players(2), { seed: 1, river: true });
        const { board } = game;
        const turns = () => board.placements('R4').map(p => {
            const end = board.riverEnd();
            const exit = rotatedTile('R4', p.rot).river.find(s => s !== end.from);
            return (exit - (end.from + 2) % 4 + 4) % 4;
        }).sort();
        expect(turns()).toEqual([1, 3]);
        board.place(0, 1, 'R4', board.placements('R4')[0].rot);
        const first = board.riverEnd().turn;
        expect(turns()).toEqual([4 - first]);
        const straight = board.placements('R5')[0];
        board.place(straight.x, straight.y, 'R5', straight.rot);
        expect(turns()).toEqual([4 - first]);
    });

    it('どの強さ・人数・長さでも、CPU どうしの対局が最後まで進む', () => {
        for (const [seed, n, level, short] of [[1, 2, 'normal', false], [2, 3, 'easy', true], [3, 5, 'strong', true], [4, 4, 'normal', true]]) {
            const game = new Game(cpus(n), { seed, river: true, short });
            while (!game.isOver()) expect(runCpuStep(game, () => level)).toBe(true);
            expect(game.board.cells.size + game.discarded.length).toBe((short ? 47 : 72) + 12);
            expect(Game.replay(cpus(n), game.options, game.commands).players).toEqual(game.players);
        }
    });

    it('川なしの対局は今までどおりで、ビューに袋の並びはない', () => {
        const plain = new Game(players(2), { seed: 5 });
        expect(plain.board.get(0, 0).type).toBe('D');
        expect(createGameView(plain, 0).river).toBe(false);
        const view = createGameView(new Game(players(2), { seed: 5, river: true }), 0);
        expect(view.river).toBe(true);
        expect(view).not.toHaveProperty('bag');
        expect(Object.values(view.remaining).every(n => n >= 0)).toBe(true);
    });

    it('部屋の設定：川がない古い部屋は持たないままにする', () => {
        const { validate } = definition.settings;
        expect(validate({}, { cpuLevel: 'normal' })).toEqual({ cpuLevel: 'normal' });
        expect(validate({ river: true }, { cpuLevel: 'normal' })).toEqual({ cpuLevel: 'normal', river: true });
    });
});
