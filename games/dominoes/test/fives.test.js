import { describe, it, expect } from 'vitest';
import Game, { endsTotal, FIVES_TARGET } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { players, line, setup, makeGame } from './helpers.js';

const playOut = (game, level = 'normal') => {
    for (let i = 0; i < 3000 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0], PROFILES[level]);
    return game;
};

describe('オールファイブ', () => {
    it('端の合計は、端のダブルを両方数え、軸は両側がつくと数えない', () => {
        expect(endsTotal(line([5, 5]))).toBe(10);
        expect(endsTotal(line([2, 3]))).toBe(5);
        expect(endsTotal(line([6, 6], [6, 3]))).toBe(15);
        const branch = { spinner: '33', arms: { U: [], D: [] } };
        const table = line([1, 3], [3, 3], [3, 4]);
        expect(endsTotal(table, branch)).toBe(5);
        expect(endsTotal(table, { ...branch, arms: { U: line([3, 5]), D: [] } })).toBe(10);
    });

    it('5の倍数にした人に点が入り、指定がなければ今までどおり', () => {
        const game = makeGame(1, { fives: true }, 2);
        setup(game, { table: line([6, 6]), hands: [['36', '00'], ['16', '22']], turn: 0 });
        game.spinner = '66';
        expect(game.applyCommand(0, { type: 'play', tile: '36', side: 'R' })).toBe(true);
        expect(game.players[0].score).toBe(15);
        expect(makeGame(1).persist().options).toEqual({ seed: 1 });
        expect(createGameView(makeGame(1), 0).fives).toBeUndefined();
    });

    it('どの強さと人数でも、局を重ねて目標の点で終わり、記録から再現できる', () => {
        for (const [count, level] of [[2, 'easy'], [3, 'normal'], [4, 'normal'], [2, 'strong']]) {
            const game = playOut(new Game(players(count, true), { seed: 7, fives: true }), level);
            expect(game.isOver()).toBe(true);
            expect(Math.max(...game.players.map(p => p.score))).toBeGreaterThanOrEqual(FIVES_TARGET);
            expect(game.round).toBeGreaterThan(1);
            const saved = game.persist();
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(again.players.map(p => p.score)).toEqual(game.players.map(p => p.score));
        }
    });

    it('部屋の設定で選べて、対局中のビューにほかの人の手札を入れない', () => {
        const settings = definition.settings.validate({ fives: 'on' }, definition.settings.defaults());
        const game = definition.create({ players: players(3), settings, random: () => 0.5 });
        expect(game.options).toMatchObject({ fives: true, spinner: true });
        const view = definition.spectatorView(game, {});
        expect(view.hand).toEqual([]);
        expect(view.players.every(p => p.remaining.length === 0 && p.score === 0)).toBe(true);
    });
});
