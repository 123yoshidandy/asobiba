import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition, { COUNTDOWN_MS, PICK_MS } from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';
import { puzzleOf } from '../public/js/game.js';

testOnline({ definition, suggest });

const startRace = async (names = ['あお', 'みどり'], settings = null) => {
    const server = createTestServer(definition);
    const clients = await server.createRoom(names);
    if (settings) await clients[0].send('setSettings', { settings });
    await clients[0].send('start');
    const room = () => server.store.getRoom(clients[0].last('joined').roomCode);
    return { server, clients, room };
};

describe('オンライン対戦（ウボンゴ）', () => {
    it('ロビーで決めたピースの数・制限時間・強さで始まり、ビューに自分の問題が届く', async () => {
        const { clients, room } = await startRace(['あお', 'みどり'], { difficulty: 4, time: 60000, level: 'hard' });
        const game = (await room()).game;
        expect(game.difficulty).toBe(4);
        expect(game.timeLimit).toBe(60000);
        expect(game.level).toBe('strong'); // 昔の hard は strong として読む
        const view = clients[1].last('state').view;
        expect(view.you).toBe(1);
        expect(view.puzzle).toEqual(puzzleOf(game, 1));
        expect(view.startAt).toBe(game.startAt);
        const text = JSON.stringify(view);
        ['"seed"', '"rng"', '"deck"', '"cpuTimes"'].forEach(key => expect(text).not.toContain(key));
    });

    it('解答の時刻は、端末の値ではなくサーバーの時計で測る', async () => {
        const { server, clients, room } = await startRace();
        const game = (await room()).game;
        server.clock.now = game.startAt + 12345;
        await clients[0].send('command', { command: { ...suggest(game, 0), t: 1 } });
        expect((await room()).game.results[0]).toEqual({ solved: true, t: 12345, time: 12345 });
    });

    it('間違った解答と、ヒント・時刻の操作は断る', async () => {
        const { clients, room } = await startRace();
        const game = (await room()).game;
        const move = suggest(game, 0);
        await clients[0].send('command', { command: { ...move, placements: move.placements.slice(1) } });
        expect(clients[0].last('error')).toBeTruthy();
        for (const type of ['hint', 'tick', 'timeUp']) {
            const errors = clients[0].all('error').length;
            await clients[0].send('command', { command: { type, t: 99999 } });
            expect(clients[0].all('error').length).toBe(errors + 1);
        }
        expect((await room()).game.results[0]).toBeNull();
    });

    it('時間切れは期限で締まり、宝石の番を過ぎた人はおすすめの列を取ったことになる', async () => {
        const { server, clients, room } = await startRace(['あお', 'みどり'], { scoring: 'gems' });
        let game = (await room()).game;
        server.clock.now = game.startAt + 5000;
        await clients[0].send('command', { command: suggest(game, 0) });
        server.clock.now = game.startAt + game.timeLimit + 1;
        await clients[1].send('ping', { clientTime: 0 });
        game = (await room()).game;
        expect(game.phase).toBe('collect');
        expect(game.results[1]).toEqual({ solved: false, reason: 'timeUp' });
        expect(game.pickAt).toBe(server.clock.now);
        server.clock.now += PICK_MS + 1;
        await clients[1].send('ping', { clientTime: 0 });
        game = (await room()).game;
        expect(game.round).toBe(2);
        expect(game.history[0].picks).toHaveLength(1);
        expect(game.startAt).toBe(server.clock.now + COUNTDOWN_MS);
    });

    it('CPU は予定の時刻に解き、そのことが届く', async () => {
        // 人間は2人必要（CPU は人数合わせ）
        const server = createTestServer(definition);
        const clients = await server.createRoom(['あお', 'みどり']);
        await clients[0].send('addCpu');
        await clients[0].send('start');
        const room = () => server.store.getRoom(clients[0].last('joined').roomCode);
        let game = (await room()).game;
        const next = clients[0].last('state').view.nextEventIn;
        expect(next).toBeGreaterThan(0);
        server.clock.now = game.startAt + next;
        await clients[0].send('ping', { clientTime: 0 });
        game = (await room()).game;
        const solved = game.results.filter(r => r?.solved);
        if (next < game.timeLimit) expect(solved.length).toBe(1);
    });
});

describe('早解きの部屋', () => {
    it('新しい部屋は早解きで、全員が解くと点が入って次のラウンドに進む', async () => {
        const { server, clients, room } = await startRace();
        let game = (await room()).game;
        expect(game.scoring).toBe('speed');
        server.clock.now = game.startAt + 5000;
        await clients[0].send('command', { command: suggest(game, 0) });
        server.clock.now += 1000;
        await clients[1].send('command', { command: suggest((await room()).game, 1) });
        game = (await room()).game;
        expect(game.round).toBe(2);
        expect(game.history[0].points).toEqual([2, 1]);
        expect(game.startAt).toBe(server.clock.now + COUNTDOWN_MS);
        expect(clients[0].last('state').view.players.map(p => p.points)).toEqual([2, 1]);
    });

    it('遊び方の指定がない昔の部屋の設定は、宝石として読む', () => {
        const old = { level: 'normal', difficulty: 3, time: 90000 };
        expect(definition.settings.validate({ difficulty: 4 }, old).scoring).toBe('gems');
        const players = [{ name: 'A' }, { name: 'B' }];
        expect(definition.create({ players, settings: old, random: () => 0.5, now: 0 }).scoring).toBe('gems');
    });
});

describe('解答の送り直し', () => {
    it('同じ解答が2回届いても1回だけ数える', async () => {
        const { server, clients, room } = await startRace();
        let game = (await room()).game;
        server.clock.now = game.startAt + 5000;
        const command = { ...suggest(game, 0), round: game.round };
        await clients[0].send('command', { command });
        server.clock.now += 3000;
        await clients[0].send('command', { command });
        game = (await room()).game;
        expect(game.results[0]).toEqual({ solved: true, t: 5000, time: 5000 });
        expect(clients[0].last('error')).toBeTruthy();
    });

    it('前のラウンドの番号が付いた解答は受け付けない', async () => {
        const { server, clients, room } = await startRace();
        let game = (await room()).game;
        server.clock.now = game.startAt + 5000;
        await clients[0].send('command', { command: { ...suggest(game, 0), round: game.round - 1 } });
        game = (await room()).game;
        expect(game.results[0]).toBeNull();
        expect(clients[0].last('error')).toBeTruthy();
    });
});

describe('観戦（ウボンゴ）', () => {
    it('観戦者には問題もシードも入らないビューが届き、操作は断られる', async () => {
        const { server, clients } = await startRace();
        const watcher = server.connect();
        await watcher.send('join', { roomCode: clients[0].last('joined').roomCode, name: '見る人', spectate: true });
        const view = watcher.last('state').view;
        expect(view.you).toBeNull();
        expect(view.puzzle).toBeNull();
        expect(view.seed).toBeUndefined();
        await watcher.send('command', { command: { type: 'giveUp' } });
        expect(watcher.last('error').code).toBe('spectator');
    });
});
