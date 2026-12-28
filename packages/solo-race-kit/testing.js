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
import { GRACE_MS, COUNTDOWN_MS, logLength, cleanMeasure, createSoloRace } from './src/solo-race.js';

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

    // steps 手までで、まだ終わっていないゲーム（数手で終わるゲームは、終わる前まで戻す）
    function playUnfinished(seed, steps) {
        let game = playLocal(seed, steps);
        for (let n = steps - 1; n > 0 && adapter.measure(game).done; n--) game = playLocal(seed, n);
        return game;
    }

    async function startRace(names = ['あお', 'みどり']) {
        const server = createTestServer(definition);
        const clients = await server.createRoom(names);
        await clients[0].send('start');
        const view = clients[0].last('state').view;
        // 開始前の操作は断られるので、数え終わるところまで時計を進める
        server.clock.now = view.startAt;
        return { server, clients, view };
    }

    const send = (client, type, log) => client.send('command', { command: { type, log } });

    describe('同じ配牌で競う：ゲームの adapter の決まり', () => {
        // 乱数を使わないゲーム（adapter.seedless）は、どのシードでも同じ盤になる
        it(adapter.seedless ? 'どのシードでも同じ盤になる' : '同じシードなら同じ配牌、違うシードなら違う配牌になる', () => {
            const a = adapter.create({ seed: 101, settings: settings() });
            expect(clone(adapter.create({ seed: 101, settings: settings() }))).toEqual(clone(a));
            const other = clone(adapter.create({ seed: 202, settings: settings() }));
            if (adapter.seedless) expect(other).toEqual(clone(a));
            else expect(other).not.toEqual(clone(a));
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

    // 差分送り（adapter.diffLog）のゲームだけ：増えた分（from・add）で送れる
    if (adapter.diffLog) {
        describe('同じ配牌で競う：記録の差分送り', () => {
            const sendDiff = (client, type, from, add) => client.send('command', { command: { type, from, add } });

            it('増えた分だけを送って、サーバーが続きとして受け付ける。重なる分は受け流し、先を飛ばした差分・書き直しは断る', async () => {
                const { server, clients, view } = await startRace();
                const full = adapter.logOf(playLocal(view.deal.seed, 20));
                expect(logLength(full)).toBeGreaterThan(4);
                const middle = Math.floor(logLength(full) / 2);
                const half = adapter.logBoundary?.(full, 0, middle) ?? middle;
                await sendDiff(clients[0], 'progress', 0, full.slice(0, half));
                expect(clients[1].last('state').view.players[0].accepted).toBe(half);
                // 受け付けた長さからの続き
                await sendDiff(clients[0], 'progress', half, full.slice(half));
                const after = clients[1].last('state').view.players[0];
                expect(after.accepted).toBe(logLength(full));
                expect(after.measure).toEqual(cleanMeasure(adapter.measure(adapter.replay({ seed: view.deal.seed, settings: view.deal.settings, log: full }))));
                // 重なる送り直し（ack が遅れたとき）は、重なる分を受け流して同じ結果になる
                const room = await server.store.getRoom(clients.code);
                const errors = clients[0].all('error').length;
                await sendDiff(clients[0], 'progress', 0, full);
                expect(clients[0].all('error').length).toBe(errors);
                expect(clients[1].last('state').view.players[0].accepted).toBe(logLength(full));
                // 受け付けた長さより先からの差分・書き直しは断り、部屋は変わらない
                const version = (await server.store.getRoom(clients.code)).version;
                await sendDiff(clients[0], 'progress', logLength(full) + 5, full.slice(0, 3));
                await sendDiff(clients[0], 'progress', 0, `~${full.slice(1)}`);
                await sendDiff(clients[0], 'progress', -1, full);
                expect(clients[0].all('error').length).toBe(errors + 3);
                expect((await server.store.getRoom(clients.code)).version).toBe(version);
                expect(room).toBeTruthy();
            });

            it('差分で確定（finish）を送れる。確定したあとの差分は断る', async () => {
                const { clients, view } = await startRace();
                const full = adapter.logOf(playLocal(view.deal.seed, 10));
                await sendDiff(clients[0], 'progress', 0, full.slice(0, 2));
                await sendDiff(clients[0], 'finish', 2, full.slice(2));
                expect(clients[0].last('state').view.players[0].finishedAt).not.toBeNull();
                const errors = clients[0].all('error').length;
                await sendDiff(clients[0], 'progress', logLength(full), '');
                expect(clients[0].all('error').length).toBe(errors + 1);
            });

            it('1回に届く差分の大きさには上限（maxMessageLength）がある', () => {
                expect(definition.maxMessageLength).toBeLessThan((adapter.maxLogChars ?? 16000) + 512);
            });
        });
    }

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
            // 点が同じなら、同じ順位でもよい（着陸のように、終わるまで点が付かないゲーム）
            const tie = adapter.measure(better).score === adapter.measure(worse).score;
            expect(tie ? [[1, 1], [1, 2]] : [[1, 2]]).toContainEqual(result.ranks.slice().sort());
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
            const game = playUnfinished(view.deal.seed, 10);
            await send(clients[0], 'progress', adapter.logOf(game));
            server.clock.now = view.endsAt + GRACE_MS + 1;
            await clients[1].send('ping', { clientTime: 0 });
            const end = clients[0].last('state').view;
            expect(end.phase).toBe('end');
            expect(end.players[0].measure).toEqual(cleanMeasure(adapter.measure(game)));
            expect(end.players.every(p => p.finishedAt === view.endsAt - view.startAt)).toBe(true);
        });

        it('始まる前（カウントダウン中）に送った記録は断り、始まってからは受け付ける', async () => {
            const { server, clients, view } = await startRace();
            expect(view.startAt - server.clock.now).toBe(0);
            const log = adapter.logOf(playLocal(view.deal.seed, 3));
            server.clock.now = view.startAt - COUNTDOWN_MS;
            await send(clients[0], 'finish', log);
            expect(clients[0].last('error')).toBeTruthy();
            server.clock.now = view.startAt;
            await send(clients[0], 'finish', log);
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

        it('CPU の予定は、席の間で使い回す覚え書き（cache）があってもなくても同じ', () => {
            const bare = { ...adapter, cpu: { ...adapter.cpu, step: (game, { level, random }) => adapter.cpu.step(game, { level, random }) } };
            const players = [{ name: 'CPU 1', isCPU: true }, { name: 'CPU 2', isCPU: true }];
            const plans = (of, cpuLevel) => createSoloRace({ adapter: of, players, settings: { ...settings(), cpuLevel }, random: createSeededRandom(11), now: 0 }).players.map(p => p.plan);
            for (const level of ['easy', 'strong']) expect(plans(adapter, level)).toEqual(plans(bare, level));
        }, 60000);

        it('対戦中に抜けた人は、その時点の結果で確定し、残った人で終わる', async () => {
            const { server, clients, view } = await startRace(['あお', 'みどり', 'き']);
            const game = playUnfinished(view.deal.seed, 8);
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
