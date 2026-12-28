// オンライン対戦の共通のテスト（ゲームの定義を netplay-kit の部屋の処理に載せ、人が遊ぶ流れをまねる）
// 使い方（ゲームの test/online.test.js）:
//   import { testOnline } from 'test-kit/online.js';
//   import definition from '../server/src/game-definition.js';
//   import { suggest } from '../public/js/cpu-player.js';
//   testOnline({ definition, suggest });
// 手の選び方:
//   suggest(game, seat) … その席が今打てる操作（ヒントと同じ関数）。打てなければ null
//   pick(game, seat)    … suggest の形が違うゲームは、同じ形の関数を渡す
//   どちらもなければ、定義の CPU（cpu.step）にその席の手を選ばせ、記録された操作を端末から送り直す
// ほかの欄:
//   humans        … 部屋に入る人の数（既定 2。足りない分は CPU で埋める。開始に必要な人間の数 minHumans 未満にはしない）
//   leaveContinues … 対戦中に抜けた人の席を CPU が引き継ぐか（既定 true。onPlayerGone で引き継がないゲームは false）
//   maxMoves      … 終局まで打つ手の上限（既定 3000）
// ビューの乱数：各席と観戦者のビューに、シードや乱数の状態（seed・rng・rngState など）が入っていれば落とす
//   シードがあれば、端末で山札・手札の並びや、これから振るダイスの目を計算し直せてしまう
//   隠れた情報も先の乱数もないゲーム（アバロン・コリドールなど）は、定義に perfectInformation: true を書けば調べない
//   名前がたまたま同じゲームの中の値（Wingspan の食べ物の「種子」food.seed など）は、定義の notRandomKeys に
//   その場所の終わりの部分を書いて外す（例：notRandomKeys: ['food.seed']。配列の番号は書かない。外すのはその場所だけ）
import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import { createMovePicker } from './picker.js';
import { checkLeaveRestore, LEAVE_POINTS } from './leave.js';

const TIMEOUT_MS = 120_000;

// シードや乱数の状態らしいキー（seed・rng・rngState・randomState・prng・〜Seed・〜Rng など）
const RANDOM_KEY = /^(seeds?|rngs?|rngState|randomState|prng|.+Seed|.+Rng|.+RngState)$/i;
// 値が入っているか（null・undefined・false は、シードを持っていないとみなす）。数はどんなに小さくても数える（テストのシードは 1 や 2）
const hasValue = (value) => value !== null && value !== undefined && value !== false;

// keys（配列の番号を除いたキーの並び）が、外す場所の終わりの部分（'food.seed' など）と、区切りごとに一致するか
const ignoredPath = (keys, ignore) => ignore.some((suffix) => {
    const parts = suffix.split('.');
    return parts.length <= keys.length && parts.every((part, i) => part === keys[keys.length - parts.length + i]);
});

// ビューの中の、シードや乱数の状態らしいキーの場所（view.options.seed など）
// ignore：外す場所の終わりの部分（定義の notRandomKeys）
export function randomKeysIn(value, at = 'view', found = [], { ignore = [] } = {}, keys = []) {
    if (Array.isArray(value)) value.forEach((item, i) => randomKeysIn(item, `${at}[${i}]`, found, { ignore }, keys));
    else if (value && typeof value === 'object') {
        for (const [key, item] of Object.entries(value)) {
            const path = [...keys, key];
            if (RANDOM_KEY.test(key) && hasValue(item) && !ignoredPath(path, ignore)) found.push(`${at}.${key}`);
            randomKeysIn(item, `${at}.${key}`, found, { ignore }, path);
        }
    }
    return found;
}

