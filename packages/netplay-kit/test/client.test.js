import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import { once } from 'node:events';
import vm from 'node:vm';
import NetplayClient from '../client/netplay-client.mjs';
import { startDevServer, startMultiDevServer } from '../server/dev-server.js';
import relayGame from '../examples/relay-game.js';
import turnGame from '../examples/turn-game.js';
import raceGame from '../examples/race-game.js';

// 条件を満たすまで待つ
async function waitFor(check, timeout = 2000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
        if (check()) return;
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('待ちきれませんでした');
}

// 届いたメッセージを type ごとに記録する
function record(client, types) {
    const log = [];
    types.forEach(type => client.on(type, message => log.push({ type, message })));
    return log;
}

describe('NetplayClient：対戦中は画面が消えないようにする（keepAwake）', () => {
    it('対戦中だけ取り、終わった・閉じたら放す。使えない端末では何もしない', async () => {
        const saved = ['document', 'navigator'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
        const locks = [];
        const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
        const request = async () => {
            const lock = { released: false, addEventListener() {}, release: async () => { lock.released = true; } };
            locks.push(lock);
            return lock;
        };
        const lobby = (status) => ({ type: 'lobby', status, seat: 0, matchId: 1, players: [] });
        try {
            define('document', { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} });
            define('navigator', { wakeLock: { request } });
            const client = new NetplayClient({ serverUrl: 'ws://localhost:1', storageKey: 'awake' });
            client.applyLobby(lobby('lobby'));
            expect(locks).toHaveLength(0);
            client.applyLobby(lobby('playing'));
            client.applyLobby(lobby('playing'));
            await new Promise(resolve => setTimeout(resolve, 0));
            expect(locks.map(lock => lock.released)).toEqual([false]);
            client.applyLobby(lobby('ended'));
            expect(locks[0].released).toBe(true);
            client.applyLobby(lobby('playing'));
            client.close(); // 取れる前に閉じた
            await new Promise(resolve => setTimeout(resolve, 0));
            expect(locks.map(lock => lock.released)).toEqual([true, true]);
            define('navigator', {});
            client.applyLobby(lobby('playing'));
            client.dispose();
        } finally {
            saved.forEach(([name, descriptor]) => {
                if (descriptor) Object.defineProperty(globalThis, name, descriptor);
                else delete globalThis[name];
            });
        }
    });
});

