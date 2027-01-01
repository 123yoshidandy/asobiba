import { describe, it, expect } from 'vitest';
import { RoomService, ConflictError } from '../server/room-service.js';
import { MemoryStore } from '../server/memory-store.js';
import { createTestServer } from '../server/testing.js';
import turnGame from '../examples/turn-game.js';
import raceGame, { COUNTDOWN_MS } from '../examples/race-game.js';

describe('部屋の作成と参加', () => {
    it('部屋を作ると4桁の部屋番号と席0が返り、自分がホストになる', async () => {
        const server = createTestServer(raceGame);
        const [a] = await server.createRoom(['あお']);
        const joined = a.last('joined');
        expect(joined.roomCode).toMatch(/^\d{4}$/);
        expect(joined.seat).toBe(0);
        expect(joined.token).toBeTruthy();
        const lobby = a.last('lobby');
        expect(lobby.status).toBe('lobby');
        expect(lobby.hostSeat).toBe(0);
        expect(lobby.seat).toBe(0);
        expect(lobby.settings).toEqual({ winsNeeded: 3 });
    });

    it('部屋の状態とビューには部屋の版が付き、操作のたびに増える', async () => {
        const server = createTestServer(raceGame);
        const [a] = await server.createRoom(['A', 'B']);
        await a.send('start');
        const versions = a.messages.filter(m => ['lobby', 'state'].includes(m.type)).map(m => m.version);
        expect(a.all('state').length).toBeGreaterThan(0);
        expect(versions.every(v => typeof v === 'number')).toBe(true);
        expect(versions).toEqual([...versions].sort((x, y) => x - y));
        expect(versions.at(-1)).toBeGreaterThan(versions[0]);
        expect(a.last('joined').version).toBeUndefined();
    });

    it('参加すると全員に参加者が届き、満員なら断られる', async () => {
        const server = createTestServer(raceGame);
        const clients = await server.createRoom(['A', 'B', 'C', 'D']);
        expect(clients[0].last('lobby').players.map(p => p.name)).toEqual(['A', 'B', 'C', 'D']);
        expect(clients[3].last('lobby').seat).toBe(3);

        const e = server.connect();
        await e.send('join', { roomCode: clients.code, name: 'E' });
        expect(e.last('error')).toMatchObject({ message: 'この部屋は満員です', code: 'room_full' });
    });

    it('部屋番号の前後の空白は無視し、ない部屋は room_not_found で断る', async () => {
        const server = createTestServer(raceGame);
        const [, ] = await server.createRoom(['A']);
        const code = server.store.rooms.keys().next().value;
        const b = server.connect();
        await b.send('join', { roomCode: ` ${code} `, name: 'B' });
        expect(b.last('joined').seat).toBe(1);

        const x = server.connect();
        await x.send('join', { roomCode: '99999', name: 'X' });
        expect(x.last('error')).toMatchObject({ message: '部屋が見つかりません', code: 'room_not_found' });
    });

    it('名前に記号が入っても表示が崩れないように、全角にして制御文字を落とす（入り直しても同じ）', async () => {
        const server = createTestServer(raceGame);
        const [a] = await server.createRoom(['a<b>&"\'\n\u0007c']);
        const b = server.connect();
        await b.send('join', { roomCode: server.store.rooms.keys().next().value, name: '<' });
        expect(a.last('lobby').players.map(p => p.name)).toEqual(['a＜b＞＆＂＇c', '＜']);

        const again = server.connect();
        await again.send('join', { roomCode: b.last('joined').roomCode, name: '<', token: b.last('joined').token });
        expect(again.last('joined').seat).toBe(1);
        expect(again.last('lobby').players.map(p => p.name)).toEqual(['a＜b＞＆＂＇c', '＜']);
    });

    it('名前は12文字までで、空なら「プレイヤー」になる', async () => {
        const server = createTestServer(raceGame);
        const [a, b] = await server.createRoom(['  ', 'あいうえおかきくけこさしすせそ']);
        expect(a.last('lobby').players.map(p => p.name)).toEqual(['プレイヤー', 'あいうえおかきくけこさし']);
        expect(b.last('lobby').players[0].id).toBeTruthy();
    });

    it('対戦が始まった部屋には新しく入れない', async () => {
        const server = createTestServer(raceGame);
        const [a] = await server.createRoom(['A', 'B']);
        await a.send('start');
        const c = server.connect();
        await c.send('join', { roomCode: a.last('joined').roomCode, name: 'C' });
        expect(c.last('error').code).toBe('already_started');
    });

    it('すべてのメッセージにサーバーの時刻が付く', async () => {
        const server = createTestServer(raceGame);
        const [a, b] = await server.createRoom(['A', 'B']);
        await a.send('start');
        await b.send('nope');
        [...a.messages, ...b.messages].forEach(message => expect(message.serverNow).toBe(server.clock.now));
    });

    it('知らない操作は断り、共通の操作名はゲームの定義に使えない', async () => {
        const server = createTestServer(raceGame);
        const [a] = await server.createRoom(['A']);
        await a.send('dance');
        expect(a.last('error').message).toBe('不明な操作です');
        // 共通の操作名を使った定義は、最初に解決するときに失敗する（部屋は作れない）
        const bad = new RoomService({ loadGame: () => ({ ...raceGame, actions: { start: () => {} } }), defaultGame: 'race', store: new MemoryStore(), send: async () => {} });
        await expect(bad.handle('c1', { action: 'create', name: 'A' })).rejects.toThrow(/start/);
    });

    it('知らない名前のゲームの定義は覚えず、読めた定義は覚える', async () => {
        const cache = new Map();
        const svc = new RoomService({ loadGame: (name) => (name === 'race' ? raceGame : null), defaultGame: 'race', store: new MemoryStore(), send: async () => {}, definitionCache: cache });
        expect(await svc.definitionOf('nothing')).toBeNull();
        expect(cache.has('nothing')).toBe(false);
        expect(await svc.definitionOf('race')).toBeTruthy();
        expect(cache.has('race')).toBe(true);
    });

    it('部屋に入っていない接続の操作は not_member で断る', async () => {
        const server = createTestServer(raceGame);
        const x = server.connect();
        await x.send('start');
        expect(x.last('error').code).toBe('not_member');
    });
});

describe('部屋の期限', () => {
    const DAY_MS = 24 * 60 * 60 * 1000;

    it('期限を過ぎた部屋は、まだ消えていなくても見つからない扱いにする', async () => {
        const server = createTestServer(raceGame);
        const [a] = await server.createRoom(['A']);
        server.clock.now += 2 * DAY_MS + 1000;
        const b = server.connect();
        await b.send('join', { roomCode: a.last('joined').roomCode, name: 'B' });
        expect(b.last('error').code).toBe('room_not_found');
        await a.send('setSettings', { settings: { winsNeeded: 2 } });
        expect(a.last('error').code).toBe('not_member');
    });

    it('期限を過ぎた部屋と番号がぶつかったら、新しい部屋で上書きする', async () => {
        const server = createTestServer(raceGame);
        const [a] = await server.createRoom(['A']);
        const code = a.last('joined').roomCode;
        server.clock.now += 2 * DAY_MS + 1000;
        server.service.createRoomCode = () => code;
        const [c] = await server.createRoom(['C']);
        expect(c.last('joined').roomCode).toBe(code);
        expect(c.last('lobby').players.map(p => p.name)).toEqual(['C']);
        expect(c.last('error')).toBeUndefined();
    });

    it('期限の前の部屋とぶつかったら、別の番号で作り直す', async () => {
        const server = createTestServer(raceGame);
        const [a] = await server.createRoom(['A']);
        const code = a.last('joined').roomCode;
        const codes = [code, code, '1234'];
        server.service.createRoomCode = () => codes.shift();
        const [c] = await server.createRoom(['C']);
        expect(c.last('joined').roomCode).toBe('1234');
        expect(a.last('lobby').players.map(p => p.name)).toEqual(['A']);
    });
});

describe('ロビーでも受け付ける操作', () => {
    it("when: 'any' の操作は、ゲームがないロビーでも動き、対戦中だけの操作は黙って捨てる", async () => {
        const game = {
            ...raceGame,
            actions: {
                ...raceGame.actions,
                wave: { when: 'any', handle: ({ broadcast, seat }) => broadcast({ type: 'wave', seat }) }
            }
        };
        const server = createTestServer(game);
        const [a, b] = await server.createRoom(['A', 'B']);
        await b.send('wave');
        expect(a.last('wave')).toMatchObject({ seat: 1 });
        await b.send('solved', { round: 1 });
        expect(b.last('error')).toBeUndefined();
    });
});

