import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import Game, { analyzePlay } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, decidePlay, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { players, NO_RULES } from './helpers.js';

describe('2人ずつのチーム戦', () => {
    it('4人のときだけ。個人戦の保存は今までと同じ形', () => {
        expect(new Game(players(4), { seed: 1, team: true }).options.team).toBe(true);
        expect(new Game(players(5), { seed: 1, team: true }).options.team).toBeUndefined();
        const solo = new Game(players(4), { seed: 1 });
        expect(solo.persist().options.team).toBeUndefined();
        expect(createGameView(solo, 0).team).toBeUndefined();
    });

    it('自動の対局が終わりまで進み、点の多いチームの2人が勝つ。記録から再現できる', () => {
        for (let seed = 1; seed <= 5; seed++) {
            const game = new Game(players(4, true), { seed, team: true });
            for (let i = 0; i < 5000 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0], PROFILES.strong);
            expect(game.isOver()).toBe(true);
            const totals = [0, 1].map(t => game.players[t].score + game.players[t + 2].score);
            const best = totals[0] > totals[1] ? [0, 2] : totals[1] > totals[0] ? [1, 3] : [0, 1, 2, 3];
            expect(game.winners).toEqual(best);
            const saved = game.persist();
            expect(Game.replay(saved.players, saved.options, saved.commands).winners).toEqual(best);
        }
    });

    it('CPU は、味方の場を強い札で切らない', () => {
        const view = {
            team: true, you: 2, hand: ['4S', 'AH', '2D'], rules: NO_RULES, revolution: false, jback: false, lock: null, played: [],
            field: { seat: 0, ...analyzePlay(['9C']) },
            players: [0, 1, 2, 3].map(id => ({ id, out: false, count: 5 }))
        };
        expect(decidePlay(view, () => 0.5, PROFILES.strong)).toEqual({ type: 'pass' });
        expect(decidePlay({ ...view, hand: ['2D'] }, () => 0.5, PROFILES.strong)).toEqual({ type: 'play', cards: ['2D'] });
        expect(decidePlay({ ...view, hand: ['TS', 'AH', '2D'] }, () => 0.5, PROFILES.strong)).toEqual({ type: 'play', cards: ['TS'] });
    });

    it('部屋の設定で選べる。設定のない部屋は個人戦', async () => {
        const create = (count, settings) => definition.create({ players: players(count), settings, random: () => 0.5 });
        expect(create(4, { team: 'team' }).team).toBe(true);
        expect(create(3, { team: 'team' }).team).toBe(false);
        expect(create(4, {}).team).toBe(false);
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        await a.send('addCpu');
        await a.send('setSettings', { settings: { team: 'team' } });
        await a.send('start');
        const view = b.last('state').view;
        expect(view.team).toBe(true);
        expect(JSON.stringify(view)).not.toContain('"hands"');
    });
});