describe('NetplayClient（手元のテスト用サーバーにつなぐ）', () => {
    let dev;
    let url;

    beforeAll(() => {
        const port = 18787 + Math.floor(Math.random() * 1000);
        dev = startDevServer(relayGame, { port, log: () => {} });
        url = `ws://localhost:${port}`;
    });
    afterAll(() => dev.close());

    it('接続の途中でもう一度 ensureConnected しても、WebSocket は1本だけ作る', async () => {
        const RealWebSocket = globalThis.WebSocket;
        let created = 0;
        globalThis.WebSocket = class extends RealWebSocket {
            constructor(...args) { super(...args); created++; }
        };
        try {
            const client = new NetplayClient({ serverUrl: url, storageKey: 'test.double' });
            await Promise.all([client.ensureConnected(), client.ensureConnected()]);
            expect(created).toBe(1);
            expect(client.isOpen()).toBe(true);
            client.close?.();
        } finally {
            globalThis.WebSocket = RealWebSocket;
        }
    });

    it('部屋を作って参加し、対戦の開始・中継・時計の補正・退出ができる', async () => {
        const a = new NetplayClient({ serverUrl: url, storageKey: 'test.a' });
        const b = new NetplayClient({ serverUrl: url, storageKey: 'test.b' });
        const logA = record(a, ['joined', 'lobby', 'state', 'pong']);
        const logB = record(b, ['joined', 'lobby', 'state', 'relay', 'left']);

        await a.createRoom('あお');
        await waitFor(() => a.lobby);
        expect(a.isHost()).toBe(true);
        expect(logA.filter(entry => entry.type !== 'pong').map(entry => entry.type)).toEqual(['joined', 'lobby']);

        await b.joinRoom(a.lobby.roomCode, 'みどり');
        await waitFor(() => a.lobby.players.length === 2 && b.lobby);
        expect(b.seat).toBe(1);
        expect(b.isHost()).toBe(false);

        a.start();
        await waitFor(() => logB.some(entry => entry.type === 'state'));
        expect(b.matchId).toBe(1);

        a.send('relay', { kind: 'attack', data: { lines: 3 } });
        await waitFor(() => logB.some(entry => entry.type === 'relay'));
        expect(logB.find(entry => entry.type === 'relay').message.data).toEqual({ lines: 3 });

        // 接続したときの ping の返事で、時計のずれを直している
        await waitFor(() => logA.some(entry => entry.type === 'pong'));
        expect(Math.abs(a.serverNow() - Date.now())).toBeLessThan(100);

        b.leave();
        await waitFor(() => logB.some(entry => entry.type === 'left'));
        expect(b.session).toBeNull();
        expect(b.isInRoom()).toBe(false);
        await waitFor(() => a.lobby.status === 'ended');
        a.close();
    });

    it('lobby・state がしばらく届かなければ、版を添えた ping で取りこぼした分を取り直す', async () => {
        const a = new NetplayClient({ serverUrl: url, storageKey: 'test.sync', syncIdleMs: 50 });
        const pings = [];
        const request = a.request.bind(a);
        a.request = (message) => {
            if (message.action === 'ping') pings.push(message);
            return request(message);
        };
        const lobbies = record(a, ['lobby']);
        await a.createRoom('あお');
        await waitFor(() => a.lobby);
        const version = a.lastVersion;
        await waitFor(() => pings.some(ping => ping.version === version));
        await new Promise(resolve => setTimeout(resolve, 150));
        expect(lobbies).toHaveLength(1);   // 版が同じなら送り直さない

        a.lastVersion = version - 1;       // 最後の lobby を取りこぼしたことにする
        await waitFor(() => lobbies.length === 2);
        expect(lobbies[1].message.version).toBe(version);
        a.close();
    });

    it('接続が切れたら、同じ席に自動でつなぎ直す', async () => {
        const a = new NetplayClient({ serverUrl: url, storageKey: 'test.c', reconnectDelayMs: 50 });
        const connection = [];
        a.on('connection', connected => connection.push(connected));
        await a.createRoom('あお');
        await waitFor(() => a.lobby);
        const token = a.session.token;

        a.socket.close();
        await waitFor(() => connection.length >= 3 && a.isOpen());
        await waitFor(() => a.lobby?.players[0].connected);
        expect(connection).toEqual([true, false, true]);
        expect(a.session.token).toBe(token);
        expect(a.seat).toBe(0);
        a.close();
    });

    it('部屋が消えていたら、保存した参加情報を消す', async () => {
        const a = new NetplayClient({ serverUrl: url, storageKey: 'test.d' });
        a.session = { roomCode: '99999', token: 'old', seat: 0 };
        const errors = record(a, ['error']);
        await a.resume();
        await waitFor(() => errors.length > 0);
        expect(errors[0].message.code).toBe('room_not_found');
        expect(a.session).toBeNull();
        a.close();
    });

    it('enterRoom は、参加できたら resolve し、断られたらコード付きで reject する', async () => {
        const a = new NetplayClient({ serverUrl: url, storageKey: 'test.e' });
        const b = new NetplayClient({ serverUrl: url, storageKey: 'test.f' });
        await a.createRoom('あお');
        await waitFor(() => a.lobby);

        const joined = await b.enterRoom(a.lobby.roomCode, 'みどり');
        expect(joined.seat).toBe(1);

        const c = new NetplayClient({ serverUrl: url, storageKey: 'test.g' });
        const error = await c.enterRoom('0000', 'きいろ').catch(e => e);
        expect([error.code, error.fromServer]).toEqual(['room_not_found', true]);

        const offline = new NetplayClient({ serverUrl: 'ws://localhost:1', storageKey: 'test.h' });
        const failed = await offline.enterRoom('0000', 'きいろ').catch(e => e);
        expect([failed.code, failed.fromServer]).toEqual(['not_connected', false]);
        [a, b, c, offline].forEach(client => client.close());
    });

    it('招待URLで開いたら joinFromInvite で入り、断られたときと退出したときは URL から部屋番号を外す', async () => {
        const saved = { location: globalThis.location, history: globalThis.history };
        const open = (href) => { globalThis.location = new URL(href); };
        globalThis.history = { state: null, replaceState: (state, title, next) => open(String(next)) };
        try {
            const host = new NetplayClient({ serverUrl: url, storageKey: 'test.i' });
            await host.createRoom('あお');
            await waitFor(() => host.lobby);
            const guest = new NetplayClient({ serverUrl: url, storageKey: 'test.j' });

            open('http://localhost/?server=x');
            expect(await guest.joinFromInvite('みどり')).toBeNull();

            open('http://localhost/?server=x&room=0000');
            const error = await guest.joinFromInvite('みどり').catch(e => e);
            expect(error.code).toBe('room_not_found');
            expect(location.search).toBe('?server=x');

            open(`http://localhost/?server=x&room=${host.lobby.roomCode}`);
            expect((await guest.joinFromInvite('みどり')).roomCode).toBe(host.lobby.roomCode);
            guest.leave();
            expect(location.search).toBe('?server=x');
            host.close();
        } finally {
            globalThis.location = saved.location;
            globalThis.history = saved.history;
        }
    });
});

describe('NetplayClient の CPU の手の見せ方', () => {
    it('cpu: true の state は、1通ずつ別々に届いても間を置いて順に届く', async () => {
        const port = 19787 + Math.floor(Math.random() * 1000);
        const dev = startDevServer({ ...turnGame, minHumans: 1 }, { port, log: () => {} }); // 人間1人で始める（CPU の見せ方だけを見る）
        const a = new NetplayClient({ serverUrl: `ws://localhost:${port}`, storageKey: 'test.e', cpuStepDelayMs: 40 });
        const times = [];
        a.on('state', message => times.push({ at: Date.now(), cpu: Boolean(message.cpu) }));

        await a.createRoom('あお');
        await waitFor(() => a.lobby);
        a.addCpu();
        a.addCpu();
        await waitFor(() => a.lobby.players.length === 3);
        a.start();
        await waitFor(() => times.length === 1);
        a.send('command', { command: { type: 'add', amount: 1 } });
        await waitFor(() => times.length === 4);
        expect(times.slice(1).map(t => t.cpu)).toEqual([false, true, true]);
        expect(times[3].at - times[2].at).toBeGreaterThanOrEqual(35);

        a.close();
        await dev.close();
    });
});