describe('席とホスト', () => {
    it('ロビーで部屋を作った人が抜けると、次の人が席0になって引き継ぐ', async () => {
        const server = createTestServer(raceGame);
        const [a, b, c] = await server.createRoom(['A', 'B', 'C']);
        await a.send('leave');
        expect(a.last('left')).toBeTruthy();
        expect(b.last('lobby')).toMatchObject({ seat: 0, hostSeat: 0 });
        expect(c.last('lobby').seat).toBe(1);

        await b.send('setSettings', { settings: { winsNeeded: 1 } });
        expect(c.last('lobby').settings.winsNeeded).toBe(1);
        await c.send('setSettings', { settings: { winsNeeded: 2 } });
        expect(c.last('error').code).toBe('not_host');
    });

    it('席が詰まっても、席番号は接続から正しく求まる（接続の記録に席を持たない）', async () => {
        const server = createTestServer(raceGame);
        const [a, b, c] = await server.createRoom(['A', 'B', 'C']);
        await a.send('leave');
        await b.send('start');
        const round = c.last('state').view.round;
        await c.send('solved', { round: round.number });
        expect(b.last('state').view.round.winner).toBe(1);
        expect([...server.store.connections.values()].every(connection => !('seat' in connection))).toBe(true);
    });

    it('対戦中にホストが抜けると「退出」として席が残り、次の人がホストを引き継ぐ', async () => {
        const server = createTestServer(raceGame);
        const [a, b, c] = await server.createRoom(['A', 'B', 'C']);
        await a.send('start');
        await a.send('leave');
        const lobby = b.last('lobby');
        expect(lobby.players[0].left).toBe(true);
        expect(lobby.hostSeat).toBe(1);

        // ホストの役は、対戦中の「部屋に戻る」にも使える。退出した人はそこで外れる
        await c.send('backToLobby');
        expect(c.last('error').code).toBe('not_host');
        await b.send('backToLobby');
        expect(c.last('lobby')).toMatchObject({ status: 'lobby', seat: 1, hostSeat: 0 });
        expect(c.last('lobby').players.map(p => p.name)).toEqual(['B', 'C']);
    });

    it('ホストが切断中なら、接続している次の人がホストになる', async () => {
        const server = createTestServer(raceGame);
        const [a, b] = await server.createRoom(['A', 'B']);
        await a.disconnect();
        expect(b.last('lobby')).toMatchObject({ hostSeat: 1 });
        expect(b.last('lobby').players[0].connected).toBe(false);
    });
});

describe('再接続', () => {
    it('同じトークンで同じ席に戻ると、joined → lobby → state の順に届く', async () => {
        const server = createTestServer(raceGame);
        const [a, b] = await server.createRoom(['A', 'B']);
        await a.send('start');
        const b2 = await server.reconnect(b);
        expect(b2.messages.map(m => m.type)).toEqual(['joined', 'lobby', 'state']);
        expect(b2.last('joined').seat).toBe(1);
        expect(b2.last('state').view.round.number).toBe(1);
        expect(a.last('lobby').players[1].connected).toBe(true);
    });

    it('合う席のない token だけの参加（番号が使い回された別の部屋）は、not_member で断り、席を増やさない', async () => {
        const server = createTestServer(raceGame);
        const [a] = await server.createRoom(['A']);
        const stranger = server.connect();
        await stranger.send('join', { roomCode: a.last('joined').roomCode, token: 'token-of-an-old-room' });
        expect(stranger.last('error').code).toBe('not_member');
        expect(a.last('lobby').players.map(p => p.name)).toEqual(['A']);
        // 名前があれば、token が古くても新しい参加者として入れる
        await stranger.send('join', { roomCode: a.last('joined').roomCode, token: 'token-of-an-old-room', name: 'B' });
        expect(a.last('lobby').players.map(p => p.name)).toEqual(['A', 'B']);
    });

    it('退出した人は、トークンがあっても戻れない', async () => {
        const server = createTestServer(raceGame);
        const [a, b] = await server.createRoom(['A', 'B', 'C']);
        await a.send('start');
        const joined = b.last('joined');
        await b.send('leave');
        const b2 = server.connect();
        await b2.send('join', { roomCode: joined.roomCode, token: joined.token });
        expect(b2.last('error').code).toBe('not_member');
    });
});

describe('接続の生存確認と制限', () => {
    it('ping には pong と端末の時刻を返し、期限のないゲームでは部屋を読まない', async () => {
        const server = createTestServer(raceGame);
        const [a] = await server.createRoom(['A']);
        const reads = server.store.reads;
        await a.send('ping', { clientTime: 123 });
        expect(a.last('pong')).toMatchObject({ clientTime: 123, serverNow: server.clock.now });
        expect(server.store.reads).toBe(reads);
    });

    it('版を添えた ping には、部屋のほうが新しければ今の lobby と state を送り直す', async () => {
        const server = createTestServer(raceGame);
        const [a] = await server.createRoom(['A', 'B']);
        await a.send('start');
        const latest = Math.max(...a.messages.filter(m => ['lobby', 'state'].includes(m.type)).map(m => m.version));
        a.clear();
        await a.send('ping', { clientTime: 1, version: latest });
        expect(a.messages.map(m => m.type)).toEqual(['pong']);
        await a.send('ping', { clientTime: 2, version: latest - 1 });
        expect(a.messages.map(m => m.type)).toEqual(['pong', 'pong', 'lobby', 'state']);
        expect(a.last('lobby')).toMatchObject({ status: 'playing', seat: 0, version: latest });
        expect(a.last('state').version).toBe(latest);
    });

    it('大きすぎる・読めないメッセージは黙って捨てる', async () => {
        const server = createTestServer(raceGame);
        const [a] = await server.createRoom(['A']);
        a.clear();
        await a.sendRaw(JSON.stringify({ action: 'ping', pad: 'x'.repeat(9000) }));
        await a.sendRaw('{');
        await a.sendRaw('[1]');
        expect(a.messages).toEqual([]);
    });

    it('1接続あたりの送信回数が上限を超えたら捨てる（時間がたてば戻る）', async () => {
        const server = createTestServer({ ...raceGame, messagesPerSecond: 1, messagesBurst: 3 });
        const a = server.connect();
        for (let i = 0; i < 5; i++) await a.sendRaw(JSON.stringify({ action: 'ping' }));
        expect(a.all('pong')).toHaveLength(3);
        server.clock.now += 2000;
        await a.sendRaw(JSON.stringify({ action: 'ping' }));
        expect(a.all('pong')).toHaveLength(4);
    });

    it('保存がぶつかったら、読み直してやり直す', async () => {
        const store = new MemoryStore();
        const putRoom = store.putRoom.bind(store);
        let failNext = false;
        store.putRoom = async (room, previous) => {
            if (failNext) {
                failNext = false;
                throw new ConflictError();
            }
            return putRoom(room, previous);
        };
        const server = createTestServer(raceGame, { store });
        const [a] = await server.createRoom(['A', 'B']);
        failNext = true;
        await a.send('setSettings', { settings: { winsNeeded: 2 } });
        expect(a.last('lobby').settings.winsNeeded).toBe(2);
        expect(a.last('error')).toBeUndefined();
    });
});

