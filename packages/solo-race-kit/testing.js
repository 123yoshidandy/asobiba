/**
 * 「同じ配牌で競う」オンラインのテストの道具（ゲームの test/ から呼ぶ。test-kit の testOnline と一緒に使う）
 *
 *   import { testOnline } from 'test-kit/online.js';
 *   import { testSoloRace } from 'solo-race-kit/testing.js';
 *   import definition from '../server/src/game-definition.js';
 *   import adapter from '../public/js/race-adapter.js';
 *   testOnline({ definition });
 *   testSoloRace({ definition, adapter });
 *
 * 確かめること：adapter の決まり（同じシードなら同じ配牌・記録の再生で同じ結果・CPU の1手）、全員に同じシードが届く、
 * 記録をサーバーが再生して結果を決める、続きでない記録・再生できない記録・長すぎる記録を断る、確定と順位、時間切れ、CPU、退出
 */

import { describe, it, expect } from 'vitest';
import { createTestServer, createSeededRandom } from 'netplay-kit/server/testing.js';
import { GRACE_MS, COUNTDOWN_MS, logLength, cleanMeasure } from './src/solo-race.js';

const clone = (value) => JSON.parse(JSON.stringify(value));

export function testSoloRace({ definition, adapter }) {
    const settings = () => definition.settings.defaults();

    // CPU の1手で、steps 手まで進めたゲーム
    function playLocal(seed, steps, level = 'normal', random = createSeededRandom(seed + 7)) {
        const game = adapter.create({ seed, settings: settings() });
        for (let i = 0; i < steps; i++) {
            if (adapter.measure(game).done || adapter.cpu.step(game, { level, random }) === false) break;
        }
        return game;
    }

    async function startRace(names = ['あお', 'みどり']) {
        const server = createTestServer(definition);
        const clients = await server.createRoom(names);
        await clients[0].send('start');
        const view = clients[0].last('state').view;
        return { server, clients, view };
    }

    const send = (client, type, log) => client.send('command', { command: { type, log } });

    describe('同じ配牌で競う：ゲームの adapter の決まり', () => {
        it('同じシードなら同じ配牌、違うシードなら違う配牌になる', () => {
            const a = adapter.create({ seed: 101, settings: settings() });
            expect(clone(adapter.create({ seed: 101, settings: settings() }))).toEqual(clone(a));
            expect(clone(adapter.create({ seed: 202, settings: settings() }))).not.toEqual(clone(a));
        });

        it('記録は JSON にでき、再生すると同じ結果になる。CPU の1手で記録がのびる', () => {
            const game = playLocal(303, 40);
            const log = adapter.logOf(game);
            expect(logLength(log)).toBeGreaterThan(0);
            expect(clone(log)).toEqual(log);
            const again = adapter.replay({ seed: 303, settings: settings(), log: clone(log) });
            expect(cleanMeasure(adapter.measure(again))).toEqual(cleanMeasure(adapter.measure(game)));
        });

        it('おかしな記録は再生で投げる（サーバーが断るため）', () => {
            const good = adapter.logOf(playLocal(404, 5));
            const bad = typeof good === 'string' ? `${good}<?>` : [...good, { type: '<img>' }];
            expect(() => adapter.replay({ seed: 404, settings: settings(), log: bad })).toThrow();
        });

        it('結果（measure）は数と真偽値で、score・done・cleared を持つ', () => {
            const measure = adapter.measure(playLocal(505, 10));
            expect(typeof measure.score).toBe('number');
            expect(typeof measure.done).toBe('boolean');
            expect(typeof measure.cleared).toBe('boolean');
            expect(cleanMeasure(measure)).toEqual(measure);
        });
    });

    describe('同じ配牌で競う：オンライン', () => {
        it('全員に同じシードと設定が届き、記録と CPU の予定はビューに入らない', async () => {
            const { clients } = await startRace();
            const [a, b] = clients.map(c => c.last('state').view);
            expect(a.deal).toEqual(b.deal);
            expect(Number.isInteger(a.deal.seed)).toBe(true);
            expect(a.endsAt - a.startAt).toBe(adapter.timeLimitMs(a.deal.settings));
            expect(JSON.stringify(a)).not.toMatch(/"(log|plan|commands)"/);
        });

        it('記録をサーバーが再生して、結果を決める。ほかの人にも届く', async () => {
            const { clients, view } = await startRace();
            const game = playLocal(view.deal.seed, 20);
            await send(clients[0], 'progress', adapter.logOf(game));
            const after = clients[1].last('state').view.players[0];
            expect(after.measure).toEqual(cleanMeasure(adapter.measure(game)));
            expect(after.accepted).toBe(logLength(adapter.logOf(game)));
            // 20手のうちに終わる（行き詰まる・クリアする）ゲームでは、終わった時点でその人は確定する。終わらなければ、まだ確定しない
            if (adapter.measure(game).done) expect(after.finishedAt).not.toBeNull();
            else expect(after.finishedAt).toBeNull();
        });

        it('続きでない記録・再生できない記録・長すぎる記録・知らない操作は断り、部屋は変わらない', async () => {
            const { server, clients, view } = await startRace();
            const long = adapter.logOf(playLocal(view.deal.seed, 20));
            await send(clients[0], 'progress', long);
            const room = await server.store.getRoom(clients.code);
            const short = adapter.logOf(playLocal(view.deal.seed, 5));
            const errors = clients[0].all('error').length;
            await send(clients[0], 'progress', short);
            await send(clients[0], 'progress', typeof long === 'string' ? `${long}<?>` : [...long, { type: '<img>' }]);
            // 部屋の処理の上限（maxMessageLength）を超えるメッセージは、黙って捨てられる
            const huge = typeof long === 'string' ? long + 'x'.repeat(definition.maxMessageLength)
                : [...long, ...Array.from({ length: definition.maxMessageLength }, () => long[0] ?? 0)];
            await send(clients[0], 'progress', huge);
            await clients[0].send('command', { command: { type: 'submit', log: long } });
            expect(clients[0].all('error').length).toBeGreaterThanOrEqual(errors + 3);
            expect((await server.store.getRoom(clients.code)).version).toBe(room.version);
        });

        it('全員が確定したら終わり、順位が出る。記録には席ごとの順位を渡す', async () => {
            const { server, clients, view } = await startRace();
            const better = playLocal(view.deal.seed, 60, 'strong');
            const worse = adapter.create({ seed: view.deal.seed, settings: view.deal.settings });
            server.clock.now = view.startAt + 30000;
            await send(clients[0], 'finish', adapter.logOf(better));
            expect(clients[0].last('state').view.players[0].finishedAt).toBe(30000);
            await send(clients[1], 'finish', adapter.logOf(worse));
            const end = clients[0].last('state').view;
            expect(end.phase).toBe('end');
            expect(clients[0].last('lobby').status).toBe('ended');
            expect(end.ranking.map(r => r.seat)).toHaveLength(2);
            const room = await server.store.getRoom(clients.code);
            const result = definition.result(room.game, room);
            expect(result.ranks.slice().sort()).toEqual([1, 2]);
            if (adapter.measure(better).score > adapter.measure(worse).score) expect(result.ranks).toEqual([1, 2]);
        });

        it('確定したあとの記録は断る', async () => {
            const { clients, view } = await startRace(['あお', 'みどり', 'き']);
            const log = adapter.logOf(playLocal(view.deal.seed, 5));
            await send(clients[0], 'finish', log);
            const errors = clients[0].all('error').length;
            await send(clients[0], 'progress', log);
            expect(clients[0].all('error').length).toBe(errors + 1);
        });

        it('制限時間と猶予を過ぎたら、確定していない人はその時点の結果で終わる', async () => {
            const { server, clients, view } = await startRace();
            const game = playLocal(view.deal.seed, 10);
            await send(clients[0], 'progress', adapter.logOf(game));
            server.clock.now = view.endsAt + GRACE_MS + 1;
            await clients[1].send('ping', { clientTime: 0 });
            const end = clients[0].last('state').view;
            expect(end.phase).toBe('end');
            expect(end.players[0].measure).toEqual(cleanMeasure(adapter.measure(game)));
            expect(end.players.every(p => p.finishedAt === view.endsAt - view.startAt)).toBe(true);
        });

        it('始まる前（カウントダウン中）に送っても、時間は 0 から数える', async () => {
            const { server, clients, view } = await startRace();
            expect(view.startAt - server.clock.now).toBe(COUNTDOWN_MS);
            await send(clients[0], 'finish', adapter.logOf(playLocal(view.deal.seed, 3)));
            expect(clients[0].last('state').view.players[0].finishedAt).toBe(0);
        });

        it('CPU は始めに結果の予定が決まっていて、時間とともに進み、終わると最後の結果になる', async () => {
            const server = createTestServer(definition);
            const clients = await server.createRoom(['あお', 'みどり']); // 人間2人＋CPU（オンライン対戦は人間同士、CPU は数合わせ）
            const [a, b] = clients;
            await a.send('setSettings', { settings: { cpuLevel: 'strong' } });
            await a.send('addCpu');
            await a.send('start');
            const view = a.last('state').view;
            expect(view.players[2].isCPU).toBe(true);
            const room = await server.store.getRoom(clients.code);
            const plan = room.game.players[2].plan;
            expect(plan.length).toBeGreaterThan(0);
            server.clock.now = view.startAt + plan[0].at;
            await send(a, 'progress', adapter.logOf(adapter.create({ seed: view.deal.seed, settings: view.deal.settings })));
            expect(a.last('state').view.players[2].measure).toEqual(plan[0].measure);
            await send(a, 'finish', adapter.logOf(playLocal(view.deal.seed, 5)));
            await send(b, 'finish', adapter.logOf(playLocal(view.deal.seed, 3)));
            const end = a.last('state').view;
            expect(end.phase).toBe('end');
            expect(end.players[2].measure).toEqual(plan[plan.length - 1].measure);
        });

        it('対戦中に抜けた人は、その時点の結果で確定し、残った人で終わる', async () => {
            const { server, clients, view } = await startRace(['あお', 'みどり', 'き']);
            const game = playLocal(view.deal.seed, 8);
            await send(clients[2], 'progress', adapter.logOf(game));
            server.clock.now = view.startAt + 10000;
            await clients[2].send('leave');
            const gone = clients[0].last('state').view.players[2];
            expect(gone.left).toBe(true);
            expect(gone.finishedAt).toBe(10000);
            expect(gone.measure).toEqual(cleanMeasure(adapter.measure(game)));
            const log = adapter.logOf(playLocal(view.deal.seed, 3));
            await send(clients[0], 'finish', log);
            await send(clients[1], 'finish', log);
            expect(clients[0].last('state').view.phase).toBe('end');
        });
    });
}