describe('NetplayClient の届く順番', () => {
    it('CPU の手を見せているあいだに届いた部屋の状態（ended）は、最後のビューのあとに知らせる', async () => {
        const net = new NetplayClient({ storageKey: 'test.order', cpuStepDelayMs: 30 });
        const order = [];
        net.on('state', message => order.push(`state:${message.view.step}`));
        net.on('lobby', message => order.push(`lobby:${message.status}`));
        net.receive({ type: 'lobby', status: 'playing', matchId: 1, seat: 0, hostSeat: 0 });
        net.receive({ type: 'state', matchId: 1, view: { step: 1 } });
        net.receive({ type: 'state', matchId: 1, view: { step: 2 }, cpu: true });
        net.receive({ type: 'state', matchId: 1, view: { step: 3 }, cpu: true });
        net.receive({ type: 'lobby', status: 'ended', matchId: 1, seat: 0, hostSeat: 0 });
        expect(net.lobby.status).toBe('playing');
        await waitFor(() => order.length === 5);
        expect(order).toEqual(['lobby:playing', 'state:1', 'state:2', 'state:3', 'lobby:ended']);
        expect(net.lobby.status).toBe('ended');
    });

    it('前に受け取ったものより古い版の state・lobby は捨て、同じ版は受け取る', () => {
        const net = new NetplayClient({ storageKey: 'test.version' });
        const order = [];
        net.on('state', message => order.push(`state:${message.version}`));
        net.on('lobby', message => order.push(`lobby:${message.version}`));
        net.receive({ type: 'lobby', status: 'playing', matchId: 1, seat: 0, hostSeat: 0, version: 3 });
        net.receive({ type: 'state', matchId: 1, view: {}, version: 5 });
        net.receive({ type: 'state', matchId: 1, view: {}, version: 4 });   // 後から届いた古いビュー
        net.receive({ type: 'lobby', status: 'playing', matchId: 1, seat: 0, hostSeat: 0, version: 4 });
        net.receive({ type: 'state', matchId: 1, view: {}, version: 5 });   // 同じ版（断られた操作の返事など）
        net.receive({ type: 'state', matchId: 1, view: {}, version: 6 });
        net.receive({ type: 'state', matchId: 1, view: {} });               // 版のない古いサーバー
        expect(order).toEqual(['lobby:3', 'state:5', 'state:5', 'state:6', 'state:undefined']);

        // 部屋に入り直したら、版を数え直す
        net.receive({ type: 'joined', roomCode: '1234', seat: 0, token: 't' });
        net.receive({ type: 'lobby', status: 'lobby', matchId: 0, seat: 0, hostSeat: 0, version: 1 });
        expect(order.at(-1)).toBe('lobby:1');
        net.close();
    });

    it('捨てる古い版の state に history があれば、staleState で知らせる（#194）', () => {
        const net = new NetplayClient({ storageKey: 'test.stale' });
        const stale = [];
        net.on('staleState', message => stale.push(message.version));
        net.receive({ type: 'state', matchId: 1, view: {}, version: 5 });
        net.receive({ type: 'state', matchId: 1, view: {}, version: 3 });
        net.receive({ type: 'state', matchId: 1, view: {}, history: ['logs'], since: 1, version: 4 });
        expect(stale).toEqual([4]);
        net.close();
    });

    it('公開したページの ?server= は、手元のサーバーしか使わない（#196）', () => {
        const before = globalThis.location;
        try {
            globalThis.location = new URL('https://example.github.io/azul/?server=wss%3A%2F%2Fevil.example');
            expect(NetplayClient.resolveServerUrl({ deployed: 'wss://real.example' })).toBe('wss://real.example');
            globalThis.location = new URL('https://example.github.io/azul/?server=ws%3A%2F%2F127.0.0.1%3A9000');
            expect(NetplayClient.resolveServerUrl({ deployed: 'wss://real.example' })).toBe('ws://127.0.0.1:9000');
            globalThis.location = undefined;
            expect(NetplayClient.isLocalPage()).toBe(false);
        } finally {
            globalThis.location = before;
        }
    });

    it('期限の切れた共有の参加情報は、起動時にまとめて消す（#199）', () => {
        const before = globalThis.localStorage;
        const memory = new Map([
            ['netplay.session.1111', JSON.stringify({ roomCode: '1111', token: 'a', savedAt: 1 })],
            ['netplay.session.2222', JSON.stringify({ roomCode: '2222', token: 'b', savedAt: Date.now() })],
            ['netplay.name', 'あお']
        ]);
        globalThis.localStorage = {
            get length() { return memory.size; },
            key: (index) => [...memory.keys()][index] ?? null,
            getItem: (key) => memory.get(key) ?? null,
            setItem: (key, value) => memory.set(key, String(value)),
            removeItem: (key) => memory.delete(key)
        };
        try {
            new NetplayClient({ storageKey: 'test.purge' }).close();
            expect([...memory.keys()]).toEqual(['netplay.session.2222', 'netplay.name']);
        } finally {
            globalThis.localStorage = before;
        }
    });

    it('cpuStepDelayMs に関数を渡すと、CPU の手ごとに間を変えられる（1手に1回だけ呼ぶ）', async () => {
        const calls = [];
        const net = new NetplayClient({
            storageKey: 'test.delayFn',
            cpuStepDelayMs: (next, previous) => {
                calls.push([next.view.step, previous?.view.step ?? null]);
                return next.view.step === 2 ? 80 : 0;
            }
        });
        const shown = [];
        net.on('state', message => shown.push({ step: message.view.step, at: Date.now() }));
        net.receive({ type: 'state', matchId: 1, view: { step: 0 } });
        net.receive({ type: 'state', matchId: 1, view: { step: 1 }, cpu: true });
        net.receive({ type: 'state', matchId: 1, view: { step: 2 }, cpu: true });
        expect(shown.map(s => s.step)).toEqual([0, 1]);
        await waitFor(() => shown.length === 3);
        expect(shown[2].at - shown[1].at).toBeGreaterThanOrEqual(75);
        expect(calls).toEqual([[1, 0], [2, 1]]);
        net.close();
    });

    it('ロビーに戻ったら、まだ見せていない前の対戦のビューを捨てる', () => {
        const net = new NetplayClient({ storageKey: 'test.order2', cpuStepDelayMs: 1000 });
        const order = [];
        net.on('state', () => order.push('state'));
        net.on('lobby', message => order.push(`lobby:${message.status}`));
        net.receive({ type: 'state', matchId: 1, view: {} });
        net.receive({ type: 'state', matchId: 1, view: {}, cpu: true });
        net.receive({ type: 'lobby', status: 'lobby', matchId: 1, seat: 0, hostSeat: 0 });
        expect(order).toEqual(['state', 'lobby:lobby']);
        expect(net.stateQueue).toEqual([]);
        net.close();
    });
});