describe('サンプル③：早解き', () => {
    async function startRace(names = ['A', 'B', 'C'], winsNeeded = 2) {
        const server = createTestServer(raceGame);
        const clients = await server.createRoom(names);
        await clients[0].send('setSettings', { settings: { winsNeeded } });
        await clients[0].send('start');
        return { server, clients };
    }

    it('開始すると全員に同じ問題番号と開始時刻（3秒後）が届く', async () => {
        const { server, clients: [a, b] } = await startRace();
        expect(a.last('lobby').status).toBe('playing');
        const round = a.last('state').view.round;
        expect(round.number).toBe(1);
        expect(round.seed).toBe(b.last('state').view.round.seed);
        expect(round.startAt).toBe(server.clock.now + COUNTDOWN_MS);
        expect(a.last('state').matchId).toBe(1);
    });

    it('勝ち数の検証はゲームが行い、範囲外ならその理由で断る', async () => {
        const server = createTestServer(raceGame);
        const [a] = await server.createRoom(['A']);
        await a.send('setSettings', { settings: { winsNeeded: 6 } });
        expect(a.last('error').message).toBe('勝ち数は1〜5で選んでください');
    });

    it('2番目の通知や前の問題の遅れた通知は、エラーを出さずに捨てる', async () => {
        const { server, clients: [a, b, c] } = await startRace();
        server.clock.now += COUNTDOWN_MS + 1234;
        await b.send('solved', { round: 1 });
        const writes = server.store.writes;
        await c.send('solved', { round: 1 });
        await b.send('solved', { round: 1 });
        expect(server.store.writes).toBe(writes);
        expect(c.last('error')).toBeUndefined();
        const view = a.last('state').view;
        expect(view.round).toMatchObject({ winner: 1, winnerTime: 1234 });
        expect(view.wins).toEqual([0, 1, 0]);

        await a.send('nextRound', { round: 1 });
        await c.send('nextRound', { round: 1 });
        expect(a.last('state').view.round.number).toBe(2);
    });

    it('まだ解いている人が全員切断したら、勝者なしで問題を終え、切断も全員に届く', async () => {
        const { clients: [a, b, c] } = await startRace();
        await a.send('surrender', { round: 1 });
        await b.disconnect();
        expect(a.last('lobby').players[1].connected).toBe(false);
        expect(a.last('state').view.phase).toBe('playing');
        await c.disconnect();
        expect(a.last('state').view.phase).toBe('roundEnd');
    });

    it('勝ち数に届いたら対戦が終わり、誰でも部屋に戻れる', async () => {
        const { clients: [a, b, c] } = await startRace();
        await c.send('solved', { round: 1 });
        await a.send('nextRound', { round: 1 });
        await c.send('solved', { round: 2 });
        expect(a.last('lobby').status).toBe('ended');
        await b.send('backToLobby');
        expect(a.last('lobby').status).toBe('lobby');
    });

    it('対戦が終わるときは、最後のビューを先に、部屋の状態（ended）をあとに送る。開始のときは部屋の状態が先', async () => {
        const { clients: [a, b] } = await startRace(['A', 'B'], 1);
        const types = (client) => client.messages.map(m => m.type === 'lobby' ? `lobby:${m.status}` : m.type);
        expect(types(a).slice(-2)).toEqual(['lobby:playing', 'state']);
        a.clear();
        b.clear();
        await b.send('solved', { round: 1 });
        expect(types(a)).toEqual(['state', 'lobby:ended']);
        expect(types(b)).toEqual(['state', 'lobby:ended']);
        expect(a.last('state').view.round.winner).toBe(1);
    });

    it('対戦後はホストが「開始」で再戦できる', async () => {
        const { clients: [a, b] } = await startRace(['A', 'B'], 1);
        await b.send('solved', { round: 1 });
        expect(a.last('lobby').status).toBe('ended');
        await a.send('start');
        expect(b.last('lobby')).toMatchObject({ status: 'playing', matchId: 2 });
        expect(b.last('state').view.wins).toEqual([0, 0]);
    });

    it('対戦が終わったら、ホストは設定を変えてから再戦できる', async () => {
        const { clients: [a, b, c] } = await startRace();
        await c.send('solved', { round: 1 });
        await a.send('nextRound', { round: 1 });
        await c.send('solved', { round: 2 });
        expect(a.last('lobby').status).toBe('ended');

        // ホスト以外は変えられない
        await b.send('setSettings', { settings: { winsNeeded: 1 } });
        expect(b.last('error').code).toBe('not_host');

        // ホストは変えられる（全員に届く）。次の対戦は新しい勝ち数で始まる
        await a.send('setSettings', { settings: { winsNeeded: 1 } });
        expect(a.last('lobby').settings.winsNeeded).toBe(1);
        expect(b.last('lobby').settings.winsNeeded).toBe(1);
        expect(a.last('error')).toBeUndefined();
        await a.send('start');
        expect(b.last('lobby')).toMatchObject({ status: 'playing', matchId: 2 });
        await b.send('solved', { round: 1 });
        expect(a.last('lobby').status).toBe('ended');
    });

    it('対戦が終わったら、ホストは CPU を足したり外したりできる', async () => {
        const server = createTestServer({ ...raceGame, allowCpu: true });
        const [a, b] = await server.createRoom(['A', 'B']);
        await a.send('setSettings', { settings: { winsNeeded: 1 } });
        await a.send('start');
        await b.send('solved', { round: 1 });
        expect(a.last('lobby').status).toBe('ended');

        await a.send('addCpu');
        expect(a.last('lobby').players.map(p => p.name)).toEqual(['A', 'B', 'CPU1']);
        expect(a.last('lobby').players[2].isCPU).toBe(true);
        await a.send('removeCpu', { seat: 2 });
        expect(a.last('lobby').players.map(p => p.name)).toEqual(['A', 'B']);

        // 足した CPU と一緒に再戦できる
        await a.send('addCpu');
        await a.send('start');
        expect(b.last('lobby')).toMatchObject({ status: 'playing', matchId: 2 });
        expect(b.last('lobby').players.map(p => p.name)).toEqual(['A', 'B', 'CPU1']);
    });

    it('対戦後に CPU を外すと、終わった対戦の局面は閉じて部屋に戻る（席が詰まっても別の席のビューにならない）', async () => {
        const server = createTestServer({ ...raceGame, allowCpu: true });
        const [a, b] = await server.createRoom(['A', 'B']);
        await a.send('setSettings', { settings: { winsNeeded: 1 } });
        await a.send('addCpu');
        await a.send('start');
        await b.send('solved', { round: 1 });
        expect(a.last('lobby').status).toBe('ended');
        await a.send('removeCpu', { seat: 2 });
        expect(a.last('lobby')).toMatchObject({ status: 'lobby' });
        expect(a.last('lobby').players.map(p => p.name)).toEqual(['A', 'B']);
    });

    it('対戦中は、設定も CPU も変えられない', async () => {
        const server = createTestServer({ ...raceGame, allowCpu: true });
        const [a] = await server.createRoom(['A', 'B']);
        await a.send('start');
        await a.send('setSettings', { settings: { winsNeeded: 2 } });
        expect(a.last('error')).toMatchObject({ message: '対戦中は変更できません', code: 'already_started' });
        await a.send('addCpu');
        expect(a.last('error')).toMatchObject({ message: '対戦中は変更できません', code: 'already_started' });
        await a.send('removeCpu', { seat: 1 });
        expect(a.last('error')).toMatchObject({ message: '対戦中は変更できません', code: 'already_started' });
    });
});

describe('公開の部屋', () => {
    it('部屋はすべて公開で一覧に載り、token は載らない', async () => {
        const server = createTestServer(raceGame);
        const host = server.connect();
        await host.send('create', { name: 'あお' });
        expect(host.last('lobby').public).toBe(true);

        const guest = server.connect();
        await guest.send('listRooms');
        const { rooms } = guest.last('rooms');
        expect(rooms).toEqual([{
            roomCode: host.last('joined').roomCode, hostName: 'あお', players: 1, maxPlayers: 4,
            settings: { winsNeeded: 3 }, createdAt: server.clock.now
        }]);
        expect(JSON.stringify(rooms)).not.toContain('token');

        await guest.send('join', { roomCode: rooms[0].roomCode, name: 'みどり' });
        expect(guest.last('joined').seat).toBe(1);
    });

    it('始まった部屋・満員の部屋・だれもつながっていない部屋・期限を過ぎた部屋は載らない', async () => {
        const server = createTestServer(raceGame);
        const list = async () => {
            const viewer = server.connect();
            await viewer.send('listRooms');
            return viewer.last('rooms').rooms.map(room => room.hostName);
        };
        const open = async (names) => {
            const [host, ...others] = [server.connect(), ...names.slice(1).map(() => server.connect())];
            await host.send('create', { name: names[0], public: true });
            for (const [i, client] of others.entries()) {
                await client.send('join', { roomCode: host.last('joined').roomCode, name: names[i + 1] });
            }
            return [host, ...others];
        };
        const [started] = await open(['始まった', 'B']);
        await started.send('start');
        await open(['満員', 'B', 'C', 'D']);
        const [gone] = await open(['いない']);
        await gone.disconnect();
        server.clock.now += 1000;
        await open(['あたらしい']);
        expect(await list()).toEqual(['あたらしい']);

        server.clock.now += 2 * 24 * 60 * 60 * 1000 + 1000;
        expect(await list()).toEqual([]);
    });

    it('古い画面が public: false で作っても、公開の部屋になる', async () => {
        const server = createTestServer(raceGame);
        const host = server.connect();
        await host.send('create', { name: 'ふるい', public: false });
        expect(host.last('lobby').public).toBe(true);
        const viewer = server.connect();
        await viewer.send('listRooms');
        expect(viewer.last('rooms').rooms.map(room => room.hostName)).toEqual(['ふるい']);
    });

    it('一覧は新しく作られた順に並ぶ', async () => {
        const server = createTestServer(raceGame);
        for (const name of ['1つめ', '2つめ', '3つめ']) {
            await server.connect().send('create', { name, public: true });
            server.clock.now += 1000;
        }
        const viewer = server.connect();
        await viewer.send('listRooms');
        expect(viewer.last('rooms').rooms.map(room => room.hostName)).toEqual(['3つめ', '2つめ', '1つめ']);
    });
});

