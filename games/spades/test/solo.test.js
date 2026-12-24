import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import Game, { scoreRound } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import { players, makeGame } from './helpers.js';

describe('個人戦', () => {
    it('ペア戦では、記録とビューに個人戦の項目がない', () => {
        const game = makeGame(1);
        expect(game.persist().options).toEqual({ seed: 1, target: 500 });
        expect(createGameView(game, 0).solo).toBeUndefined();
        expect(game.teams).toHaveLength(2);
    });

    it('1人ずつ数える。ニルは±100点だけで、失敗して取った分はバッグにしない', () => {
        const results = scoreRound([3, 0, 4, 2], [4, 1, 3, 5], [9, 0, 0, 0], true);
        expect(results.map(r => r.points)).toEqual([31 - 100, -100, -40, 23]);
        expect(results.map(r => r.bags)).toEqual([0, 0, 0, 3]);
    });

    it('CPU 同士で最後まで進み、記録から同じ結果になる。ほかの人の手札は届かない', () => {
        const game = new Game(players(true), { seed: 3, target: 250, solo: true });
        for (let i = 0; i < 20000 && !game.isOver(); i++) runCpuStep(game, game.turn, PROFILES.strong);
        expect(game.isOver()).toBe(true);
        expect(game.teams).toHaveLength(4);
        const best = Math.max(...game.teams.map(t => t.score));
        game.winners.forEach(seat => expect(game.teams[seat].score).toBe(best));
        const { players: list, options, commands } = game.persist();
        expect(Game.replay(list, options, commands).winners).toEqual(game.winners);
        expect(JSON.stringify(createGameView(game, 1))).not.toContain('"hands"');
    });

    it('部屋の設定で個人戦にできる。設定がない部屋はペア戦', () => {
        const create = (settings) => definition.create({ players: players(), random: () => 0.5, settings });
        expect(create({ level: 'normal', target: '500', style: 'solo' }).solo).toBe(true);
        expect(create({ level: 'normal', target: '500' }).solo).toBe(false);
    });
});