describe('部屋番号の形', () => {
    it('招待URLの部屋番号は、数字4桁のときだけ返す', () => {
        const saved = globalThis.location;
        try {
            globalThis.location = new URL('http://localhost/?room=%201234%20');
            expect(NetplayClient.inviteRoomCode()).toBe('1234');
            globalThis.location = new URL('http://localhost/?room=12a4');
            expect(NetplayClient.inviteRoomCode()).toBeNull();
            globalThis.location = new URL('http://localhost/');
            expect(NetplayClient.inviteRoomCode()).toBeNull();
        } finally {
            globalThis.location = saved;
        }
    });

    it('数字4桁だけを部屋番号として受け付け、前後の空白は無視する', () => {
        expect(NetplayClient.ROOM_CODE_LENGTH).toBe(4);
        expect(NetplayClient.isRoomCode('0123')).toBe(true);
        expect(NetplayClient.isRoomCode(' 4567 ')).toBe(true);
        expect(['123', '12345', '12a4', '', null, undefined].some(code => NetplayClient.isRoomCode(code))).toBe(false);
    });
});

describe('招待URL', () => {
    it('部屋番号を入れ、接続先の ?server= は残し、ほかの項目は外す', () => {
        const saved = globalThis.location;
        globalThis.location = new URL('http://localhost:8089/game/?server=ws%3A%2F%2Flocalhost%3A8788&seed=5&room=11111#top');
        try {
            const net = new NetplayClient({ storageKey: 'test.invite' });
            const url = new URL(net.inviteUrl('12345'));
            expect(url.pathname).toBe('/game/');
            expect(url.searchParams.get('room')).toBe('12345');
            expect(url.searchParams.get('server')).toBe('ws://localhost:8788');
            expect(url.searchParams.has('seed')).toBe(false);
            expect(url.hash).toBe('');
        } finally {
            globalThis.location = saved;
        }
    });
});

describe('読み込み方', () => {
    it('普通の <script> として読んでも（モジュールでなくても）NetplayClient が置かれる', () => {
        const code = fs.readFileSync(new URL('../client/netplay-client.js', import.meta.url), 'utf8');
        const context = vm.createContext({});
        vm.runInContext(code, context);
        expect(typeof context.NetplayClient).toBe('function');
        expect(Object.keys(context)).toEqual(['NetplayClient']);
    });
});

describe('NetplayClient の公開の部屋', () => {
    let dev;
    let url;

    beforeAll(() => {
        const port = 19887 + Math.floor(Math.random() * 1000);
        dev = startDevServer(relayGame, { port, log: () => {} });
        url = `ws://localhost:${port}`;
    });
    afterAll(() => dev.close());

    it('部屋はすべて公開で、ほかの人が listRooms の一覧から入れる', async () => {
        const a = new NetplayClient({ serverUrl: url, storageKey: 'test.public.a' });
        const b = new NetplayClient({ serverUrl: url, storageKey: 'test.public.b' });
        expect(await b.listRooms()).toEqual([]);

        await a.createRoom('あお');
        await waitFor(() => a.lobby);
        expect(a.lobby.public).toBe(true);

        const rooms = await b.listRooms();
        expect(rooms.map(room => [room.roomCode, room.hostName, room.players])).toEqual([[a.lobby.roomCode, 'あお', 1]]);
        await b.enterRoom(rooms[0].roomCode, 'みどり');
        await waitFor(() => a.lobby.players.length === 2);
        expect(b.isInRoom()).toBe(true);

        a.close();
        b.close();
    });
});