describe('移行前の部屋（キーにゲームの名前が付いた形）', () => {
    // 移行前の形で保存された部屋を、保存先に直接置く（gameName はなく、キーは「ゲーム#部屋番号」）
    const seedLegacyRoom = (store, { game = 'race', code = '1234' } = {}) => {
        store.rooms.set(`${game}#${code}`, {
            code, version: 3, isPublic: true, createdAt: 900_000, status: 'lobby', matchId: 0,
            settings: { winsNeeded: 3 }, spectators: [], game: null, carry: null,
            players: [{ id: 'p1', name: 'あお', isCPU: false, token: 'token-1', connectionId: null }],
            expiresAt: 1000 + 2 * 24 * 3600
        });
        return code;
    };
    const service = (store, inbox) => new RoomService({
        loadGame: (name) => (name === 'race' ? raceGame : null),
        store,
        send: async (connectionId, message) => inbox.push({ connectionId, message }),
        now: () => 1_000_000
    });

    it('同じゲームの接続からは入れて、保存のときに今のキーへ移る', async () => {
        const store = new MemoryStore();
        const code = seedLegacyRoom(store);
        const inbox = [];
        await service(store, inbox).handle('c1', { action: 'join', roomCode: code, name: 'みどり' }, { game: 'race' });

        expect(inbox.find(entry => entry.message.type === 'joined')?.message.roomCode).toBe(code);
        const moved = store.rooms.get(code);
        expect(moved.gameName).toBe('race');
        expect(moved.players.map(player => player.name)).toEqual(['あお', 'みどり']);
        expect(moved.version).toBe(4); // 読み込んだ版（3）の続きから増える
    });

    it('ほかのゲームの接続からは、移行前の部屋にも入れない', async () => {
        const store = new MemoryStore();
        const code = seedLegacyRoom(store);
        const inbox = [];
        await service(store, inbox).handle('c1', { action: 'join', roomCode: code, name: 'みどり' }, { game: 'go' });

        expect(inbox.find(entry => entry.message.type === 'error')?.message.code).toBe('room_not_found');
        expect(store.rooms.has(code)).toBe(false); // 移ってもいない
    });

    it('移行前の部屋にいた人は、token で戻れる（切断の片付けも移行前の部屋に届く）', async () => {
        const store = new MemoryStore();
        const code = seedLegacyRoom(store);
        const inbox = [];
        const svc = service(store, inbox);
        await svc.handle('c9', { action: 'join', roomCode: code, token: 'token-1' }, { game: 'race' });
        expect(inbox.find(entry => entry.message.type === 'joined')?.message.seat).toBe(0);
        await svc.disconnect('c9', { game: 'race' });
        expect(store.rooms.get(code).players[0].connectionId).toBeNull();
    });
});

describe('ゲームの変更（setGame）', () => {
    // 2〜4人、CPU可、観戦可。設定は level
    const gameA = {
        minPlayers: 2, maxPlayers: 4, allowCpu: true, maxSpectators: 2,
        settings: { defaults: () => ({ level: 1 }) },
        create: () => ({ winner: null }),
        view: (game) => game,
        actions: { win: ({ game, seat }) => { game.winner = seat; } },
        isOver: (game) => game.winner !== null
    };
    // 2人専用、CPU不可、観戦不可。設定は mode
    const gameB = {
        minPlayers: 2, maxPlayers: 2,
        settings: { defaults: () => ({ mode: 'x' }) },
        create: () => ({ winner: null }),
        view: (game) => game,
        actions: { win: ({ game, seat }) => { game.winner = seat; } },
        isOver: (game) => game.winner !== null
    };
    // 3〜4人
    const gameC = {
        minPlayers: 3, maxPlayers: 4,
        settings: { defaults: () => ({}) },
        create: () => ({ winner: null }),
        view: (game) => game,
        actions: { win: ({ game, seat }) => { game.winner = seat; } },
        isOver: (game) => game.winner !== null
    };
    const games = { 'game-a': gameA, 'game-b': gameB, 'game-c': gameC };
    const makeServer = () => createTestServer(gameA, { gameName: 'game-a', loadGame: (name) => games[name] ?? null });

    it('ホストがロビーで別のゲームに変えられる（設定は新しいゲームの既定、対戦番号が増える）', async () => {
        const server = makeServer();
        const [a] = await server.createRoom(['あお', 'みどり']);
        expect(a.last('lobby').game).toBe('game-a');
        expect(a.last('lobby').settings).toEqual({ level: 1 });

        await a.send('setGame', { game: 'game-b' });
        const lobby = a.last('lobby');
        expect(lobby.game).toBe('game-b');
        expect(lobby.status).toBe('lobby');
        expect(lobby.settings).toEqual({ mode: 'x' });
        expect(lobby.matchId).toBe(1);
        expect(lobby.players.map(player => player.ready)).toEqual([false, false]);
        expect(server.store.rooms.get(lobby.roomCode).gameName).toBe('game-b');
    });

    it('ホスト以外は変えられず、観戦者も変えられない', async () => {
        const server = makeServer();
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await b.send('setGame', { game: 'game-b' });
        expect(b.last('error')).toMatchObject({ code: 'not_host' });
        expect(a.last('lobby').game).toBe('game-a');

        const spec = server.connect();
        await spec.send('join', { roomCode: a.last('joined').roomCode, name: '見物', spectate: true });
        await spec.send('setGame', { game: 'game-b' });
        expect(spec.last('error')).toMatchObject({ code: 'spectator' });
    });

    it('対戦中は変えられない', async () => {
        const server = makeServer();
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        await a.send('setGame', { game: 'game-b' });
        expect(a.last('error')).toMatchObject({ code: 'already_started' });
        expect(a.last('lobby').game).toBe('game-a');
    });

    it('対戦後でも変えられ、対戦の状態は捨ててロビーに戻る', async () => {
        const server = makeServer();
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        await a.send('win');
        expect(a.last('lobby').status).toBe('ended');
        expect(server.store.rooms.get(a.last('joined').roomCode).game).not.toBeNull();

        await a.send('setGame', { game: 'game-b' });
        const lobby = a.last('lobby');
        expect(lobby.game).toBe('game-b');
        expect(lobby.status).toBe('lobby');
        expect(lobby.matchId).toBe(2);
        expect(server.store.rooms.get(lobby.roomCode).game).toBeNull();
        expect(server.store.rooms.get(lobby.roomCode).carry).toBeNull();
    });

    it('知らないゲーム名は断られ、同じゲームへの変更は何もしない', async () => {
        const server = makeServer();
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('setGame', { game: 'nope' });
        expect(a.last('error')).toMatchObject({ code: 'unknown_game' });

        const before = server.store.rooms.get(a.last('joined').roomCode).version;
        const errorsBefore = a.all('error').length;
        await a.send('setGame', { game: 'game-a' });
        expect(a.all('error')).toHaveLength(errorsBefore); // 新しいエラーも送られない
        expect(server.store.rooms.get(a.last('joined').roomCode).version).toBe(before);
    });

    it('人数が合わないゲームには変えられない', async () => {
        const server = makeServer();
        const [a] = await server.createRoom(['あお', 'みどり', 'き']);
        await a.send('setGame', { game: 'game-b' }); // 2人専用に3人では変えられない
        expect(a.last('error')).toMatchObject({ code: 'player_count_mismatch' });
        expect(a.last('lobby').game).toBe('game-a');

        const solo = makeServer();
        const [one] = await solo.createRoom(['ひとり']);
        await one.send('setGame', { game: 'game-c' }); // 3人以上が必要なのに1人では変えられない
        expect(one.last('error')).toMatchObject({ code: 'player_count_mismatch' });
    });

    it('観戦者がいるとき、観戦できないゲームには変えられない（観戦者が抜ければ変えられる）', async () => {
        const server = makeServer();
        const [a] = await server.createRoom(['あお', 'みどり']);
        const code = a.last('joined').roomCode;
        const spec = server.connect();
        await spec.send('join', { roomCode: code, name: '見物', spectate: true });
        expect(spec.last('joined').spectator).toBe(true);

        await a.send('setGame', { game: 'game-b' });
        expect(a.last('error')).toMatchObject({ code: 'spectate_unavailable' });

        await spec.send('leave');
        await a.send('setGame', { game: 'game-b' });
        expect(a.last('lobby').game).toBe('game-b');
    });

    it('CPU を使えないゲームに変えると CPU が外れる', async () => {
        const server = makeServer();
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        expect(a.last('lobby').players.map(player => player.name)).toEqual(['あお', 'みどり', 'CPU1']);

        await a.send('setGame', { game: 'game-b' });
        expect(a.last('lobby').game).toBe('game-b');
        expect(a.last('lobby').players.map(player => player.name)).toEqual(['あお', 'みどり']);
    });
});

