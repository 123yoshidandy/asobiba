import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES, LEVELS } from '../public/js/cpu-player.js';
import { pipCount, createBoard, SHORT_START, OFF } from '../public/js/rules.js';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }];

const playOut = (game, level) => {
    for (let i = 0; i < 1000 && !game.isOver(); i++) runCpuStep(game, game.actors()[0], PROFILES[level]);
};

describe('短い対局（駒8個）', () => {
    it('両者とも同じ並びの8個で始まる', () => {
        expect(createBoard(SHORT_START)[0]).toEqual(createBoard(SHORT_START)[1]);
        const game = new Game(players, { seed: 1, short: true });
        const view = createGameView(game, 0);
        expect(view.options.short).toBe(true);
        for (const side of game.state.board) expect(side.reduce((s, n) => s + n, 0)).toBe(8);
        expect(pipCount(createBoard(SHORT_START)[0])).toBe(102);
    });

    it('どの強さでも、8個を出し切るまで進み、記録から再現できる', () => {
        for (const level of LEVELS) {
            const game = new Game(players, { seed: 7, matchLength: 1, short: true });
            playOut(game, level);
            expect(game.isOver()).toBe(true);
            expect(game.state.board[game.winner][OFF]).toBe(8);
            const { options, commands } = game.persist();
            expect(Game.replay(players, options, commands).score).toEqual(game.score);
        }
    });

    it('設定がない保存と部屋は、15個', () => {
        const old = Game.replay(players, { seed: 3, matchLength: 3, cube: true }, []);
        expect(old.options.short).toBeUndefined();
        expect(old.state.board[0].reduce((s, n) => s + n, 0)).toBe(15);
        const settings = definition.settings.validate({}, { level: 'normal', matchLength: 3, cube: true });
        expect(settings.short).toBe(false);
    });
});