describe('NetplayClient の観戦', () => {
    let dev;
    let url;

    beforeAll(() => {
        const port = 20787 + Math.floor(Math.random() * 1000);
        dev = startDevServer(turnGame, { port, log: () => {} });
        url = `ws://localhost:${port}`;
    });
    afterAll(() => dev.close());

    it('観戦できる部屋の一覧から観戦で入り、観戦者用のビューを受け取る。操作は断られ、切れても観戦者として戻る', async () => {
        const a = new NetplayClient({ serverUrl: url, storageKey: 'test.spectate.a' });
        const b = new NetplayClient({ serverUrl: url, storageKey: 'test.spectate.b' });
        const c = new NetplayClient({ serverUrl: url, storageKey: 'test.spectate.c', reconnectDelayMs: 50 });
        await a.createRoom('あお', { public: true });
        await waitFor(() => a.lobby);
        await b.joinRoom(a.lobby.roomCode, 'みどり');
        await waitFor(() => a.lobby.players.length === 2);
        // 始まる前は、観戦の一覧に載らない（参加者の募集の一覧には載る）
        expect(await c.listRooms({ spectate: true })).toEqual([]);
        expect((await c.listRooms()).map(room => room.hostName)).toEqual(['あお']);
        a.start();
        await waitFor(() => a.lobby.status === 'playing');

        const rooms = await c.listRooms({ spectate: true });
        expect(rooms.map(room => [room.hostName, room.players, room.spectators])).toEqual([['あお', 2, 0]]);
        const states = record(c, ['state']);
        await c.spectate(rooms[0].roomCode, 'あか');
        await waitFor(() => c.lobby && states.length > 0);
        expect(c.isSpectator()).toBe(true);
        expect(c.seat).toBeNull();
        expect(c.isHost()).toBe(false);
        expect(c.session.spectator).toBe(true);
        expect(states[0].message.view.secret).toBeUndefined();
        await waitFor(() => a.lobby.spectators.length === 1);
        expect(a.isSpectator()).toBe(false);

        const error = new Promise(resolve => c.on('error', resolve));
        c.send('command', { command: { type: 'add', amount: 1 } });
        expect((await error).code).toBe('spectator');

        // 接続が切れても、保存した token で観戦者として戻る
        c.socket.close();
        await waitFor(() => !c.isOpen());
        await waitFor(() => c.isOpen() && a.lobby.spectators[0]?.connected === true, 3000);
        expect(c.isSpectator()).toBe(true);

        [a, b, c].forEach(client => client.close());
    });

    it('同じ端末に参加者として保存した参加情報があっても、観戦ではその席を取らない', async () => {
        const a = new NetplayClient({ serverUrl: url, storageKey: 'test.spectate.seat.a' });
        const b = new NetplayClient({ serverUrl: url, storageKey: 'test.spectate.seat.b' });
        await a.createRoom('あお');
        await waitFor(() => a.lobby);
        await b.joinRoom(a.lobby.roomCode, 'みどり');
        await waitFor(() => a.lobby.players.length === 2);
        // 別のタブで、同じ参加情報を読み込んだ形
        const tab = new NetplayClient({ serverUrl: url, storageKey: 'test.spectate.seat.tab' });
        tab.session = { ...b.session };
        await tab.spectate(a.lobby.roomCode, 'みどり');
        await waitFor(() => tab.lobby && a.lobby.spectators.length === 1);
        expect(tab.isSpectator()).toBe(true);
        expect(a.lobby.players[1].connected).toBe(true);
        [a, b, tab].forEach(client => client.close());
    });

    it('観戦を有効にしていないゲームでは、spectate が spectate_unavailable で reject する', async () => {
        const port = 21987 + Math.floor(Math.random() * 1000);
        const relay = startDevServer(raceGame, { port, log: () => {} });
        const a = new NetplayClient({ serverUrl: `ws://localhost:${port}`, storageKey: 'test.nospectate.a' });
        const c = new NetplayClient({ serverUrl: `ws://localhost:${port}`, storageKey: 'test.nospectate.c' });
        try {
            await a.createRoom('あお');
            await waitFor(() => a.lobby);
            await expect(c.spectate(a.lobby.roomCode, 'あか')).rejects.toMatchObject({ code: 'spectate_unavailable', fromServer: true });
            expect(c.isInRoom()).toBe(false);
        } finally {
            a.close();
            c.close();
            relay.close();
        }
    });
});

describe('NetplayClient のゲームの変更（setGame）', () => {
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
    const games = { 'game-a': gameA, 'game-b': gameB };

    let dev;
    let url;
    let currentStorage;
    const savedLocalStorage = globalThis.localStorage;
    const clients = [];

    // 参加情報の保存先（localStorage）の代わり。端末ごとに中身を替える（同じ端末の別タブでは、保存先も同じになるため）
    const useDevice = () => { currentStorage = new Map(); return currentStorage; };

    beforeAll(async () => {
        dev = startMultiDevServer({ load: (name) => games[name] ?? null, port: 0, log: () => {} });
        await once(dev.server, 'listening');
        url = `ws://localhost:${dev.server.address().port}`;
        currentStorage = new Map();
        globalThis.localStorage = {
            getItem: (key) => (currentStorage.has(key) ? currentStorage.get(key) : null),
            setItem: (key, value) => currentStorage.set(key, String(value)),
            removeItem: (key) => currentStorage.delete(key)
        };
    });
    afterAll(async () => {
        clients.splice(0).forEach(client => client.close());
        await dev.close();
        if (savedLocalStorage === undefined) delete globalThis.localStorage;
        else globalThis.localStorage = savedLocalStorage;
    });

    const newClient = (storageKey, game) => {
        const client = new NetplayClient({ serverUrl: `${url}?game=${game}`, storageKey, game });
        clients.push(client);
        return client;
    };

    it('ホストがゲームを変えると、全員に gameChanged が届く', async () => {
        const deviceA = useDevice();
        const a = newClient('test.setgame.a', 'game-a');
        const changedA = record(a, ['gameChanged']);
        await a.createRoom('あお');
        await waitFor(() => a.lobby);
        const code = a.lobby.roomCode;
        // 部屋を作った時点で、共有の参加情報に自分の token が残る
        expect(a.loadSharedSession(code)).toMatchObject({ roomCode: code, token: a.session.token, game: 'game-a' });
        expect(deviceA.get(`netplay.session.${code}`)).toBeTruthy();

        useDevice(); // 別の端末
        const b = newClient('test.setgame.b', 'game-a');
        const changedB = record(b, ['gameChanged']);
        await b.joinRoom(code, 'みどり');
        await waitFor(() => b.lobby);
        expect(b.seat).toBe(1);
        expect(changedA).toEqual([]);

        useDevice(); // あおの端末に戻す（保存先を替えても、つながっている部屋は変わらない）
        currentStorage = deviceA;
        a.setGame('game-b');
        await waitFor(() => changedA.length === 1 && changedB.length === 1);
        expect(changedA[0].message).toEqual({ game: 'game-b', roomCode: code });
        expect(a.lobby.game).toBe('game-b');
    });

    it('別のゲームの画面から、共有の参加情報で同じ席に戻れる', async () => {
        const deviceA = useDevice();
        const a = newClient('test.setgame.rejoin.a', 'game-a');
        await a.createRoom('あお');
        await waitFor(() => a.lobby);
        const code = a.lobby.roomCode;

        useDevice(); // 別の端末
        const b = newClient('test.setgame.rejoin.b', 'game-a');
        await b.joinRoom(code, 'みどり');
        await waitFor(() => b.lobby);

        currentStorage = deviceA; // あおの端末
        a.setGame('game-b');
        await waitFor(() => a.lobby.game === 'game-b');

        // 別のゲームの画面（同じ端末。参加情報はそのゲームのキーにはないが、共有の参加情報で同じ席に戻る）
        const c = newClient('test.setgame.rejoin.c', 'game-b');
        await c.joinRoom(code, 'あお');
        await waitFor(() => c.lobby);
        expect(c.seat).toBe(0);
        expect(c.session.token).toBe(a.session.token);
        expect(c.lobby.game).toBe('game-b');
    });

    it('知らないゲームには変えられず、gameChanged は届かない', async () => {
        useDevice();
        const a = newClient('test.setgame.unknown.a', 'game-a');
        const changed = record(a, ['gameChanged']);
        const errors = record(a, ['error']);
        await a.createRoom('あお');
        await waitFor(() => a.lobby);
        a.setGame('nope');
        await waitFor(() => errors.length === 1);
        expect(errors[0].message).toMatchObject({ code: 'unknown_game' });
        expect(changed).toEqual([]);
        expect(a.lobby.game).toBe('game-a');
    });

    it('接続先の ?game= からゲームがわかる', () => {
        useDevice();
        const client = new NetplayClient({ serverUrl: `${url}?game=game-a`, storageKey: 'test.setgame.url' });
        clients.push(client);
        expect(client.game).toBe('game-a');
        expect(NetplayClient.gameOfUrl(`${url}?game=game-b`)).toBe('game-b');
        expect(NetplayClient.gameOfUrl(url)).toBeNull();
    });
});