describe('切断したまま戻らない席を、残った人が CPU に替える（takeoverSeat）', () => {
    const GRACE = 30_000;
    // 抜けた席を知らせる onPlayerGone の呼ばれ方を記録するゲーム（引き継ぎは turn-game のもの）
    const watchedGame = (calls, extra = {}) => ({
        ...turnGame,
        onPlayerGone(ctx, info) {
            calls.push(info);
            return turnGame.onPlayerGone(ctx, info);
        },
        ...extra
    });
    const setup = async (extra) => {
        const calls = [];
        const server = createTestServer(watchedGame(calls, extra));
        const [a, b, c] = await server.createRoom(['A', 'B', 'C']);
        await a.send('start');
        calls.length = 0;
        return { server, a, b, c, calls };
    };

    it('切断した席に時刻（disconnectedAt）が残り、全員の lobby に猶予と一緒に載る。戻ると消える', async () => {
        const { server, a, b, c } = await setup();
        server.clock.now += 1234;
        await c.disconnect();
        const lobby = a.last('lobby');
        expect(lobby.disconnectGraceMs).toBe(GRACE);
        expect(lobby.takeoverable).toEqual([]);
        expect(lobby.players[2]).toMatchObject({ connected: false, disconnectedAt: server.clock.now });
        expect(lobby.players[0].disconnectedAt).toBeUndefined();
        expect(b.last('lobby').players[2].disconnectedAt).toBe(server.clock.now);

        const c2 = server.connect();
        await c2.send('join', { roomCode: a.last('joined').roomCode, token: c.last('joined').token });
        expect(a.last('lobby').players[2].disconnectedAt).toBeUndefined();
        expect(a.last('lobby').players[2].connected).toBe(true);
    });

    it('猶予の前は takeover_too_early で断り、onPlayerGone は呼ばない（切断の知らせ disconnected だけ）', async () => {
        const { server, a, c, calls } = await setup();
        await c.disconnect();
        server.clock.now += GRACE - 1;
        await a.send('takeoverSeat', { seat: 2 });
        expect(a.last('error').code).toBe('takeover_too_early');
        expect(calls.map(call => call.reason)).toEqual(['disconnected']);
        expect(a.last('lobby').players[2].left).toBe(false);
    });

    it('猶予がたつと、残った人の誰でも替えられる。onPlayerGone が reason: left で呼ばれ、CPU が引き継ぎ、lobby は抜けた席になる（引き継ぎはゲーム側の onPlayerGone）', async () => {
        const { server, a, b, c, calls } = await setup();
        await c.disconnect();
        server.clock.now += GRACE;
        await b.send('takeoverSeat', { seat: 2 });
        expect(b.last('error')).toBeUndefined();
        expect(calls.at(-1)).toEqual({ seat: 2, reason: 'left', takeover: true });
        const lobby = a.last('lobby');
        expect(lobby.players[2]).toMatchObject({ left: true });
        expect(lobby.players[2].disconnectedAt).toBeUndefined();
        expect(lobby.takeoverable).toEqual([]);
    });

    it('猶予を過ぎた席は、lobby の takeoverable に載る（猶予は定義の disconnectGraceMs で変えられる）', async () => {
        const { server, a, c } = await setup({ disconnectGraceMs: 5000 });
        await c.disconnect();
        expect(a.last('lobby').disconnectGraceMs).toBe(5000);
        server.clock.now += 5000;
        await a.send('ping', { version: 0 }); // 端末の版が古ければ、今の lobby が送り直される
        expect(a.last('lobby').takeoverable).toEqual([2]);
    });

    it('つながっている席・戻った席・すでに替わった席・CPU・範囲外は断る', async () => {
        const { server, a, b, c } = await setup();
        await a.send('takeoverSeat', { seat: 1 });
        expect(a.last('error').code).toBe('takeover_connected');

        await c.disconnect();
        server.clock.now += GRACE;
        const c2 = server.connect();
        await c2.send('join', { roomCode: a.last('joined').roomCode, token: c.last('joined').token });
        await a.send('takeoverSeat', { seat: 2 });
        expect(a.last('error').code).toBe('takeover_connected');

        await c2.disconnect();
        server.clock.now += GRACE;
        a.clear();
        await a.send('takeoverSeat', { seat: 2 });
        expect(a.last('error')).toBeUndefined();
        await b.send('takeoverSeat', { seat: 2 });
        expect(b.last('error').code).toBe('takeover_done');

        await b.send('takeoverSeat', { seat: 9 });
        expect(b.last('error').code).toBe('takeover_invalid');
        await b.send('takeoverSeat', {});
        expect(b.last('error').code).toBe('takeover_invalid');
    });

    it('切断の時刻が分からない席・ロビー・観戦者・猶予なし（Infinity）のゲームでは替えられない', async () => {
        const lobbyServer = createTestServer(watchedGame([]));
        const [x, y] = await lobbyServer.createRoom(['X', 'Y']);
        await y.disconnect();
        lobbyServer.clock.now += GRACE;
        await x.send('takeoverSeat', { seat: 1 });
        expect(x.last('error').code).toBe('takeover_invalid');

        const { server, a, c } = await setup({ disconnectGraceMs: Infinity });
        await c.disconnect();
        server.clock.now += 10 * GRACE;
        expect(a.last('lobby').disconnectGraceMs).toBeNull();
        await a.send('takeoverSeat', { seat: 2 });
        expect(a.last('error').code).toBe('takeover_too_early');

        const watched = await setup();
        const watcher = watched.server.connect();
        await watcher.send('join', { roomCode: watched.a.last('joined').roomCode, spectate: true, name: '見' });
        await watched.c.disconnect();
        watched.server.clock.now += GRACE;
        await watcher.send('takeoverSeat', { seat: 2 });
        expect(watcher.last('error').code).toBe('spectator');
    });
});

describe('1つの接続で複数の部屋に入る（A-02）', () => {
    it('別の部屋を作ると、前の部屋の席は片付き、前の部屋の人に知らされる', async () => {
        const server = createTestServer(raceGame);
        const [a, b] = await server.createRoom(['A', 'B']);
        const oldCode = a.last('joined').roomCode;
        b.clear();
        await a.send('create', { name: 'A' });
        const newCode = a.last('joined').roomCode;
        expect(newCode).not.toBe(oldCode);
        expect(a.all('left')).toHaveLength(0); // 新しい部屋の joined を打ち消す left は送らない
        const oldRoom = server.store.rooms.get(oldCode);
        expect(oldRoom.players.map(p => p.name)).toEqual(['B']);
        expect(oldRoom.players.some(p => p.connectionId === a.id)).toBe(false);
        expect(b.last('lobby').players.map(p => p.name)).toEqual(['B']);
        expect(server.store.rooms.get(newCode).players.map(p => p.connectionId)).toEqual([a.id]);
    });

    it('別の部屋に join しても、前の部屋の席は残らない', async () => {
        const server = createTestServer(raceGame);
        const [a] = await server.createRoom(['A']);
        const [b] = await server.createRoom(['B']);
        const codeA = a.last('joined').roomCode;
        const codeB = b.last('joined').roomCode;
        await a.send('join', { roomCode: codeB, name: 'A' });
        expect(a.last('joined').roomCode).toBe(codeB);
        expect(server.store.rooms.get(codeA).players).toEqual([]);
        expect(server.store.rooms.get(codeB).players.map(p => p.name)).toEqual(['B', 'A']);
    });

    it('同じ部屋に token なしでもう一度 join すると already_in_room で断り、席は増えない', async () => {
        const server = createTestServer(raceGame);
        const [a] = await server.createRoom(['A']);
        const code = a.last('joined').roomCode;
        await a.send('join', { roomCode: code, name: 'A2' });
        expect(a.last('error')).toMatchObject({ code: 'already_in_room' });
        expect(server.store.rooms.get(code).players).toHaveLength(1);
    });

    it('token つきの再 join（再接続）は、これまでどおり同じ席に戻る', async () => {
        const server = createTestServer(raceGame);
        const [a] = await server.createRoom(['A']);
        const { roomCode, token } = a.last('joined');
        await a.send('join', { roomCode, token });
        expect(a.last('joined')).toMatchObject({ roomCode, seat: 0 });
        expect(server.store.rooms.get(roomCode).players).toHaveLength(1);
    });
});