export function testOnline({ definition, suggest = null, pick = null, humans = 2, leaveContinues = true, maxMoves = 3000, seed = 1 }) {
    const minPlayers = definition.minPlayers ?? 2;
    const maxPlayers = definition.maxPlayers ?? 4;
    const minHumans = definition.minHumans ?? Math.min(2, maxPlayers); // 開始に必要な人間の数（netplay-kit 1.24.0。CPU は人数合わせ）
    const humanCount = Math.min(Math.max(humans, minHumans), maxPlayers);

    // 席の今の手（打てなければ null）。選び方は picker.js
    const { moveFor } = createMovePicker({ definition, suggest, pick });

    // 部屋を作って人を集め、足りなければ CPU を足して始める
    const startRoom = async (server) => {
        const names = Array.from({ length: humanCount }, (_, i) => `P${i + 1}`);
        const clients = await server.createRoom(names);
        for (let count = humanCount; count < minPlayers; count++) await clients[0].send('addCpu');
        await clients[0].send('start');
        // 早さの競争は、数えている間（startAt まで）の操作を断るので、時計を開始まで進める
        const startAt = (await roomOf(server, clients)).game?.startAt;
        if (startAt > server.clock.now) server.clock.now = startAt;
        return clients;
    };

    const roomOf = (server, clients) => server.store.getRoom(clients.code);

    // seats の人だけで、終局まで（か maxMoves まで）打つ。断られた操作の数を返す
    const playOut = async (server, clients, seats, limit = maxMoves) => {
        let moves = 0;
        let rejected = 0;
        let idle = 0;
        while (moves < limit) {
            const room = await roomOf(server, clients);
            if (room.status !== 'playing') break;
            const seat = seats.find(s => moveFor(room, s));
            if (seat === undefined) {
                if (++idle > 2) break;
                continue;
            }
            idle = 0;
            const client = clients[seat];
            const errors = client.all('error').length;
            await client.send('command', { command: moveFor(room, seat) });
            if (client.all('error').length > errors) {
                rejected++;
                if (rejected > 5) break;
            }
            moves++;
        }
        return { moves, rejected, status: (await roomOf(server, clients)).status };
    };

    describe('オンライン対戦（共通の検査）', () => {
        it('部屋を作り、人数が足りなければ CPU を足して始められ、全員に自分のビューが届く', async () => {
            const server = createTestServer(definition, { seed });
            const clients = await startRoom(server);
            const lobby = clients[0].last('lobby');
            expect(lobby.status).toBe('playing');
            expect(lobby.players.length).toBeGreaterThanOrEqual(minPlayers);
            for (const client of clients) {
                const view = client.last('state')?.view;
                expect(view).toBeTruthy();
                // 送るビューは JSON にしても変わらない（Set・Map・クラスを含まない）
                expect(JSON.parse(JSON.stringify(view))).toEqual(view);
            }
        });

        it.runIf(minHumans >= 2 && definition.allowCpu)('人間1人＋CPU だけでは始められない（オンライン対戦は人間同士。CPU は数合わせ）', async () => {
            const server = createTestServer(definition, { seed });
            const [host] = await server.createRoom(['P1']);
            for (let count = 1; count < minPlayers; count++) await host.send('addCpu');
            await host.send('start');
            expect(host.last('error')?.code).toBe('need_humans');
            expect(host.last('lobby').status).toBe('lobby');
        });

        it('ほかの人の参加のトークンは、誰にも届かない', async () => {
            const server = createTestServer(definition, { seed });
            const clients = await startRoom(server);
            clients.forEach((client, seat) => {
                const others = clients.filter((_, i) => i !== seat).map(other => other.last('joined').token);
                const received = JSON.stringify(client.messages);
                others.forEach(token => expect(received).not.toContain(token));
            });
        });

        it('今打てない人の操作と、サーバーだけが記録する代行（proxy）の操作は断られ、部屋は変わらない', async () => {
            const server = createTestServer(definition, { seed });
            const clients = await startRoom(server);
            const room = await roomOf(server, clients);
            const seats = clients.map((_, seat) => seat);
            const mover = seats.find(seat => moveFor(room, seat));
            expect(mover, '人の席の誰も打てる手がない（suggest・pick を確かめる）').not.toBeUndefined();
            const waiting = seats.find(seat => !moveFor(room, seat));
            if (waiting !== undefined) {
                await clients[waiting].send('command', { command: moveFor(room, mover) });
                expect(clients[waiting].last('error')).toBeTruthy();
            }
            await clients[mover].send('command', { command: { type: 'proxy' } });
            expect(clients[mover].last('error')).toBeTruthy();
            expect((await roomOf(server, clients)).version).toBe(room.version);
        });

        it('人どうしで終局まで遊べ、断られる操作がない', async () => {
            const server = createTestServer(definition, { seed });
            const clients = await startRoom(server);
            const result = await playOut(server, clients, clients.map((_, seat) => seat));
            expect(result.rejected).toBe(0);
            expect(result.status).toBe('ended');
            expect(clients[0].last('lobby').status).toBe('ended');
            // 届いたメッセージは、API Gateway の1メッセージの上限（128KB）に収まる（出来事ごとに全体の状態を付ける型は、すぐ超える）
            const largest = Math.max(...clients.flatMap(client => client.messages.map(message => Buffer.byteLength(JSON.stringify(message)))));
            expect(largest, `届いたメッセージの最大 ${largest} バイトが 128KB を超える`).toBeLessThanOrEqual(128 * 1024);
        }, TIMEOUT_MS);

        // ログを上限で前から捨てるゲームで、mark を配列の長さにすると、上限に届いたあと新しい行が届かなくなる
        it.runIf(Boolean(definition.mark))('ログが上限を超えても、mark より後の新しい行が届く', async () => {
            const server = createTestServer(definition, { seed });
            const clients = await startRoom(server);
            const room = await roomOf(server, clients);
            const game = definition.restore ? definition.restore(structuredClone(room.game), room) : structuredClone(room.game);
            if (typeof game.log !== 'function') return;
            const last = () => (game.logs ?? game.state?.logs ?? []).at(-1);
            for (let i = 0; i < 1500; i++) game.log(`共通の検査 ${i}`);
            const since = definition.mark(game);
            const before = last();
            game.log('共通の検査の新しい行');
            if (last() === before) return; // log() の引数の形が違うゲームは、ここでは調べない
            const view = definition.view(game, 0, { since, room });
            if (Array.isArray(view.logs)) expect(view.logs.length).toBeGreaterThan(0);
        });

        it('接続が切れても、トークンで同じ席に戻り、対戦の続きが届く', async () => {
            const server = createTestServer(definition, { seed });
            const clients = await startRoom(server);
            const last = clients.length - 1;
            const back = await server.reconnect(clients[last]);
            expect(back.last('joined').seat).toBe(last);
            expect(back.last('lobby').status).toBe('playing');
            expect(back.last('state')?.view).toBeTruthy();
        });

        it.runIf(leaveContinues && humanCount >= 2)('対戦中に抜けた人の席は CPU が引き継ぎ、残った人で終局まで進む', async () => {
            const server = createTestServer(definition, { seed });
            const clients = await startRoom(server);
            const leaver = humanCount - 1;
            if (['lose', 'resign'].includes(clients[0].last('lobby').leaveEffect)) {
                // 自分で出たら負けになるゲームは、切断した席を CPU に替える（自分で出たときは scripts/leave-effect.test.mjs で確かめる）
                await clients[leaver].disconnect();
                server.clock.now += clients[0].last('lobby').disconnectGraceMs;
                await clients[0].send('takeoverSeat', { seat: leaver });
                expect(clients[0].last('lobby').players[leaver].left).toBe(true);
            } else await clients[leaver].send('leave');
            const stayers = clients.slice(0, humanCount - 1).map((_, seat) => seat);
            const result = await playOut(server, clients, stayers);
            expect(result.rejected).toBe(0);
            expect(result.status).toBe('ended');
        }, TIMEOUT_MS);

        it.runIf(leaveContinues && humanCount >= 2 && Boolean(definition.onPlayerGone))('途中のいくつかの局面で席を CPU に替えても、保存から復元したビューが変わらない', async () => {
            const server = createTestServer(definition, { seed });
            const clients = await startRoom(server);
            const seats = clients.map((_, seat) => seat);
            let played = 0;
            for (const at of LEAVE_POINTS) {
                const result = await playOut(server, clients, seats, at - played);
                played += result.moves;
                if (result.status !== 'playing') break;
                await checkLeaveRestore({ definition, server, clients, seats });
            }
        }, TIMEOUT_MS);

        it.runIf(definition.perfectInformation !== true)('ビュー（各席・観戦者）に、シードや乱数の状態が入らない', async () => {
            const server = createTestServer(definition, { seed });
            const clients = await startRoom(server);
            await playOut(server, clients, clients.map((_, seat) => seat), 10);
            const ignore = definition.notRandomKeys ?? [];
            expect(Array.isArray(ignore) && ignore.every(key => typeof key === 'string' && key.trim() && !/[[\]]/.test(key)),
                'notRandomKeys は、外す場所の終わりの部分の文字列の配列（例：[\'food.seed\']。配列の番号は書かない）').toBe(true);
            const found = new Set();
            clients.forEach((client, seat) => client.all('state')
                .forEach(message => randomKeysIn(message.view, `席${seat}のビュー`, [], { ignore }).forEach(key => found.add(key))));
            const room = await roomOf(server, clients);
            if (definition.spectatorView && room.game) {
                const game = definition.restore ? definition.restore(structuredClone(room.game), room) : room.game;
                randomKeysIn(definition.spectatorView(game, { since: null, room }), '観戦者のビュー', [], { ignore }).forEach(key => found.add(key));
            }
            expect([...found], 'ビューからシードを外す（隠れた情報も先の乱数もないなら perfectInformation: true。名前が同じだけのゲームの値なら notRandomKeys）').toEqual([]);
        }, TIMEOUT_MS);

        it.runIf(Boolean(definition.spectatorView) && (definition.maxSpectators ?? 0) > 0)('観戦者には、観戦用のビューだけが届く', async () => {
            const server = createTestServer(definition, { seed });
            const clients = await startRoom(server);
            const seats = clients.map((_, seat) => seat);
            await playOut(server, clients, seats, 5);
            const watcher = server.connect();
            await watcher.send('join', { roomCode: clients.code, name: 'みる', spectate: true });
            // 設定によって観戦できないゲーム（canSpectate）が、はじめの設定で断るときは、断られることだけを確かめる
            if (definition.canSpectate?.((await roomOf(server, clients)).settings) === false) {
                expect(watcher.last('error')?.code).toBe('spectate_unavailable');
                expect(watcher.last('joined')).toBeUndefined();
                return;
            }
            expect(watcher.last('joined').seat).toBeNull();

            // 届いた最後のビューが、今の局面の spectatorView と同じ（席のビューなど、ほかのものを送っていない）
            const expectSpectatorView = async () => {
                const room = await server.service.loadRoom(clients.code); // 部屋の定義も読み込む（lobbyState が使う）
                const message = watcher.last('state');
                expect(message?.view).toBeTruthy();
                const stored = structuredClone(room.game);
                const game = definition.restore ? definition.restore(stored, room) : stored;
                const expected = definition.spectatorView(game, { since: message.since, room: server.service.lobbyState(room) });
                expect(message.view).toEqual(JSON.parse(JSON.stringify(expected)));
            };
            await expectSpectatorView();
            await playOut(server, clients, seats, 5);
            await expectSpectatorView();

            // 参加者のトークン（同じ席に戻るための鍵）は、観戦者に届かない
            const received = JSON.stringify(watcher.messages);
            for (const client of clients) expect(received).not.toContain(JSON.stringify(client.last('joined').token));
        }, TIMEOUT_MS);
    });
}