describe('NetplayClient：接続が切れているときの退出（leave）', () => {
    it('つなぎ直して token で参加し直してから退出を送る（届くまで参加情報を消さない）', async () => {
        const port = 20787 + Math.floor(Math.random() * 1000);
        const dev = startDevServer(relayGame, { port, log: () => {} });
        const url = `ws://localhost:${port}`;
        const host = new NetplayClient({ serverUrl: url, storageKey: 'test.off.host' });
        const guest = new NetplayClient({ serverUrl: url, storageKey: 'test.off.guest', reconnectDelayMs: 60000 });
        await host.createRoom('あお');
        await waitFor(() => host.lobby);
        await guest.joinRoom(host.lobby.roomCode, 'みどり');
        await waitFor(() => host.lobby.players.length === 2 && guest.lobby);

        // 接続が切れる（つなぎ直しは待たされている）。参加情報は残っている
        guest.socket.close();
        await waitFor(() => !guest.isOpen());
        await waitFor(() => host.lobby.players.some(player => !player.connected));
        expect(guest.session).toBeTruthy();

        guest.leave();
        expect(guest.session).toBeTruthy();       // 退出がサーバーに届くまで消さない
        await waitFor(() => host.lobby.players.length === 1);
        await waitFor(() => guest.session === null);
        expect(guest.isOpen()).toBe(false);
        host.close();
        await dev.close();
    });

    it('dispose すると、つなぎ直しの予約と visibilitychange を外し、以後つなぎ直さない（参加情報は残す）', async () => {
        const added = [];
        const removed = [];
        globalThis.document = { visibilityState: 'visible', addEventListener: (type, fn) => added.push([type, fn]), removeEventListener: (type, fn) => removed.push([type, fn]) };
        try {
            const net = new NetplayClient({ serverUrl: 'ws://localhost:1', storageKey: 'test.dispose', reconnectDelayMs: 5 });
            net.session = { roomCode: '1234', token: 'x', seat: 0, name: 'あお' };
            net.scheduleReconnect();
            net.dispose();
            expect(removed).toEqual(added);
            expect(added).toHaveLength(1);
            expect(net.session).toBeTruthy();
            net.scheduleReconnect();
            await net.reconnect();
            expect(net.reconnectTimer === null || net.socket === null).toBe(true);
            expect(net.socket).toBeNull();
        } finally {
            delete globalThis.document;
        }
    });

    it('つなぎ直しが続けて失敗すると、間隔を倍にしていく（上限 30 秒）。つながったら元に戻る', async () => {
        const net = new NetplayClient({ serverUrl: 'ws://localhost:1', storageKey: 'test.backoff', reconnectDelayMs: 2000 });
        net.session = { roomCode: '1234', token: 'x', seat: 0, name: 'あお' };
        const delays = [];
        const realSetTimeout = globalThis.setTimeout;
        globalThis.setTimeout = (fn, ms) => { delays.push(ms); return 0; };
        try {
            for (const failures of [0, 1, 2, 3, 4, 5, 6]) {
                net.reconnectFailures = failures;
                net.scheduleReconnect();
            }
        } finally {
            globalThis.setTimeout = realSetTimeout;
        }
        expect(delays).toEqual([2000, 4000, 8000, 16000, 30000, 30000, 30000]);
        net.dispose();
    });

    it('つなぎ直しが続けて失敗したら、これまでどおり参加情報を消して閉じる', async () => {
        const net = new NetplayClient({ serverUrl: 'ws://localhost:1', storageKey: 'test.off.dead', reconnectDelayMs: 5 });
        net.session = { roomCode: '1234', token: 'x', seat: 0, name: 'あお' };
        net.leave();
        expect(net.session).toBeTruthy();
        await waitFor(() => net.session === null, 5000);
        expect(net.isOpen()).toBe(false);
        expect(net.isLeaving).toBe(true);
    });

    it('サーバーが席を知らなければ（もう退出済み）、断られても片付けて終わる', async () => {
        const port = 21787 + Math.floor(Math.random() * 1000);
        const dev = startDevServer(relayGame, { port, log: () => {} });
        const net = new NetplayClient({ serverUrl: `ws://localhost:${port}`, storageKey: 'test.off.gone', reconnectDelayMs: 5 });
        net.session = { roomCode: '0000', token: 'x', seat: 0, name: 'あお' };
        net.leave();
        await waitFor(() => net.session === null);
        await dev.close();
    });
});