describe('切断の片付けの取りこぼし（A-12）', () => {
    it('保存のぶつかりでやり直しを使い切ったら、ログを1行残す', async () => {
        const server = createTestServer(raceGame);
        const [a, b] = await server.createRoom(['A', 'B']);
        const putRoom = server.store.putRoom.bind(server.store);
        server.store.putRoom = async () => { throw new ConflictError(); };
        const lines = [];
        const original = console.log;
        console.log = (line) => lines.push(line);
        try {
            await b.disconnect();
        } finally {
            console.log = original;
            server.store.putRoom = putRoom;
        }
        expect(lines.map(line => JSON.parse(line).event)).toContain('disconnect_conflict');
        expect(a.id).toBeTruthy();
    });

    it('送信が 410 で失敗した接続は、操作のあとで切断と同じ片付けをする', async () => {
        const store = new MemoryStore();
        const gone = new Set();
        const inbox = [];
        let n = 0;
        const svc = new RoomService({
            loadGame: () => raceGame, defaultGame: 'race', store,
            send: async (id, message) => {
                if (gone.has(id)) throw Object.assign(new Error('gone'), { name: 'GoneException', $metadata: { httpStatusCode: 410 } });
                inbox.push({ id, message });
            },
            createToken: () => `t${++n}`
        });
        await svc.handle('ca', { action: 'create', name: 'A' });
        const code = inbox.find(e => e.message.type === 'joined').message.roomCode;
        await svc.handle('cb', { action: 'join', roomCode: code, name: 'B' });
        gone.add('cb'); // $disconnect が届かないまま、B の接続だけ消えた
        await svc.handle('ca', { action: 'setSettings', settings: { winsNeeded: 2 } });
        const players = store.rooms.get(code).players;
        expect(players.find(p => p.name === 'A').connectionId).toBe('ca');
        expect(players.find(p => p.name === 'B').connectionId).toBeNull();
    });
});

describe('誰もいない部屋で番号をふさがない・create の回数の上限（A2-01）', () => {
    const TTL = 2 * 24 * 60 * 60;
    const secondsLeft = (server, code) => server.store.rooms.get(code).expiresAt - Math.floor(server.clock.now / 1000);

    it('1つの接続が create をくり返しても、前の空の部屋は1分で番号を使い回せる', async () => {
        const server = createTestServer(raceGame);
        const [a] = await server.createRoom(['A']);
        const first = a.last('joined').roomCode;
        expect(secondsLeft(server, first)).toBe(TTL);
        await a.send('create', { name: 'A' });
        expect(server.store.rooms.get(first).players).toEqual([]);
        expect(secondsLeft(server, first)).toBe(60);
        // 新しい部屋のほうは今までどおり
        expect(secondsLeft(server, a.last('joined').roomCode)).toBe(TTL);
        // 1分後には、同じ番号で別の部屋を作れる（期限切れとして読まれない）
        server.clock.now += 61_000;
        const room = await server.service.loadRoom(first, 'test');
        expect(room).toBeNull();
    });

    it('同じ接続の create は1分に5回まで。超えたら create_limit で断り、時間が経てば作れる', async () => {
        const server = createTestServer(raceGame);
        const a = server.connect();
        for (let i = 0; i < 5; i++) await a.send('create', { name: 'A' });
        expect(a.all('joined')).toHaveLength(5);
        await a.send('create', { name: 'A' });
        expect(a.last('error').code).toBe('create_limit');
        expect(a.all('joined')).toHaveLength(5);
        server.clock.now += 61_000;
        await a.send('create', { name: 'A' });
        expect(a.all('joined')).toHaveLength(6);
    });

    it('ロビーで全員が切断しただけの部屋は10分、対戦中の部屋は今までどおり2日残る（戻れる）', async () => {
        const server = createTestServer(turnGame);
        const [a, b] = await server.createRoom(['A', 'B']);
        const lobbyCode = a.last('joined').roomCode;
        await a.disconnect();
        await b.disconnect();
        expect(secondsLeft(server, lobbyCode)).toBe(600);
        // 戻れる（10分以内）
        const a2 = server.connect();
        await a2.send('join', { roomCode: lobbyCode, token: a.last('joined').token });
        expect(a2.last('joined').roomCode).toBe(lobbyCode);
        expect(secondsLeft(server, lobbyCode)).toBe(TTL);

        const [c, d, e] = await server.createRoom(['C', 'D', 'E']);
        const playCode = c.last('joined').roomCode;
        await c.send('start');
        await c.disconnect();
        await d.disconnect();
        await e.disconnect();
        expect(server.store.rooms.get(playCode).status).toBe('playing');
        expect(secondsLeft(server, playCode)).toBe(TTL);
    });
});

describe('CPU に替えられた席の token で戻ると seat_taken（A2-02）', () => {
    it('退出済みの席の token だけの join は seat_taken、知らない token は not_member', async () => {
        const server = createTestServer({ ...turnGame, disconnectGraceMs: 0 });
        const [a, b, c] = await server.createRoom(['A', 'B', 'C']);
        const code = a.last('joined').roomCode;
        await a.send('start');
        await c.disconnect();
        await a.send('takeoverSeat', { seat: 2 });
        const c2 = server.connect();
        await c2.send('join', { roomCode: code, token: c.last('joined').token });
        expect(c2.last('error').code).toBe('seat_taken');
        await c2.send('join', { roomCode: code, token: 'unknown' });
        expect(c2.last('error').code).toBe('not_member');
        expect(b.last('error')).toBeUndefined();
    });
});

// オンライン対戦は人間同士。CPU は人数合わせ（#135）
describe('開始に必要な人間の数（minHumans）', () => {
    it('人間1人＋CPU では始められず、need_humans で断る。人間2人なら始められる', async () => {
        const server = createTestServer(turnGame);
        const [a] = await server.createRoom(['A']);
        await a.send('addCpu');
        await a.send('start');
        expect(a.last('error').code).toBe('need_humans');
        expect(a.last('lobby').status).toBe('lobby');
        expect(a.last('lobby').minHumans).toBe(2);
        const b = server.connect();
        await b.send('join', { roomCode: a.last('joined').roomCode, name: 'B' });
        await a.send('start');
        expect(a.last('lobby').status).toBe('playing');
    });

    it('人間2人＋CPU でも始められる', async () => {
        const server = createTestServer(turnGame);
        const [a] = await server.createRoom(['A', 'B']);
        await a.send('addCpu');
        await a.send('start');
        expect(a.last('lobby').status).toBe('playing');
    });

    it('定義で minHumans: 1 を宣言すると、人間1人（＋CPU）でも始められる', async () => {
        const server = createTestServer({ ...turnGame, minHumans: 1 });
        const [a] = await server.createRoom(['A']);
        await a.send('addCpu');
        await a.send('start');
        expect(a.last('lobby').status).toBe('playing');
        expect(a.last('lobby').minHumans).toBe(1);
    });

    it('対局中に人間が1人になっても続けられる（切断した席を CPU に替えた場合）', async () => {
        const server = createTestServer(turnGame);
        const [a, b] = await server.createRoom(['A', 'B']);
        await a.send('addCpu');
        await a.send('start');
        await b.disconnect();
        server.clock.now += 30_000;
        await a.send('takeoverSeat', { seat: 1 });
        const lobby = a.last('lobby');
        expect(lobby.status).toBe('playing');
        expect(lobby.players.filter(p => !p.isCPU && !p.left)).toHaveLength(1);
        await a.send('command', { command: { type: 'add', amount: 1 } });
        expect(a.last('state').view).toBeTruthy();
    });
});

