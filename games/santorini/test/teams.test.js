import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { createRandom } from '../public/js/random.js';

const players = () => [0, 1, 2, 3].map(i => ({ name: `P${i}`, isCPU: true }));

describe('2対2のチーム戦', () => {
    it('部屋の記録では、勝ったチームのふたりとも勝ちになる', () => {
        for (const winner of [0, 1]) {
            const game = new Game(players(), { seed: 1 });
            game.state = { ...game.state, result: { winner, reason: 'up' } };
            expect(definition.result(game)).toEqual({ winners: [winner, winner + 2] });
        }
    });

    it.each([1, 2, 3, 4])('シード%i：各チームの1人目が置き、番は先のチームの2人目から卓を順に回る。職人はチームで共有する', (seed) => {
        const game = new Game(players(), { seed });
        const first = game.first;
        const order = [];
        while (game.state.phase === 'place') {
            order.push(game.current);
            expect(runCpuStep(game, game.current)).toBe(true);
        }
        expect(order).toEqual([first, first, first + 1, first + 1]);
        const turns = [];
        for (let i = 0; i < 4 && !game.isOver(); i++) {
            turns.push(game.current);
            runCpuStep(game, game.current);
        }
        expect(turns).toEqual([2, 3, 4, 5].map(i => (first + i) % 4).slice(0, turns.length));
        const view = createGameView(game, 0);
        expect(view.teams).toBe(true);
        expect(view.players[2].workers).toEqual(view.players[0].workers);
    });

    it('3段階とも終局まで進み、記録から同じ局面を作り直す。勝つのはチーム', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(players(), { seed: 7 });
            for (let i = 0; i < 200 && !game.isOver(); i++) expect(runCpuStep(game, game.current, PROFILES[level])).toBe(true);
            expect(game.isOver()).toBe(true);
            expect([0, 1]).toContain(game.winner);
            expect([0, 1, 2, 3].filter(seat => game.isWinner(seat))).toEqual([game.winner, game.winner + 2]);
            const { players: saved, options, commands } = game.persist();
            expect(Game.replay(saved, options, commands).state).toEqual(game.state);
        }
    });

    it('オンラインは4人で始められ、神の力と持ち時間は使わない', () => {
        const settings = { level: 'easy', gods: true, clock: '5m' };
        const game = definition.create({ players: players(), settings, random: createRandom(3), now: 0 });
        expect(game.teams).toBe(true);
        expect(game.state.gods).toEqual([null, null]);
        expect(game.clock ?? null).toBe(null);
    });
});