// 開くだけで何も返さない、にせの WebSocket（切れたのに close が来ない状態）
function fakeSockets() {
    const RealWebSocket = globalThis.WebSocket;
    const sockets = [];
    const fake = { sockets, onSend: null, restore: () => { globalThis.WebSocket = RealWebSocket; } };
    globalThis.WebSocket = class extends EventTarget {
        static CONNECTING = 0; static OPEN = 1; static CLOSED = 3;
        constructor() {
            super();
            this.readyState = 0;
            this.sent = [];
            sockets.push(this);
            setTimeout(() => {
                if (this.readyState !== 0) return;
                this.readyState = 1;
                this.dispatchEvent(new Event('open'));
            }, 0);
        }
        send(text) { this.sent.push(JSON.parse(text)); fake.onSend?.(this, this.sent.at(-1)); }
        reply(message) { this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(message) })); }
        close() { this.readyState = 2; } // close の知らせは、あとから自分で起こす
        closed() { this.readyState = 3; this.dispatchEvent(new Event('close')); }
    };
    return fake;
}

describe('NetplayClient：返事のない接続（#255 N-3）', () => {
    it('ping を送って何も届かなければ、接続を捨ててつなぎ直す。捨てた接続の知らせは使わない', async () => {
        const { sockets, restore } = fakeSockets();
        try {
            const net = new NetplayClient({ serverUrl: 'ws://fake', storageKey: 'test.pong', pongTimeoutMs: 20 });
            net.session = { roomCode: '1234', token: 'x', seat: 0, name: 'あお' };
            const connection = record(net, ['connection', 'lobby']);
            await net.connect();
            await waitFor(() => sockets.length === 2 && net.isOpen());
            net.pongTimeoutMs = 0;
            net.clearPongTimer();
            connection.length = 0;
            sockets[0].reply({ type: 'lobby', roomCode: '9999', status: 'lobby', players: [], version: 1 });
            sockets[0].closed();
            expect(connection).toEqual([]);
            expect(net.isOpen()).toBe(true);
            net.dispose();
        } finally {
            restore();
        }
    });

    it('返事があれば、接続はそのまま', async () => {
        const fake = fakeSockets();
        const { sockets, restore } = fake;
        try {
            const net = new NetplayClient({ serverUrl: 'ws://fake', storageKey: 'test.pong.ok', pongTimeoutMs: 20 });
            fake.onSend = (socket, message) => setTimeout(() => socket.reply({ type: 'pong', clientTime: message.clientTime }), 0);
            await net.connect();
            await new Promise(resolve => setTimeout(resolve, 60));
            expect(sockets).toHaveLength(1);
            expect(net.isOpen()).toBe(true);
            net.dispose();
        } finally {
            restore();
        }
    });
});

describe('NetplayClient：つなぎ直しの join の返事（#255 N-4）', () => {
    // 部屋に入っていた接続が切れて、2本目の接続が join への返事 answer を受け取る
    // types の知らせは、切れる前から記録する（つなぎ直しと返事は、2本目の接続を待つ間に済むことがある）
    const rejoin = async (types, answer) => {
        const fake = fakeSockets();
        const { sockets, restore } = fake;
        const net = new NetplayClient({ serverUrl: 'ws://fake', storageKey: 'test.rejoin', reconnectDelayMs: 5, rejoinTimeoutMs: 20, pongTimeoutMs: 0 });
        await net.connect();
        sockets[0].reply({ type: 'joined', roomCode: '1234', token: 't', seat: 0 });
        const log = record(net, types);
        fake.onSend = (socket, message) => {
            const count = socket.sent.filter(sent => sent.action === 'join').length;
            if (message.action === 'join') setTimeout(() => answer(socket, count), 0);
        };
        sockets[0].closed();
        await waitFor(() => sockets.length === 2);
        const joins = () => sockets[1].sent.filter(message => message.action === 'join').length;
        return { net, joins, log, restore: () => { net.dispose(); restore(); } };
    };

    it('busy と、返事がないときは、送り直して戻る', async () => {
        const { net, joins, log: errors, restore } = await rejoin(['error'], (socket, count) => {
            if (count === 1) socket.reply({ type: 'error', code: 'busy', message: '混み合っています' });
            if (count === 3) socket.reply({ type: 'joined', roomCode: '1234', token: 't', seat: 0 });
        });
        try {
            await waitFor(() => net.isReady());
            await new Promise(resolve => setTimeout(resolve, 60));
            expect(joins()).toBe(3);
            expect(errors).toEqual([]);
        } finally {
            restore();
        }
    });

    it('部屋がないと断られたら、繰り返さずに roomLost を知らせて、参加情報を消す', async () => {
        const { net, joins, log: lost, restore } = await rejoin(['roomLost'], socket => socket.reply({ type: 'error', code: 'room_not_found', message: '部屋が見つかりません' }));
        try {
            await waitFor(() => lost.length === 1);
            await new Promise(resolve => setTimeout(resolve, 60));
            expect(joins()).toBe(1);
            expect(net.session).toBeNull();
        } finally {
            restore();
        }
    });
});

