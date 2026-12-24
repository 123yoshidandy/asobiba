import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createBoard, startOf, legalPlays, target, turnRule, NARDI, mirror } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = [{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }];
const start = () => createBoard(startOf(false, true));

describe('ナルディ', () => {
    it('頭から出せるのは1個。最初の番の 3・3 は2個', () => {
        const b = start();
        for (const p of legalPlays(b, 0, [1, 2], true).plays) expect(p.board[0][24]).toBe(14);
        for (const p of legalPlays(b, 0, [3, 3], true).plays) expect(p.board[0][24]).toBe(13);
        expect(target(b, 0, 24, 2, turnRule(b, 0, [1, 2]))).toBe(22);
    });

    it('相手の駒があるポイントには入れない', () => {
        const b = start();
        expect(mirror(24, true)).toBe(12);
        b[0][24] = 14;
        b[0][13] = 1;
        expect(target(b, 0, 13, 1, NARDI)).toBe(-1);   // 12 は相手の頭
        expect(target(b, 0, 13, 2, NARDI)).toBe(11);
    });

    it('相手が先にいないまま、6つ続けては塞げない', () => {
        const b = start();
        for (const i of [6, 7, 8, 9, 10]) b[0][i] = 1;
        b[0][13] = 1;
        b[0][24] = 9;
        expect(target(b, 0, 13, 2, NARDI)).toBe(-1);
        // 相手の駒が1個でも先にいれば塞げる
        b[1][24] = 14;
        b[1][mirror(2, true)] = 1;
        expect(target(b, 0, 13, 2, NARDI)).toBe(11);
    });

    it('CPU どうしの対局が最後まで進み、記録から同じ盤になる。キューブは使わない', () => {
        for (const [level, short] of [['easy', false], ['normal', false], ['normal', true]]) {
            const game = new Game(players, { seed: 5, matchLength: 3, nardi: true, short });
            expect(game.options.cube).toBe(false);
            for (let i = 0; i < 3000 && !game.isOver(); i++) expect(runCpuStep(game, game.actors()[0], PROFILES[level])).toBe(true);
            expect(game.isOver()).toBe(true);
            const { players: list, options, commands } = game.persist();
            expect(Game.replay(list, options, commands).state.board).toEqual(game.state.board);
            expect(createGameView(game, 0).options.nardi).toBe(true);
        }
    });

    it('部屋の設定で作れる', () => {
        const settings = definition.settings.validate({ nardi: true }, definition.settings.defaults());
        const game = definition.create({ players, random: () => 0.5, settings });
        expect(game.options).toMatchObject({ nardi: true, cube: false });
        expect(definition.create({ players, random: () => 0.5, settings: definition.settings.defaults() }).options.nardi).toBeUndefined();
    });
});