// console.log を黙らせて、body を流す
const quietly = async (body) => {
    const original = console.log;
    console.log = () => {};
    try {
        await body();
    } finally {
        console.log = original;
    }
};

describe('切断の片付けを諦めた席も、あとで拾う（#192）', () => {
    it('保存が続けてぶつかって諦めたら接続の記録を残し、410 のあとの片付けで席を「切断中」にする', async () => {
        const store = new MemoryStore();
        const gone = new Set();
        const inbox = [];
        let n = 0;
        const svc = new RoomService({
            loadGame: () => turnGame, defaultGame: 'turn', store,
            send: async (id, message) => {
                if (gone.has(id)) throw Object.assign(new Error('gone'), { name: 'GoneException' });
                inbox.push({ id, message });
            },
            createToken: () => `t${++n}`
        });
        await svc.handle('ca', { action: 'create', name: 'A' });
        const code = inbox.find(e => e.message.type === 'joined').message.roomCode;
        await svc.handle('cb', { action: 'join', roomCode: code, name: 'B' });
        const putRoom = store.putRoom.bind(store);
        store.putRoom = async () => { throw new ConflictError(); };
        gone.add('cb');
        await quietly(() => svc.disconnect('cb'));
        store.putRoom = putRoom;
        expect(await store.getConnection('cb')).toBeTruthy();

        await svc.handle('ca', { action: 'setSettings', settings: {} });
        await svc.handle('ca', { action: 'addCpu' }); // 部屋が変わって B へ送ると 410 になる
        const seat = store.rooms.get(code).players.find(p => p.name === 'B');
        expect(seat.connectionId).toBeNull();
        expect(seat.disconnectedAt).toBeTruthy();
        expect(await store.getConnection('cb')).toBeFalsy();
    });

    it('部屋を直せた切断は、接続の記録を消す', async () => {
        const server = createTestServer(turnGame);
        const [, b] = await server.createRoom(['A', 'B']);
        await b.disconnect();
        expect(await server.store.getConnection(b.id)).toBeFalsy();
    });
});

describe('token つきの join で別の部屋へ移る（#191）', () => {
    it('前の部屋に「接続中」の席を残さない', async () => {
        const server = createTestServer(turnGame);
        const [, b] = await server.createRoom(['B', 'X']);
        const { roomCode: codeB, token } = b.last('joined');
        await b.disconnect();

        const x = server.connect();
        await x.send('create', { name: 'X' });
        const codeA = x.last('joined').roomCode;
        await x.send('join', { roomCode: codeB, token });
        expect(x.last('joined')).toMatchObject({ roomCode: codeB, seat: 1 });
        expect(server.store.rooms.get(codeA).players).toEqual([]);
        expect((await server.store.getConnection(x.id)).roomCode).toBe(codeB);
    });
});

describe('参加を断るときは、今いる部屋を出ない（#199）', () => {
    it('満員・開始済みの部屋への join は、前の部屋の席を残す', async () => {
        const server = createTestServer(turnGame);
        const full = await server.createRoom(['A', 'B']);
        await full[0].send('start');
        const x = server.connect();
        await x.send('create', { name: 'X' });
        const mine = x.last('joined').roomCode;
        await x.send('join', { roomCode: full.code, name: 'X' });
        expect(x.last('error').code).toBe('already_started');
        expect(server.store.rooms.get(mine).players.map(p => p.connectionId)).toEqual([x.id]);

        const crowded = createTestServer({ ...turnGame, maxPlayers: 2, maxSpectators: 0 });
        const two = await crowded.createRoom(['A', 'B']);
        const y = crowded.connect();
        await y.send('create', { name: 'Y' });
        const own = y.last('joined').roomCode;
        await y.send('join', { roomCode: two.code, name: 'Y' });
        expect(y.last('error').code).toBe('room_full');
        expect(crowded.store.rooms.get(own).players).toHaveLength(1);
        await y.send('join', { roomCode: two.code, name: 'Y', spectate: true });
        expect(y.last('error').code).toBe('spectate_unavailable');
        expect(crowded.store.rooms.get(own).players).toHaveLength(1);
    });

    it('予期しない例外のログには、操作でも部屋番号が入る', async () => {
        const server = createTestServer({ ...turnGame, actions: { command: () => { throw new Error('bug'); } } });
        const [a] = await server.createRoom(['A', 'B']);
        await a.send('start');
        const lines = [];
        const original = console.log;
        console.log = (line) => lines.push(JSON.parse(line));
        try {
            await a.send('command', { command: {} }).catch(() => {});
        } finally {
            console.log = original;
        }
        expect(lines.find(l => l.event === 'action_failed').room).toBe(a.last('joined').roomCode);
    });
});

describe('抜けた席の扱いと、切断の猶予（#193）', () => {
    it('lobby の leaveEffect は定義の宣言・onPlayerGone の有無で決まる', async () => {
        const effect = async (game) => {
            const [a] = await createTestServer(game).createRoom(['A']);
            return a.last('lobby').leaveEffect;
        };
        expect(await effect({ ...turnGame, onPlayerGone: () => {} })).toBe('cpu');
        expect(await effect({ ...turnGame, onPlayerGone: undefined })).toBe('stop');
        expect(await effect({ ...turnGame, leaveEffect: 'forfeit' })).toBe('forfeit');
        expect(await effect({ ...turnGame, leaveEffect: () => 'resign' })).toBe('resign');
    });

    it('ロビーで切断していた席の猶予は、対戦を始めた時刻から数える', async () => {
        const server = createTestServer(turnGame);
        const [a, , c] = await server.createRoom(['A', 'B', 'C']);
        await c.disconnect();
        server.clock.now += 60_000;
        await a.send('start');
        expect(a.last('lobby').takeoverable).toEqual([]);
        expect(a.last('lobby').players[2].disconnectedAt).toBe(server.clock.now);
    });
});

describe('切断中にゲームを変えられた人が、元のゲームの接続で戻る（#251）', () => {
    const def = { minPlayers: 2, maxPlayers: 4, maxSpectators: 2, create: () => ({}), view: (game) => game, spectatorView: (game) => game };

    async function setup() {
        const inbox = {};
        const store = new MemoryStore();
        const service = new RoomService({
            loadGame: (name) => (['aaa', 'bbb'].includes(name) ? def : null),
            store,
            send: async (id, message) => { (inbox[id] ??= []).push(message); }
        });
        const last = (id, type) => [...(inbox[id] ?? [])].reverse().find((message) => message.type === type);
        const send = (id, message, game = 'aaa') => service.handle(id, message, { game });
        await send('h', { action: 'create', name: 'H' });
        const roomCode = last('h', 'joined').roomCode;
        await send('p', { action: 'join', roomCode, name: 'P' });
        await send('w', { action: 'join', roomCode, name: 'W', spectate: true });
        const seatToken = last('p', 'joined').token;
        const watchToken = last('w', 'joined').token;
        await service.disconnect('p', { game: 'aaa' });
        await service.disconnect('w', { game: 'aaa' });
        await send('h', { action: 'setGame', game: 'bbb' });
        return { send, last, store, roomCode, seatToken, watchToken };
    }

    it('token が席のものなら戻れて、lobby で今のゲームが分かる。同じ接続で ping と leave も通る', async () => {
        const { send, last, store, roomCode, seatToken } = await setup();
        await send('p2', { action: 'join', roomCode, token: seatToken });
        expect(last('p2', 'joined')).toMatchObject({ roomCode, seat: 1 });
        expect(last('p2', 'lobby')).toMatchObject({ game: 'bbb', status: 'lobby' });
        await send('p2', { action: 'ping', version: 0 });
        expect(last('p2', 'error')).toBeUndefined();
        await send('p2', { action: 'leave' });
        expect(last('p2', 'left')).toBeTruthy();
        expect((await store.getRoom(roomCode)).players.map((player) => player.name)).toEqual(['H']);
    });

    it('観戦者の token でも戻れる', async () => {
        const { send, last, roomCode, watchToken } = await setup();
        await send('w2', { action: 'join', roomCode, token: watchToken });
        expect(last('w2', 'joined')).toMatchObject({ roomCode, spectator: true });
        expect(last('w2', 'lobby').game).toBe('bbb');
    });

    it('token がない・合わないときは、今までどおり部屋が見つからない', async () => {
        const { send, last, store, roomCode } = await setup();
        await send('x', { action: 'join', roomCode, name: 'X' });
        await send('y', { action: 'join', roomCode, name: 'Y', token: 'wrong' });
        await send('z', { action: 'join', roomCode, token: 'wrong' });
        for (const id of ['x', 'y', 'z']) expect(last(id, 'error')?.code).toBe('room_not_found');
        expect((await store.getRoom(roomCode)).players).toHaveLength(2);
    });
});