describe('NetplayClient：切断中の送信（#255 N-5）', () => {
    it('つなぎ直しの予約があれば、送るたびには接続を試さない', () => {
        const net = new NetplayClient({ serverUrl: 'ws://localhost:1', storageKey: 'test.busy', reconnectDelayMs: 60000 });
        net.session = { roomCode: '1234', token: 'x', seat: 0, name: 'あお' };
        let attempts = 0;
        net.reconnect = () => { attempts++; };
        net.scheduleReconnect();
        for (let i = 0; i < 10; i++) expect(net.send('command', {})).toBe(false);
        expect(attempts).toBe(0);
        net.clearReconnectTimer();
        net.send('command', {});
        expect(attempts).toBe(1);
        net.dispose();
    });
});

describe('NetplayClient：保存した参加情報の期限（2日）', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const saved = globalThis.localStorage;
    let store;
    beforeAll(() => {
        store = new Map();
        globalThis.localStorage = {
            getItem: (key) => (store.has(key) ? store.get(key) : null),
            setItem: (key, value) => store.set(key, String(value)),
            removeItem: (key) => store.delete(key)
        };
    });
    afterAll(() => {
        if (saved === undefined) delete globalThis.localStorage;
        else globalThis.localStorage = saved;
    });
    const client = (key) => new NetplayClient({ serverUrl: 'ws://localhost:1?game=x', storageKey: key, game: 'x' });
    const put = (key, extra) => store.set(key, JSON.stringify({ roomCode: '1234', token: 't', seat: 0, name: 'あお', ...extra }));

    it('2日を過ぎた参加情報は読まずに消す', () => {
        put('k.old', { savedAt: Date.now() - 3 * DAY });
        expect(client('k.old').session).toBeNull();
        expect(store.has('k.old')).toBe(false);
    });

    it('2日以内のものと、時刻のない古い保存はそのまま使う', () => {
        put('k.fresh', { savedAt: Date.now() - DAY });
        put('k.legacy', {});
        expect(client('k.fresh').session?.token).toBe('t');
        expect(client('k.legacy').session?.token).toBe('t');
    });

    it('保存すると時刻が付き、共有の参加情報も期限を過ぎたら読まない', () => {
        const net = client('k.save');
        net.saveSession({ roomCode: '1234', token: 't', seat: 0 });
        expect(JSON.parse(store.get('k.save')).savedAt).toBeGreaterThan(Date.now() - 1000);
        store.set('netplay.session.5678', JSON.stringify({ roomCode: '5678', token: 'u', savedAt: Date.now() - 3 * DAY }));
        expect(net.loadSharedSession('5678')).toBeNull();
        expect(store.has('netplay.session.5678')).toBe(false);
    });

    it('退出が終わったときに、別の部屋の参加情報が保存されていれば残す（#255 N-7）', () => {
        put('k.other', {});
        const old = client('k.other');
        put('k.other', { roomCode: '5678', token: 'new' });
        old.clearSession();
        expect(JSON.parse(store.get('k.other')).roomCode).toBe('5678');
        client('k.other').clearSession();
        expect(store.has('k.other')).toBe(false);
    });

    it('部屋にいる間は、1時間以上経った保存の時刻を新しくする（遊び続けても期限で消えない）', () => {
        put('k.touch', { savedAt: Date.now() - 1.5 * DAY });
        const net = client('k.touch');
        net.touchSession();
        expect(JSON.parse(store.get('k.touch')).savedAt).toBeGreaterThan(Date.now() - 1000);
    });
});

describe('NetplayClient：切断中に席を CPU に替えられたとき（A2-02）', () => {
    it('戻ると seatTaken が届き、参加情報を消して、つなぎ直さない', async () => {
        const port = 21787 + Math.floor(Math.random() * 1000);
        const dev = startDevServer({ ...turnGame, disconnectGraceMs: 0 }, { port, log: () => {} });
        const url = `ws://localhost:${port}`;
        const [a, b, c] = ['a', 'b', 'c'].map(key => new NetplayClient({ serverUrl: url, storageKey: `test.seat.${key}`, reconnectDelayMs: 60000 }));
        await a.createRoom('あお');
        await waitFor(() => a.lobby);
        await b.joinRoom(a.lobby.roomCode, 'みどり');
        await c.joinRoom(a.lobby.roomCode, 'きいろ');
        await waitFor(() => a.lobby.players.length === 3 && c.lobby);
        a.start();
        await waitFor(() => c.lobby.status === 'playing');

        c.socket.close();
        await waitFor(() => !c.isOpen());
        await waitFor(() => a.lobby.players.some(player => !player.connected));
        a.takeoverSeat(2);
        await waitFor(() => a.lobby.players[2].left || a.lobby.players[2].isCPU);

        const log = record(c, ['seatTaken', 'error']);
        await c.reconnect();
        await waitFor(() => log.some(entry => entry.type === 'seatTaken'));
        expect(log.find(entry => entry.type === 'error').message.code).toBe('seat_taken');
        expect(c.session).toBeNull();
        expect(c.isInRoom()).toBe(false);
        expect(c.isOpen()).toBe(false);
        a.close(); b.close();
        await dev.close();
    });
});
