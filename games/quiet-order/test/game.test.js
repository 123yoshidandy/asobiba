import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { suggest, normalizeLevel, waitMs, CPU_OPTIONS, PROFILES } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const people = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}` }));
const readyAll = (game) => game.actors().forEach(seat => game.applyCommand(seat, { type: 'ready' }));
const playAll = (game) => {
    for (let i = 0; i < 2000 && !game.isOver(); i++) {
        const seat = game.actors()[0];
        expect(game.applyCommand(seat, suggest(game, seat))).toBe(true);
    }
    return game;
};

describe('決まり', () => {
    it('全員の準備がそろうまで、札は出せない', () => {
        const game = new Game(people(2), { seed: 1 });
        expect(game.applyCommand(0, { type: 'play', card: game.hands[0][0] })).toBe(false);
        game.applyCommand(0, { type: 'ready' });
        expect(game.phase).toBe('ready');
        game.applyCommand(1, { type: 'ready' });
        expect(game.phase).toBe('play');
    });

    it('早すぎると、小さい札を捨ててライフが1減り、準備に戻る。直後の札は断る', () => {
        const game = new Game(people(2), { seed: 1 });
        game.level = 1;
        game.deal();
        readyAll(game);
        const [low, high] = game.hands[0][0] < game.hands[1][0] ? [0, 1] : [1, 0];
        const card = game.hands[high][0];
        const lower = game.hands[low].filter(c => c < card);
        const lives = game.lives;
        expect(game.applyCommand(high, { type: 'play', card })).toBe(true);
        expect(game.lives).toBe(lives - 1);
        expect(game.last.dropped.map(d => d.card)).toEqual(lower);
        expect(game.phase).toBe('ready');
        expect(game.applyCommand(low, { type: 'play', card: lower[0] })).toBe(false);
    });

    it('小さい順に出せば、最後の段まで成功する', () => {
        for (const count of [2, 3, 4]) {
            const game = new Game(people(count), { seed: count, levels: 8 });
            for (let i = 0; i < 1000 && !game.isOver(); i++) {
                if (game.phase === 'ready') readyAll(game);
                else {
                    const seat = game.actors().sort((a, b) => game.hands[a][0] - game.hands[b][0])[0];
                    game.applyCommand(seat, { type: 'play', card: game.hands[seat][0] });
                }
            }
            expect(game.won).toBe(true);
            expect(game.mistakes).toBe(0);
            expect(game.lives).toBe(count + 2);
        }
    });

    it('記録からの再現', () => {
        const game = playAll(new Game(people(3), { seed: 9 }));
        const { players, options, commands } = game.persist();
        const again = Game.replay(players, options, commands);
        expect([again.won, again.mistakes, again.level]).toEqual([game.won, game.mistakes, game.level]);
    });

    it('ほかの人の手札だけが違う卓では、ビューに差がない', () => {
        const game = new Game(people(3), { seed: 3 });
        const other = new Game(people(3), { seed: 3 });
        other.hands[1] = [99];
        other.hands[2] = [100];
        expect(createGameView(other, 0)).toEqual(createGameView(game, 0));
        expect(createGameView(game, null).hand).toEqual([]);
        expect(JSON.stringify(createGameView(game, 0))).not.toMatch(/seed|since/);
    });
});

describe('CPU', () => {
    it('画面で選べる強さが、そのまま CPU に渡る', () => {
        for (const { value } of CPU_OPTIONS) {
            expect(normalizeLevel(value)).toBe(value);
            const settings = definition.settings.validate({ cpuLevel: value }, definition.settings.defaults());
            expect(definition.create({ players: people(2), settings, random: () => 0.5 }).options.cpuLevel).toBe(value);
        }
        const game = new Game(people(2), { seed: 2 });
        expect(waitMs(game, 0, PROFILES.easy)).not.toBe(waitMs(game, 0, PROFILES.strong));
    });

    it('待つ時間は、場の札との差が大きいほど長い', () => {
        const game = new Game(people(2), { seed: 2 });
        const [small, large] = game.hands[0][0] < game.hands[1][0] ? [0, 1] : [1, 0];
        expect(waitMs(game, small, PROFILES.strong)).toBeLessThanOrEqual(waitMs(game, large, PROFILES.strong));
    });

    it('つよい・ふつう・やさしいの順に成功する', () => {
        const [strong, normal, easy] = ['strong', 'normal', 'easy'].map(level => runMatches({ games: 300, level, levels: 8 }));
        expect(strong.mistakes).toBeLessThan(normal.mistakes);
        expect(normal.win).toBeGreaterThan(easy.win);
        expect(strong.stuck + normal.stuck + easy.stuck).toBe(0);
    });
});

describe('オンラインの CPU の仲間', () => {
    it('期限を過ぎてから届いたメッセージで、CPU が札を出す', async () => {
        const server = createTestServer(definition, { seed: 4 });
        const clients = await server.createRoom(['a', 'b']);
        await clients[0].send('addCpu');
        await clients[0].send('start');
        await clients[0].send('command', { command: { type: 'ready' } });
        await clients[1].send('command', { command: { type: 'ready' } });
        const view = () => clients[0].last('state').view;
        expect(view().phase).toBe('play');
        await clients[0].send('ping', { version: clients[0].last('state').version });
        expect(view().last).toBeNull();
        server.clock.now += 60_000;
        await clients[0].send('ping', { version: clients[0].last('state').version });
        expect(view().last.seat).toBe(2);
    });
});