describe('残っている人がいない部屋の CPU（#251）', () => {
    // 席0と CPU が交互に1手ずつ進める、終わりのないゲーム
    const def = () => {
        let steps = 0;
        return {
            minPlayers: 2, maxPlayers: 3, allowCpu: true, maxCpuSteps: 5,
            create: () => ({}), view: (game) => game,
            onPlayerGone: (ctx) => { ctx.touched = true; },
            cpu: { step: () => { steps++; return true; } },
            get steps() { return steps; }
        };
    };

    it('最後の人が抜けたら CPU を進めない。切断中の人が残っていれば、今までどおり進める', async () => {
        const game = def();
        const server = createTestServer(game);
        const [a, b] = await server.createRoom(['A', 'B']);
        await a.send('addCpu');
        await a.send('start');
        await b.disconnect();
        const before = game.steps;
        await a.send('leave');
        expect(game.steps).toBeGreaterThan(before);

        const gone = def();
        const other = createTestServer(gone);
        const [c, d] = await other.createRoom(['C', 'D']);
        await c.send('addCpu');
        await c.send('start');
        await d.send('leave');
        const last = gone.steps;
        await c.send('leave');
        expect(gone.steps).toBe(last);
        const room = await other.store.getRoom(c.last('joined').roomCode);
        expect(room.players.filter((player) => !player.isCPU).every((player) => player.left)).toBe(true);
    });
});

describe('同時の操作でのやり直し（#251）', () => {
    const def = { minPlayers: 2, maxPlayers: 8, create: () => ({ picks: {} }), view: (game) => game, actions: { pick: (ctx) => { ctx.game.picks[ctx.seat] = 1; } } };

    it('7人が同時に操作しても、全員の分が届く', async () => {
        const server = createTestServer(def);
        const clients = await server.createRoom(['A', 'B', 'C', 'D', 'E', 'F', 'G']);
        await clients[0].send('start');
        await Promise.all(clients.map((client) => client.send('pick')));
        const room = await server.store.getRoom(clients.code);
        expect(Object.keys(room.game.picks)).toHaveLength(7);
        for (const client of clients) expect(client.last('error')).toBeUndefined();
    });

    it('やり直す前にだけ待つ。回数を使い切ったら busy', async () => {
        let waits = 0;
        const server = createTestServer(def, { retryWait: async () => { waits++; } });
        const [a] = await server.createRoom(['A', 'B']);
        await a.send('start');
        expect(waits).toBe(0);
        server.store.putRoom = async () => { throw new ConflictError(); };
        await a.send('pick');
        expect(a.last('error')?.code).toBe('busy');
        expect(waits).toBe(7);
    });
});

describe('ロビーで切断したままの人の席を外す（#255 S-6）', () => {
    it('猶予がたった人だけを外せて、その人が token で戻ろうとすると理由が返る。名前を付ければ入り直せる', async () => {
        const server = createTestServer(turnGame);
        const [a, b] = await server.createRoom(['A', 'B']);
        const { roomCode } = a.last('joined');
        const { token } = b.last('joined');
        await b.disconnect();
        server.clock.now += 29_999;
        await a.send('removeCpu', { seat: 1 });
        expect(a.last('error').message).toBe('外せるのは CPU だけです');
        server.clock.now += 1;
        await a.send('removeCpu', { seat: 1 });
        expect(a.last('lobby').players.map(player => player.name)).toEqual(['A']);

        const back = server.connect();
        await back.send('join', { roomCode, token });
        expect(back.last('error').code).toBe('removed');
        await back.send('join', { roomCode, token, name: 'B' });
        expect(back.last('joined').seat).toBe(1);
    });
});

describe('退出で決着（leaveEffect: lose。1.34.0）', () => {
    const setup = async (extra = {}, options = () => ({})) => {
        const ended = [];
        const calls = [];
        const game = {
            ...turnGame,
            leaveEffect: 'lose',
            onPlayerGone: (ctx, info) => { calls.push(info.reason); turnGame.onPlayerGone(ctx, info); },
            carryOver: () => { calls.push('carry'); return {}; },
            ...extra
        };
        const server = createTestServer(game, { onMatchEnd: async ({ room }) => { ended.push(room.forfeit ?? null); }, ...options(game) });
        const [a, b] = await server.createRoom(['A', 'B']);
        await a.send('start');
        const room = () => server.store.getRoom(a.last('joined').roomCode);
        return { server, a, b, room, ended, calls };
    };

    it('自分で出ると、ゲームに知らせず・状態を変えずに終え、forfeit を lobby と onMatchEnd に渡す', async () => {
        const { a, b, room, ended, calls } = await setup();
        const before = (await room()).game;
        await b.send('leave');
        expect(a.last('lobby')).toMatchObject({ status: 'ended', forfeit: { seat: 1 }, leaveEffect: 'lose' });
        expect(await room()).toMatchObject({ status: 'ended', forfeit: { seat: 1, matchId: 1 } });
        expect((await room()).game).toEqual(before);
        expect(calls).toEqual([]);
        await a.send('leave');
        expect(ended).toEqual([{ seat: 1, matchId: 1 }]);
    });

    it('切断は今までどおりゲームに知らせ、takeoverSeat は CPU に替える（負けにしない）', async () => {
        const { server, a, b, room, calls } = await setup();
        await b.disconnect();
        server.clock.now += 30_000;
        await a.send('takeoverSeat', { seat: 1 });
        expect(calls).toEqual(['disconnected', 'left']);
        expect((await room()).status).toBe('playing');
        expect(a.last('lobby')).not.toHaveProperty('forfeit');
    });

    it('替えられた席の token で戻ると seat_taken', async () => {
        const { server, a, b } = await setup();
        const { roomCode, token } = b.last('joined');
        await b.disconnect();
        server.clock.now += 30_000;
        await a.send('takeoverSeat', { seat: 1 });
        const back = server.connect();
        await back.send('join', { roomCode, token });
        expect(back.last('error')).toMatchObject({ code: 'seat_taken', message: expect.stringContaining('席が CPU に替わった') });
    });

    it.each([
        ['start', {}, 'playing'],
        ['backToLobby', {}, 'lobby'],
        ['setGame', { game: 'other' }, 'lobby']
    ])('%s で forfeit が消える', async (action, payload, status) => {
        // 残りは1人なので、CPU を足して人数をそろえる。start は人間1人でも始められる定義にし、setGame は2つ目の名前も読めるようにする
        const { a, b, room } = await setup({ minHumans: 1 }, (game) => ({ loadGame: () => game }));
        await b.send('leave');
        if (action !== 'backToLobby') await a.send('addCpu');
        expect(await room()).toHaveProperty('forfeit');
        await a.send(action, payload);
        expect(a.last('lobby').status).toBe(status);
        expect(await room()).not.toHaveProperty('forfeit');
        expect(a.last('lobby')).not.toHaveProperty('forfeit');
    });

    it('ゲームが終わっていれば、forfeit を残さない', async () => {
        const { a, b, room } = await setup({ isOver: () => true });
        await b.send('leave');
        expect(await room()).not.toHaveProperty('forfeit');
        expect(a.last('lobby')).not.toHaveProperty('forfeit');
    });
});

describe('対戦後の部屋に、新しい人が入る', () => {
    it('抜けた人の代わりに入れて、部屋はロビーに戻り、次の対戦を始められる', async () => {
        const server = createTestServer({ ...turnGame, maxPlayers: 2, leaveEffect: 'lose' });
        const [a, b] = await server.createRoom(['A', 'B']);
        await a.send('start');
        await b.send('leave');
        expect(a.last('lobby').status).toBe('ended');

        const c = server.connect();
        await c.send('join', { roomCode: a.last('joined').roomCode, name: 'C' });
        expect(c.last('joined').seat).toBe(1);
        expect(c.last('state')).toBeUndefined();
        expect(a.last('lobby')).toMatchObject({ status: 'lobby' });
        expect(a.last('lobby').players.map(player => player.name)).toEqual(['A', 'C']);
        expect(a.last('lobby').forfeit).toBeUndefined();

        await a.send('start');
        expect(c.last('state')).toBeTruthy();
    });
});
