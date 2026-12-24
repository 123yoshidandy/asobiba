import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import Game, { PLAYERS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, decidePlay, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { players, setup, playCards } from './helpers.js';

const teamGame = (seed = 1, cpu = false) => new Game(players(cpu), { seed, team: true });

describe('2人ずつのチーム戦', () => {
    it('個人戦の保存は今までと同じ形で、ビューに team を足さない', () => {
        const game = new Game(players(), { seed: 1 });
        expect(game.persist().options).toEqual({ seed: 1 });
        expect(createGameView(game, 0).team).toBeUndefined();
    });

    it('自動の対局が終わりまで進み、少ないチームの2人が勝つ。記録から再現できる', () => {
        const game = teamGame(7, true);
        for (let i = 0; i < 20000 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0], PROFILES.normal);
        expect(game.isOver()).toBe(true);
        const totals = [0, 1].map(t => game.players[t].score + game.players[t + 2].score);
        expect(Math.max(...totals)).toBeGreaterThanOrEqual(100);
        const best = totals[0] < totals[1] ? [0, 2] : totals[1] < totals[0] ? [1, 3] : [0, 1, 2, 3];
        expect(game.winners).toEqual(best);
        const saved = game.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).winners).toEqual(best);
    });

    it('1人で全部取ったら、相手の2人に13点ずつ', () => {
        const game = teamGame();
        game.players[0].taken = [];
        setup(game, { hands: [['AH'], ['2C'], ['3C'], ['4C']], turn: 0, trickNo: 13, broken: true });
        game.players[0].taken = ['QS', '2H', '3H', '4H', '5H', '6H', '7H', '8H', '9H', 'TH', 'JH', 'QH', 'KH'];
        playCards(game, ['AH', '2C', '3C', '4C']);
        expect(game.events.find(e => e.type === 'roundEnd').added).toEqual([0, 13, 0, 13]);
    });

    it('CPU は、味方が取っているトリックに失点の札を入れない', () => {
        const view = {
            team: true, you: 2, played: [], hand: ['QS', 'AH', '9D'], legal: ['QS', 'AH', '9D'],
            trick: [{ seat: 0, card: 'KC' }, { seat: 1, card: '2C' }]
        };
        expect(decidePlay(view, () => 0.5, PROFILES.strong)).toBe('9D');
        expect(decidePlay({ ...view, team: undefined }, () => 0.5, PROFILES.strong)).toBe('QS');
        const spades = { ...view, hand: ['QS', '5S'], legal: ['QS', '5S'], trick: [{ seat: 0, card: 'AS' }, { seat: 1, card: '2S' }] };
        expect(decidePlay(spades, () => 0.5, PROFILES.strong)).toBe('5S');
    });

    it('部屋の設定で選べる。設定のない部屋は個人戦', () => {
        const room = players().slice(0, PLAYERS);
        const create = (settings) => definition.create({ players: room, settings, random: () => 0.5 });
        expect(create({ team: 'team' }).team).toBe(true);
        expect(create({}).team).toBe(false);
        expect(create(undefined).team).toBe(false);
        expect(definition.settings.validate({ team: 'team' }, definition.settings.defaults()).team).toBe('team');
    });

    it('部屋のビューに、ほかの人の手札はない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        await a.send('addCpu');
        await a.send('setSettings', { settings: { team: 'team' } });
        await a.send('start');
        const view = b.last('state').view;
        expect(view.hand.length).toBe(13);
        expect(JSON.stringify(view)).not.toContain('"hands"');
    });
});
