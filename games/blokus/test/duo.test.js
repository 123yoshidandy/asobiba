import { describe, it, expect } from 'vitest';
import Game, { DUO_SIZE, DUO_STARTS, anchors } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { players, place } from './helpers.js';

const duo = (cpu = false) => new Game(players(2, cpu), { seed: 1, startPlayer: 0, board: 'duo' });

describe('2人用の小さな盤', () => {
    it('14×14・2色で始まり、最初は2つの開始点のどちらかを覆う', () => {
        const game = duo();
        expect([game.size, game.board.length, game.colors.length, game.owners]).toEqual([DUO_SIZE, 196, 2, [0, 1]]);
        expect(anchors(game.board, 0, true)).toEqual(DUO_STARTS);
        expect(place(game, 'I1', 0, 0, 0)).toBe(false);
        expect(place(game, 'I1', 0, 9, 9)).toBe(true);
        expect(anchors(game.board, 1, true)).toEqual([[4, 4]]);
        expect(place(game, 'I1', 0, 4, 4)).toBe(true);
        expect(game.current).toBe(0);
    });

    it('CPU 同士が最後まで進み、記録から再現できる', () => {
        const game = duo(true);
        for (let i = 0; i < 50 && !game.isOver(); i++) runCpuStep(game);
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(createGameView(again, 0)).toEqual(createGameView(game, 0));
    });

    it('盤の指定がない保存は 20×20。小さな盤は2人だけ', () => {
        expect(new Game(players(2), { seed: 1 }).size).toBe(20);
        expect(new Game(players(2), { seed: 1 }).options.board).toBeUndefined();
        expect(() => new Game(players(3), { board: 'duo' })).toThrow();
    });

    it('部屋の設定：2人でないと始められない', () => {
        const settings = definition.settings.validate({ board: 'duo' }, definition.settings.defaults());
        expect(settings).toEqual({ board: 'duo', level: 'normal' });
        const seats = (n) => ({ settings, players: Array.from({ length: n }, () => ({})) });
        expect(definition.canStart(seats(2))).toBeNull();
        expect(definition.canStart(seats(3))).toBeTruthy();
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings, random: () => 0.5 });
        expect(game.size).toBe(DUO_SIZE);
    });
});
