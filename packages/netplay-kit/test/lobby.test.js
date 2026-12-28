import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, afterEach, beforeEach, beforeAll, afterAll } from 'vitest';
import { resolveOnlineServerUrl, loadDeployedServerUrl, createServerUrlGetter, OnlineGameController, NetplayLobby } from '../client/netplay-lobby.js';
import NetplayClient from '../client/netplay-client.mjs';
import { startDevServer, startMultiDevServer } from '../server/dev-server.js';
import raceGame from '../examples/race-game.js';
import { GameError } from '../server/room-service.js';
import { installFakeDom, visibleText } from './fixtures/fake-dom.mjs';

const at = (href) => { globalThis.location = new URL(href); };

describe('loadDeployedServerUrl（サイト直下の online-url.js から配備先を読む）', () => {
    const urlModule = (url) => `data:text/javascript,${encodeURIComponent(`globalThis.DEPLOYED_SERVER_URL = '${url}';`)}`;
    afterEach(() => { delete globalThis.location; delete globalThis.DEPLOYED_SERVER_URL; });

    it('公開したページでは、読んだ URL に ?game= を付けて返す', async () => {
        at('https://123yoshidandy.github.io/asobiba/azul/');
        const getServerUrl = await createServerUrlGetter('azul', { specifier: urlModule('wss://x.example/prod') });
        expect(getServerUrl()).toBe('wss://x.example/prod?game=azul');
    });

    it('URL が空・ファイルがない・読めないときは配備先なし（null。オンラインのボタンを隠す）', async () => {
        at('https://123yoshidandy.github.io/asobiba/azul/');
        expect(await loadDeployedServerUrl(urlModule(''))).toBe('');
        expect(await loadDeployedServerUrl('data:text/javascript,throw new Error("x")')).toBe('');
        expect(await loadDeployedServerUrl('./no-such-online-url.js')).toBe('');
        expect((await createServerUrlGetter('azul', { specifier: urlModule('') }))()).toBeNull();
    });

    it('手元（localhost）と ?server= のときは読みにいかない（なくて 404 にならないように）', async () => {
        at('http://localhost:5173/');
        expect(await loadDeployedServerUrl(urlModule('wss://x.example/prod'))).toBe('');
        at('https://example.com/azul/?server=ws%3A%2F%2Flocalhost%3A9999');
        expect(await loadDeployedServerUrl(urlModule('wss://x.example/prod'))).toBe('');
    });
});

describe('resolveOnlineServerUrl（オンラインの接続先）', () => {
    afterEach(() => { delete globalThis.location; });

    it('手元（localhost・127.0.0.1）では、手元のテスト用サーバーに ?game= を付けてつなぐ', () => {
        at('http://localhost:5173/');
        expect(resolveOnlineServerUrl({ game: 'azul', deployed: '' })).toBe('ws://localhost:8787/?game=azul');
        at('http://127.0.0.1:5173/');
        expect(resolveOnlineServerUrl({ game: 'azul', deployed: 'wss://x.example/prod' })).toBe('ws://localhost:8787/?game=azul');
    });

    it('公開したページでは、配備先に ?game= を付ける。配備先が空なら null（オンラインのボタンを隠す）', () => {
        at('https://123yoshidandy.github.io/web-games/azul/');
        expect(resolveOnlineServerUrl({ game: 'azul', deployed: 'wss://x.example/prod' })).toBe('wss://x.example/prod?game=azul');
        expect(resolveOnlineServerUrl({ game: 'azul', deployed: '' })).toBeNull();
    });

    it('?server= があればそれを使い、?game= が付いていればそのまま', () => {
        at(`https://123yoshidandy.github.io/web-games/azul/?server=${encodeURIComponent('ws://localhost:9999')}`);
        expect(resolveOnlineServerUrl({ game: 'azul', deployed: '' })).toBe('ws://localhost:9999/?game=azul');
        at(`http://localhost:5000/?server=${encodeURIComponent('wss://y.example/prod?game=go')}`);
        expect(resolveOnlineServerUrl({ game: 'azul' })).toBe('wss://y.example/prod?game=go');
    });

    it('公開したページでは、?server= は手元のサーバーしか受け付けない（#196）', () => {
        at(`https://example.github.io/azul/?server=${encodeURIComponent('wss://evil.example/prod')}`);
        expect(resolveOnlineServerUrl({ game: 'azul', deployed: 'wss://real.example/prod' })).toBe('wss://real.example/prod?game=azul');
    });
});

describe('OnlineGameController（ローカル対戦と同じ形）', () => {
    it('isOnline で見分けられ、ローカル対戦だけの操作は何もしない', () => {
        const controller = new OnlineGameController({ serverUrl: 'ws://localhost:1/?game=x', storageKey: 'test.lobby' });
        expect(controller.isOnline).toBe(true);
        expect(controller.getView()).toBeNull();
        expect(controller.hint()).toBeNull();
        expect(controller.undo()).toBe(false);
        expect(() => { controller.pause(); controller.resume(); controller.stop(); }).not.toThrow();
    });
});

// 条件を満たすまで待つ
// 待合室の画面が出て、部屋の情報も届いたか（画面のほうが先に切り替わることがある）
const inLobby = (lobby) => lobby.mode === 'lobby' && Boolean(lobby.controller?.lobby);

async function waitFor(check, timeout = 3000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
        if (check()) return;
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('待ちきれませんでした');
}

describe('NetplayLobby の画面（部屋はすべて公開で、部屋番号は出さない）', () => {
    let dev;
    let url;
    let dom;
    const opened = [];

    beforeAll(() => {
        const port = 21787 + Math.floor(Math.random() * 1000);
        dev = startDevServer(raceGame, { port, log: () => {} });
        url = `ws://localhost:${port}`;
    });
    afterAll(() => dev.close());
    afterEach(() => {
        opened.splice(0).forEach(item => item.close());
        dom?.restore();
        dom = null;
    });

    const settings = [{ key: 'winsNeeded', label: '勝ち数', options: [{ value: 2, label: '2勝' }, { value: 3, label: '3勝' }] }];
    const newLobby = (options = {}) => {
        const lobby = new NetplayLobby({ title: 'はやとき', game: 'race', serverUrl: url, storageKey: 'test.lobby', settings, ...options });
        opened.push({ close: () => lobby.controller?.net.close() });
        return lobby;
    };
    const newClient = (storageKey) => {
        const client = new NetplayClient({ serverUrl: url, storageKey });
        opened.push(client);
        return client;
    };
    const card = (lobby) => lobby.root.querySelector('.np-card');

    it('入口に部屋番号の欄と公開の選択はなく、開くと参加できる部屋の一覧を取る（名前・人数・設定を出し、部屋番号は出さない）', async () => {
        dom = installFakeDom({ storage: { 'netplay.name': 'みどり' } });
        const host = newClient('test.lobby.host');
        await host.createRoom('あお');
        await waitFor(() => host.lobby);
        const code = host.lobby.roomCode;

        const lobby = newLobby();
        lobby.open();
        const html = card(lobby);
        expect(html.querySelector('[data-ref="code"]')).toBeNull();
        expect(html.querySelector('[data-ref="public"]')).toBeNull();
        expect(html.textContent).not.toContain('部屋番号');
        expect(html.textContent).not.toContain('公開');
        await waitFor(() => lobby.ref('rooms').querySelector('button'));
        const text = visibleText(html);
        expect(text).toContain('あお の部屋');
        expect(text).toContain('1/4人・勝ち数：3勝');
        expect(text).not.toContain(code);
        expect(lobby.mode).toBe('menu'); // 待っている部屋があれば、自分では作らない

        // 一覧の部屋を押すと入れる。待合室にも部屋番号は出ない
        lobby.ref('rooms').querySelector('button').click();
        await waitFor(() => lobby.mode === 'lobby' && host.lobby.players.length === 2);
        expect(lobby.controller.lobby.roomCode).toBe(code);
        const lobbyText = visibleText(html);
        expect(lobbyText).toContain('みどり');
        expect(lobbyText).not.toContain(code);
    });

    it('入口の「戻る」は、部屋に入っていなければ、一覧を取るための接続を閉じて入口を閉じるだけ（onExit は呼ばない）', async () => {
        dom = installFakeDom(); // 名前がわからないので、部屋がなくても自分では作らない
        let exited = 0;
        const lobby = newLobby({ onExit: () => { exited++; } });
        lobby.open();
        await waitFor(() => lobby.controller?.net.isOpen());
        const net = lobby.controller.net;
        lobby.root.querySelector('[data-act="close"]').click();
        expect(lobby.root.hidden).toBe(true);
        expect(lobby.mode).toBe('closed');
        expect(lobby.controller).toBeNull();
        expect(exited).toBe(0);
        await waitFor(() => !net.isOpen());
    });

    it('部屋を作ると公開の部屋になり、待合室と招待の文に部屋番号を出さない（招待URLには入る）', async () => {
        dom = installFakeDom();
        const lobby = newLobby();
        lobby.open();
        lobby.ref('name').value = 'あお';
        lobby.root.querySelector('[data-act="create"]').click();
        await waitFor(() => lobby.mode === 'lobby' && lobby.controller?.lobby);
        const code = lobby.controller.lobby.roomCode;
        expect(lobby.controller.lobby.public).toBe(true);
        expect(visibleText(card(lobby))).not.toContain(code);

        const finder = newClient('test.lobby.finder');
        expect((await finder.listRooms()).find(room => room.roomCode === code)?.hostName).toBe('あお');

        lobby.root.querySelector('[data-act="invite"]').click();
        await waitFor(() => dom.shared.length === 1);
        expect(dom.shared[0].text).toBe('はやときの部屋に招待します');
        expect(dom.shared[0].text).not.toContain(code);
        expect(new URL(dom.shared[0].url).searchParams.get('room')).toBe(code);
        expect(visibleText(card(lobby))).not.toContain(code);
    });

    it('部屋を作る操作のあとは、最初から部屋の画面（lobby）を出し、接続中の画面（wait）を挟まない（返事が届くと同じ画面の中身が入れ替わる）', async () => {
        dom = installFakeDom();
        const lobby = newLobby();
        const modes = [];
        const show = lobby.show.bind(lobby);
        lobby.show = (panel) => { modes.push(panel); show(panel); };
        lobby.open();
        lobby.ref('name').value = 'あお';
        lobby.root.querySelector('[data-act="create"]').click();
        // 返事の前：部屋の画面で、自分の名前と「作っています」、操作は「やめる」だけ
        expect(lobby.mode).toBe('lobby');
        expect(visibleText(card(lobby))).toContain('部屋を作っています');
        expect(lobby.ref('players').textContent).toContain('あお');
        expect(lobby.ref('host-row').hidden).toBe(true);
        expect(lobby.root.querySelector('[data-panel="lobby"] [data-act="leave"]').textContent).toBe('やめる');
        await waitFor(() => lobby.controller.lobby);
        expect(lobby.root.querySelector('[data-panel="lobby"] [data-act="leave"]').textContent).toBe('部屋を出る');
        expect(lobby.ref('host-row').hidden).toBe(false);
        expect(visibleText(card(lobby))).not.toContain('部屋を作っています');
        expect(modes).not.toContain('wait');
        expect(modes.slice(modes.indexOf('lobby')).every(panel => panel === 'lobby')).toBe(true);
    });

    it('名前を保存した名前と違うものに変えると、記録が新しい名前から数え直しになることを知らせる（同じなら出さない）', () => {
        dom = installFakeDom({ storage: { 'netplay.name': 'みどり' } });
        const lobby = newLobby();
        lobby.open();
        expect(lobby.ref('name-note').hidden).toBe(true);
        lobby.ref('name').value = 'あお';
        lobby.updateNameNote();
        expect(lobby.ref('name-note').hidden).toBe(false);
        expect(lobby.ref('name-note').textContent).toContain('みどり');
        lobby.ref('name').value = ' みどり ';
        lobby.updateNameNote();
        expect(lobby.ref('name-note').hidden).toBe(true);
        lobby.close();
    });

    it('招待URLで開くと、名前がわかればそのまま入る。名前がなければ、部屋番号を出さずに名前と「参加する」だけを出す', async () => {
        dom = installFakeDom();
        const host = newClient('test.lobby.host2');
        await host.createRoom('あお');
        await waitFor(() => host.lobby);
        const code = host.lobby.roomCode;
        dom.restore();

        // 名前がわからない
        dom = installFakeDom({ href: `http://localhost:5173/?room=${code}` });
        const first = newLobby();
        expect(await first.boot()).toBe(true);
        const html = card(first);
        expect(first.root.querySelector('#np-title').textContent).toBe('はやとき：招待された部屋に参加');
        expect(first.ref('join-row').hidden).toBe(false);
        expect(first.ref('find-row').hidden).toBe(true);
        expect(first.ref('create-row').hidden).toBe(true);
        expect(visibleText(html)).not.toContain(code);
        first.ref('name').value = 'きいろ';
        first.root.querySelector('[data-act="join"]').click();
        await waitFor(() => first.mode === 'lobby' && host.lobby.players.length === 2);
        expect(visibleText(html)).not.toContain(code);
        dom.restore();

        // 名前がわかる
        dom = installFakeDom({ href: `http://localhost:5173/?room=${code}`, storage: { 'netplay.name': 'みどり' } });
        const second = newLobby({ storageKey: 'test.lobby.second' });
        expect(await second.boot()).toBe(true);
        await waitFor(() => second.mode === 'lobby' && host.lobby.players.length === 3);
        expect(visibleText(card(second))).not.toContain(code);
    });

    it('boot の接続が失敗したあと、閉じた接続はつなぎ直さない（裏で動き続けない）', async () => {
        const session = JSON.stringify({ roomCode: '1234', token: 'x', seat: 0, name: 'あお' });
        dom = installFakeDom({ storage: { 'test.lobby.dead': session } });
        const RealWebSocket = globalThis.WebSocket;
        let created = 0;
        globalThis.WebSocket = class extends RealWebSocket {
            constructor(...args) { super(...args); created++; }
        };
        try {
            const lobby = new NetplayLobby({ title: 'はやとき', game: 'race', serverUrl: 'ws://localhost:1', storageKey: 'test.lobby.dead', settings, reconnectDelayMs: 5 });
            const net = lobby.connect().net;
            net.reconnectDelayMs = 5;
            expect(await lobby.boot()).toBe(false);
            expect(lobby.controller).toBeNull();
            expect(net.disposed).toBe(true);
            await new Promise(resolve => setTimeout(resolve, 100));
            const settled = created;
            await new Promise(resolve => setTimeout(resolve, 200));
            expect(created).toBe(settled); // 待ったあとは、もう新しい接続を作らない
            expect(net.session).toBeTruthy(); // 次の起動で戻れるよう、参加情報は残す
        } finally {
            globalThis.WebSocket = RealWebSocket;
        }
    });

    it('人間が1人のとき（CPU がいても）は「ゲーム開始」を押せず、理由を出す。ほかの人が入ると押せる（#135）', async () => {
        dom = installFakeDom({ storage: { 'netplay.name': 'あお' } });
        const lobby = newLobby();
        lobby.open();
        await waitFor(() => inLobby(lobby));
        const start = lobby.root.querySelector('[data-act="start"]');
        const note = lobby.root.querySelector('[data-ref="need-humans"]');
        expect(start.disabled).toBe(true);
        expect(note.hidden).toBe(false);
        expect(note.textContent).toContain('ほかの人が入るまで始められません');

        const guest = newClient('test.lobby.guest135');
        await guest.joinRoom(lobby.controller.lobby.roomCode, 'みどり');
        await waitFor(() => lobby.controller.lobby.players.length === 2);
        expect(start.disabled).toBe(false);
        expect(note.hidden).toBe(true);
    });

    it('対戦が終わったあとの待合室では、ホストは設定を変えられる', async () => {
        dom = installFakeDom({ storage: { 'netplay.name': 'あお' } });
        const lobby = newLobby();
        lobby.open();
        await waitFor(() => inLobby(lobby)); // 名前がわかるので、すぐ部屋を作る
        const code = lobby.controller.lobby.roomCode;

        const guest = newClient('test.lobby.guest33');
        await guest.joinRoom(code, 'みどり');
        await waitFor(() => lobby.controller.lobby.players.length === 2);
        const states = [];
        guest.on('state', message => states.push(message));

        // 対戦中は設定を変えられない（ボタンが押せない）
        lobby.root.querySelector('[data-act="start"]').click();
        await waitFor(() => lobby.controller.lobby.status === 'playing');
        expect(card(lobby).querySelectorAll('.np-setting button').every(button => button.disabled)).toBe(true);

        // 3勝して対戦を終わらせる（次の問題が配られてから解く。2つの操作を続けて送ると、サーバー側で順番が入れ替わることがあるため）
        for (let round = 1; round <= 3; round++) {
            await waitFor(() => guest.matchId);
            await guest.send('solved', { round });
            if (round < 3) {
                await waitFor(() => states.at(-1)?.view?.round?.number === round && states.at(-1).view.phase === 'roundEnd');
                await guest.send('nextRound', { round });
                await waitFor(() => states.at(-1)?.view?.round?.number === round + 1);
            }
        }
        await waitFor(() => lobby.controller.lobby.status === 'ended');

        // 再戦の待合室では、設定を変えられる（「もう一度」のまま）
        lobby.rematch();
        expect(lobby.mode).toBe('lobby');
        const buttons = card(lobby).querySelectorAll('.np-setting button');
        expect(buttons.length).toBe(2);
        expect(buttons.every(button => !button.disabled)).toBe(true);
        expect(buttons.find(button => button.textContent === '3勝').getAttribute('aria-pressed')).toBe('true');

        // 「2勝」を押すと、部屋の設定が変わる
        buttons.find(button => button.textContent === '2勝').click();
        await waitFor(() => lobby.controller.lobby.settings.winsNeeded === 2);

        // 「CPUを追加」のボタンも出ている（対戦中だけ隠れる）
        expect(lobby.root.querySelector('[data-act="add-cpu"]').hidden).toBe(false);
        expect(lobby.ref('cpu-row').hidden).toBe(false);
    });
});

describe('NetplayLobby のロビーの並び', () => {
    it('参加者の一覧 → CPUを追加 → 設定 → ゲーム開始 → 別のゲームで遊ぶ（CPU は一覧の隣、補助的な操作は開始の下）', () => {
        const source = readFileSync(new URL('../client/netplay-lobby.js', import.meta.url), 'utf8');
        const panel = source.slice(source.indexOf('data-panel="lobby"'), source.indexOf('data-panel="wait"'));
        const positions = ['players', 'cpu-row', 'settings', 'host-row', 'change-game'].map(name => panel.indexOf(`data-ref="${name}"`));
        expect(positions.every(position => position >= 0)).toBe(true);
        expect(positions).toEqual([...positions].sort((a, b) => a - b));
    });
});

describe('NetplayLobby の入口：待っている部屋がなければ、すぐに部屋を作る', () => {
    let dev;
    let url;
    let dom;
    const opened = [];

    // ほかのテストの部屋が一覧に混ざらないように、テストごとにサーバーを立てる
    beforeEach(() => {
        const port = 23787 + Math.floor(Math.random() * 1000);
        dev = startDevServer(raceGame, { port, log: () => {} });
        url = `ws://localhost:${port}`;
    });
    afterEach(() => {
        opened.splice(0).forEach(item => item.close());
        dom?.restore();
        dom = null;
        dev.close();
    });

    const newLobby = () => {
        const lobby = new NetplayLobby({ title: 'はやとき', game: 'race', serverUrl: url, storageKey: 'test.lobby.auto' });
        opened.push({ close: () => lobby.controller?.net.close() });
        return lobby;
    };
    const newClient = (storageKey) => {
        const client = new NetplayClient({ serverUrl: url, storageKey });
        opened.push(client);
        return client;
    };

    it('名前がわかれば、一覧が空のときは、開くだけで部屋を作って待合室に入る（1部屋だけ）', async () => {
        dom = installFakeDom({ storage: { 'netplay.name': 'あお' } });
        const lobby = newLobby();
        lobby.open();
        await waitFor(() => inLobby(lobby));
        expect(lobby.controller.lobby.public).toBe(true);
        expect(lobby.controller.isHost()).toBe(true);
        const rooms = await newClient('test.lobby.auto.finder').listRooms();
        expect(rooms.map(room => room.hostName)).toEqual(['あお']);
    });

    it('名前がわからなければ、部屋を作らずに入口のまま（名前を入れて「部屋を作る」を押す）', async () => {
        dom = installFakeDom();
        const lobby = newLobby();
        lobby.open();
        await waitFor(() => visibleText(lobby.ref('rooms')).includes('待っている部屋はありません'));
        expect(lobby.mode).toBe('menu');
        expect(lobby.controller.net.isInRoom()).toBe(false);
    });

    it('「一覧を更新」では、一覧が空でも部屋を作らない', async () => {
        dom = installFakeDom({ storage: { 'netplay.name': 'あお' } });
        const host = newClient('test.lobby.auto.host');
        await host.createRoom('みどり');
        await waitFor(() => host.lobby);
        const lobby = newLobby();
        lobby.open();
        await waitFor(() => lobby.ref('rooms').querySelector('button'));
        host.leave(); // 待っている部屋がなくなる
        lobby.root.querySelector('[data-act="find"]').click();
        await waitFor(() => visibleText(lobby.ref('rooms')).includes('待っている部屋はありません'));
        await new Promise(resolve => setTimeout(resolve, 100));
        expect(lobby.mode).toBe('menu');
        expect(lobby.controller.net.isInRoom()).toBe(false);
    });
});

describe('NetplayLobby：返事を待つ間に「やめる」（#255 N-1）', () => {
    let dom;
    afterEach(() => { dom?.restore(); dom = null; });

    // 返事を自分で決められる、にせの接続を持つロビー
    const stubbed = () => {
        dom = installFakeDom({ storage: { 'netplay.name': 'あお' } });
        const lobby = new NetplayLobby({ title: 'はやとき', game: 'race', serverUrl: 'ws://localhost:1', storageKey: 'test.lobby.cancel' });
        const net = lobby.connect().net;
        const calls = [];
        const pending = () => new Promise((resolve, reject) => calls.push({ resolve, reject }));
        net.listRooms = pending;
        net.enterRoom = pending;
        net.createRoom = pending;
        net.createAndEnter = pending;
        return { lobby, calls };
    };
    const failed = () => Object.assign(new Error('timeout'), { code: 'timeout' });
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));

    it('参加・作成の時間切れが、やめたあとに届いても、入口を開き直さない', async () => {
        for (const start of [lobby => lobby.join('1234'), lobby => lobby.create()]) {
            const { lobby, calls } = stubbed();
            lobby.mount();
            lobby.ref('name').value = 'あお';
            start(lobby);
            lobby.leave();
            calls[0].reject(failed());
            await tick();
            expect(lobby.mode).toBe('closed');
            expect(lobby.root.hidden).toBe(true);
            expect(lobby.controller).toBeNull();
            dom.restore();
        }
    });

    it('作成の返事がないまま時間切れになったら、接続を捨てて入口に戻す（部屋は作り直さない。#255 N-8）', async () => {
        const { lobby, calls } = stubbed();
        lobby.mount();
        lobby.ref('name').value = 'あお';
        lobby.create();
        const first = lobby.controller;
        calls[0].reject(failed());
        await tick();
        expect(lobby.mode).toBe('menu');
        expect(lobby.controller).not.toBe(first);
        expect(first.net.disposed).toBe(true);
        expect(lobby.ref('message').textContent).toContain('返事がありません');
        lobby.close();
    });

    it('閉じてすぐ開き直したあと、前の一覧の失敗は、新しい一覧を上書きしない', async () => {
        const { lobby, calls } = stubbed();
        lobby.open();
        lobby.closeMenu();
        const net = lobby.connect().net;
        net.listRooms = async () => [{ roomCode: '1111', hostName: 'みどり', players: 1, maxPlayers: 4 }];
        lobby.open();
        await tick();
        calls[0].reject(failed());
        await tick();
        expect(visibleText(lobby.ref('rooms'))).toContain('みどり の部屋');
    });
});

describe('NetplayLobby：前の部屋の参加情報があるとき（#255 N-2）', () => {
    let dom;
    afterEach(() => { dom?.restore(); dom = null; });
    const session = { roomCode: '7777', token: 'tok', seat: 0, name: 'あお' };
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));
    const make = (saved = session) => {
        dom = installFakeDom({ storage: { 'netplay.name': 'あお', 'test.lobby.saved': JSON.stringify(saved) } });
        return new NetplayLobby({ title: 'はやとき', game: 'race', serverUrl: 'ws://localhost:1', storageKey: 'test.lobby.saved' });
    };

    it('開くと先に戻るのを試し、通信の失敗なら、部屋を作らずに入口を出す。「戻る」でも参加情報は消えない', async () => {
        const lobby = make();
        lobby.open();
        expect(lobby.mode).toBe('wait');
        await waitFor(() => lobby.mode === 'menu');
        expect(lobby.ref('message').textContent).toContain('前の部屋に戻れませんでした');
        expect(lobby.controller.net.autoRejoin).toBe(false);
        lobby.root.querySelector('[data-act="close"]').click();
        await tick();
        expect(JSON.parse(localStorage.getItem('test.lobby.saved')).token).toBe('tok');
    });

    it('戻っている間の「やめる」は、退出せずに閉じる', async () => {
        const lobby = make();
        lobby.open();
        const net = lobby.controller.net;
        let left = 0;
        net.leave = () => { left++; };
        lobby.root.querySelector('[data-act="cancel"]').click();
        await tick();
        expect(left).toBe(0);
        expect(lobby.mode).toBe('closed');
        expect(localStorage.getItem('test.lobby.saved')).not.toBeNull();
    });

    it('退出の途中の参加情報では、戻らずに入口を出す', () => {
        const lobby = make({ ...session, leaving: true });
        lobby.open();
        expect(lobby.mode).toBe('menu');
        lobby.close();
    });
});

describe('NetplayLobby：切断したままの人の席を外す（#255 S-6）', () => {
    let dom;
    afterEach(() => { dom?.restore(); dom = null; });

    it('ホストには、猶予がたった切断中の人にも「外す」を出す', () => {
        dom = installFakeDom();
        const lobby = new NetplayLobby({ title: 'はやとき', game: 'race', serverUrl: 'ws://localhost:1', storageKey: 'test.lobby.remove' });
        lobby.mount();
        const players = [{ seat: 0, name: 'あお', connected: true }, { seat: 1, name: 'みどり', connected: false, disconnectedAt: Date.now() - 31000 }];
        const message = { type: 'lobby', status: 'lobby', seat: 0, hostSeat: 0, settings: {}, disconnectGraceMs: 30000, players };
        const button = () => lobby.ref('players').children[1].querySelector('button');
        lobby.renderLobby(message);
        expect(button()?.textContent).toBe('外す');
        lobby.renderLobby({ ...message, players: [players[0], { ...players[1], disconnectedAt: Date.now() }] });
        expect(button()).toBeNull();
        lobby.close();
    });
});

describe('NetplayLobby のゲームの変更（setGame）', () => {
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
    let dom;
    let navigated;
    const opened = [];
    const savedFetch = globalThis.fetch;

    beforeAll(async () => {
        const port = 22787 + Math.floor(Math.random() * 1000);
        dev = startMultiDevServer({ load: (name) => games[name] ?? null, port, log: () => {} });
        await new Promise(resolve => {
            if (dev.server.listening) resolve();
            else dev.server.once('listening', resolve);
        });
        url = `ws://localhost:${port}`;
    });
    afterAll(() => dev.close());
    afterEach(() => {
        opened.splice(0).forEach(item => item.close());
        dom?.restore();
        dom = null;
        globalThis.fetch = savedFetch;
    });

    const newLobby = (options = {}) => {
        const lobby = new NetplayLobby({
            title: 'てすと', game: 'game-a', serverUrl: `${url}?game=game-a`, storageKey: 'test.setgame.lobby',
            navigate: (next) => navigated.push(next), ...options
        });
        opened.push({ close: () => lobby.controller?.net.close() });
        return lobby;
    };
    const stubGames = (list) => {
        globalThis.fetch = async () => ({ ok: true, json: async () => list });
    };

    it('別のゲームのページの URL を作る（いまの URL のゲームの部分を置き換え、?server= は残し、?room= を付ける）', () => {
        dom = installFakeDom({ href: 'https://123yoshidandy.github.io/web-games/game-a/?server=wss%3A%2F%2Fx.example%2Fprod&room=9999' });
        const lobby = newLobby();
        expect(lobby.gamePageUrl('game-b', '1234'))
            .toBe('https://123yoshidandy.github.io/web-games/game-b/?server=wss%3A%2F%2Fx.example%2Fprod&room=1234');
        expect(lobby.gamePageUrl('game-b', null))
            .toBe('https://123yoshidandy.github.io/web-games/game-b/?server=wss%3A%2F%2Fx.example%2Fprod');

        dom.restore();
        dom = installFakeDom({ href: 'https://123yoshidandy.github.io/web-games/game-a/index.html' });
        const second = newLobby();
        expect(second.gamePageUrl('game-b', '1234')).toBe('https://123yoshidandy.github.io/web-games/game-b/index.html?room=1234');

        // 同じゲームへの移動はしない
        navigated = [];
        second.moveToGame('game-a');
        expect(navigated).toEqual([]);
    });

    it('ホストはロビーで別のゲームを選んで変えられ、全員がそのゲームのページへ移る', async () => {
        navigated = [];
        stubGames([{ game: 'game-a', name: 'エー' }, { game: 'game-b', name: 'ゴー' }]);
        dom = installFakeDom({ storage: { 'netplay.name': 'あお' } });
        const lobby = newLobby();
        lobby.open();
        await waitFor(() => inLobby(lobby));
        const code = lobby.controller.lobby.roomCode;

        // 2人そろえる（変える先のゲームは2人から）
        const guest = new NetplayClient({ serverUrl: `${url}?game=game-a`, storageKey: 'test.setgame.guest' });
        opened.push(guest);
        await guest.joinRoom(code, 'みどり');
        await waitFor(() => lobby.controller.lobby.players.length === 2);

        // ホストだけ、ゲームを変える欄が出る
        expect(lobby.ref('change-game').hidden).toBe(false);
        await waitFor(() => lobby.ref('game-select').children.length > 1);
        expect(lobby.ref('game-select').children.map(option => option.textContent)).toEqual(['ゲームを選ぶ', 'ゴー']);
        expect(lobby.ref('game-input').hidden).toBe(true);

        lobby.ref('game-select').value = 'game-b';
        lobby.root.querySelector('[data-act="change-game"]').click();
        await waitFor(() => navigated.length === 1);
        const next = new URL(navigated[0]);
        expect(next.pathname).toBe('/game-b/');
        expect(next.searchParams.get('room')).toBe(code);
    });

    it('ゲームの一覧が読めなければ、名前を入れて変えられる', async () => {
        navigated = [];
        globalThis.fetch = async () => ({ ok: false });
        dom = installFakeDom({ storage: { 'netplay.name': 'あお' } });
        const lobby = newLobby();
        lobby.open();
        await waitFor(() => inLobby(lobby));
        const code = lobby.controller.lobby.roomCode;

        // 2人そろえる（変える先のゲームは2人から）
        const guest = new NetplayClient({ serverUrl: `${url}?game=game-a`, storageKey: 'test.setgame.guest2' });
        opened.push(guest);
        await guest.joinRoom(code, 'みどり');
        await waitFor(() => lobby.controller.lobby.players.length === 2);

        await waitFor(() => !lobby.ref('game-input').hidden);
        expect(lobby.ref('game-select').hidden).toBe(true);
        expect(lobby.ref('game-note').hidden).toBe(false);

        lobby.ref('game-input').value = 'game-b';
        lobby.root.querySelector('[data-act="change-game"]').click();
        await waitFor(() => navigated.length === 1);
        expect(new URL(navigated[0]).searchParams.get('room')).toBe(code);
    });

    it('ホスト以外には、ゲームを変える欄は出ない', async () => {
        navigated = [];
        stubGames([{ game: 'game-b', name: 'ゴー' }]);
        dom = installFakeDom({ storage: { 'netplay.name': 'あお' } });
        const host = newLobby();
        host.open();
        await waitFor(() => inLobby(host));
        const code = host.controller.lobby.roomCode;
        dom.restore();

        // 別の端末（保存先も別）で、招待URLから入る
        dom = installFakeDom({ href: `http://localhost:5173/?room=${code}`, storage: { 'netplay.name': 'みどり' } });
        const guest = newLobby({ storageKey: 'test.setgame.guest' });
        expect(await guest.boot()).toBe(true);
        await waitFor(() => inLobby(guest));
        expect(guest.ref('change-game').hidden).toBe(true);
    });
});

describe('NetplayLobby の「CPUに替える」の通知（切断した席が猶予を過ぎたら）', () => {
    let dom;
    afterEach(() => {
        dom?.restore();
        dom = null;
    });

    const players = (guest = {}) => [
        { seat: 0, name: 'あお', isCPU: false, connected: true, left: false },
        { seat: 1, name: 'みどり', isCPU: false, connected: false, left: false, disconnectedAt: 100_000, ...guest }
    ];
    // 画面だけを試す（つなぎ先は作らない）。時刻は serverNow の戻り値で動かす
    const setup = (extra = {}) => {
        dom = installFakeDom();
        const lobby = new NetplayLobby({ title: 'はやとき', game: 'race', serverUrl: 'ws://localhost:1' });
        lobby.mount();
        const env = { now: 100_000, open: true, taken: [] };
        const room = { type: 'lobby', status: 'playing', seat: 0, hostSeat: 0, matchId: 1, disconnectGraceMs: 30_000, takeoverable: [], players: players(), ...extra };
        const net = { isOpen: () => env.open, serverNow: () => env.now, takeoverSeat: (seat) => env.taken.push(seat) };
        lobby.controller = { lobby: room, net, settle() {} };
        lobby.mode = 'playing';
        const update = (patch = {}) => {
            Object.assign(room, patch);
            lobby.onLobby(room);
        };
        const shown = () => !lobby.takeover.hidden;
        const click = (act) => lobby.takeover.querySelector(`[data-act="${act}"]`).click();
        return { lobby, env, room, update, shown, click };
    };

    it('ゲームの窓が開いている間は、知らせを窓の中へ移して押せるようにし、閉じたら戻す', () => {
        const { lobby, env, update, shown, click } = setup();
        const dialog = document.createElement('dialog');
        dialog.setAttribute('open', '');
        document.body.append(dialog);
        env.now = 130_000;
        update();
        expect(shown()).toBe(true);
        expect(lobby.takeover.parentNode).toBe(dialog);
        dialog.replaceChildren(); // ゲームが窓の中身を描き直した
        lobby.takeover.parentNode = null;
        lobby.raiseNotices();
        expect(lobby.takeover.parentNode).toBe(dialog);
        click('takeover');
        expect(env.taken).toEqual([1]);
        expect(shown()).toBe(false);
        expect(lobby.takeover.parentNode).toBe(document.body);
        lobby.showOffline(true);
        expect(lobby.offline.parentNode).toBe(dialog);
        dialog.removeAttribute('open');
        lobby.raiseNotices();
        expect(lobby.offline.parentNode).toBe(document.body);
        lobby.close();
    });

    it('猶予の前は出さず、過ぎたら「〇〇さんの接続が切れています」と［CPUに替える］［待つ］を出す', () => {
        const { lobby, env, update, shown } = setup();
        update();
        expect(shown()).toBe(false);
        env.now = 129_999;
        update();
        expect(shown()).toBe(false);
        env.now = 130_000;
        update();
        expect(shown()).toBe(true);
        expect(visibleText(lobby.takeover)).toContain('みどりさんの接続が切れています');
        expect(visibleText(lobby.takeover)).toContain('CPUに替える');
        expect(visibleText(lobby.takeover)).toContain('待つ');
        lobby.close();
        expect(shown()).toBe(false);
    });

    it('抜けた席の扱い（leaveEffect）で、ボタンと退出の確認の文が変わる（#193）', () => {
        const { lobby, env, update } = setup({ leaveEffect: 'forfeit' });
        env.now = 130_000;
        update();
        expect(visibleText(lobby.takeover)).toContain('相手を負けにする');
        lobby.confirmLeave();
        expect(lobby.ref('leave-note').textContent).toContain('あなたの負け');
        update({ leaveEffect: 'stop' });
        expect(visibleText(lobby.takeover)).toContain('対戦から外す');
        update({ leaveEffect: 'resign' });
        expect(visibleText(lobby.takeover)).toContain('CPUに替える');
        lobby.confirmLeave();
        expect(lobby.ref('leave-note').textContent).toContain('あなたの負け');
        update({ leaveEffect: undefined });
        lobby.confirmLeave();
        expect(lobby.ref('leave-note').textContent).toContain('CPU が引き継ぎます');
        lobby.close();
    });

    it('猶予の終わりは端末の時計で待ち、lobby が届かなくても自分で出す', async () => {
        const { lobby, env, update, shown } = setup();
        env.now = 100_000 + 30_000 - 60;
        update();
        expect(shown()).toBe(false);
        const start = Date.now();
        const base = env.now;
        lobby.controller.net.serverNow = () => base + (Date.now() - start);
        lobby.updateTakeover();
        await waitFor(() => shown(), 1000);
        lobby.close();
    });

    it('［CPUに替える］で takeoverSeat を送る。断られたら（error）、まだ替えられるなら出し直す', () => {
        const { lobby, env, update, shown, click } = setup();
        env.now = 131_000;
        update();
        click('takeover');
        expect(env.taken).toEqual([1]);
        expect(shown()).toBe(false);
        lobby.takeoverBusy = null; // サーバーの error を受けたときの connect() の処理と同じ
        lobby.updateTakeover();
        expect(shown()).toBe(true);
        update({ players: players({ left: true }) }); // 替わった
        expect(shown()).toBe(false);
    });

    it('［待つ］で閉じると、その席がまた切れる（別の切断）まで出さない', () => {
        const { env, room, update, shown, click } = setup();
        env.now = 131_000;
        update();
        click('takeover-wait');
        expect(shown()).toBe(false);
        update();                      // 同じ切断のまま lobby が届いても出さない
        expect(shown()).toBe(false);
        update({ players: players({ connected: true, disconnectedAt: undefined }) }); // 戻った
        expect(shown()).toBe(false);
        env.now = 300_000;
        update({ players: players({ disconnectedAt: 250_000 }) }); // また切れて、猶予が過ぎた
        expect(shown()).toBe(true);
        expect(room.players[1].disconnectedAt).toBe(250_000);
    });

    it('観戦者・対戦中でない・猶予なし・自分が切れているときは出ない', () => {
        const { env, update, shown } = setup();
        env.now = 200_000;
        update({ spectator: true });
        expect(shown()).toBe(false);
        update({ spectator: undefined, status: 'ended' });
        expect(shown()).toBe(false);
        update({ status: 'playing', disconnectGraceMs: null });
        expect(shown()).toBe(false);
        update({ disconnectGraceMs: 30_000 });
        expect(shown()).toBe(true);
        env.open = false;
        update();
        expect(shown()).toBe(false);
    });

    it('CPU の席・抜けた席・ほかの人がつながっているだけの対戦では出ない（ソロ・ローカルはそもそも controller がない）', () => {
        const { lobby, env, update, shown } = setup();
        env.now = 200_000;
        update({ players: [players()[0], { seat: 1, name: 'CPU1', isCPU: true, connected: true, left: false }] });
        expect(shown()).toBe(false);
        update({ players: players({ left: true }) });
        expect(shown()).toBe(false);
        lobby.controller = null;
        lobby.updateTakeover();
        expect(shown()).toBe(false);
    });
});

describe('NetplayLobby の onPending（操作を送ったとき。返事を待つ間の表示用）', () => {
    let dom;
    afterEach(() => {
        dom?.restore();
        dom = null;
    });

    const setup = () => {
        dom = installFakeDom();
        const calls = [];
        const lobby = new NetplayLobby({
            title: 'はやとき', game: 'race', serverUrl: 'ws://localhost:1',
            onPending: (controller) => calls.push({ awaiting: controller.awaitingResponse })
        });
        const controller = lobby.connect();
        controller.net.send = () => true; // つなぎ先は作らない（送れた扱い）
        controller.net.resume = () => Promise.resolve();
        return { lobby, controller, calls };
    };

    it('対戦中に送ると、awaitingResponse が true の状態で呼ぶ。返事を待つ間の2回目の送信は呼ばない', () => {
        const { lobby, controller, calls } = setup();
        lobby.mode = 'playing';
        expect(controller.send({ type: 'draw' })).toBe(true);
        expect(calls).toEqual([{ awaiting: true }]);
        expect(controller.send({ type: 'draw' })).toBe(false);
        expect(calls).toHaveLength(1);
        controller.settle();
    });

    it('対戦中でなければ（ロビーなど）呼ばない', () => {
        const { lobby, controller, calls } = setup();
        lobby.mode = 'lobby';
        controller.send({ type: 'draw' });
        expect(calls).toEqual([]);
        controller.settle();
    });
});

describe('NetplayLobby の通し：相手が切断したままなら、画面に「CPUに替える／待つ」が出て、押すと席が替わる', () => {
    let dev;
    let url;
    let dom;
    const lobbies = [];

    beforeAll(() => {
        const port = 22787 + Math.floor(Math.random() * 1000);
        dev = startDevServer({ ...raceGame, disconnectGraceMs: 150 }, { port, log: () => {} });
        url = `ws://localhost:${port}`;
    });
    afterAll(() => dev.close());
    afterEach(() => {
        lobbies.splice(0).forEach(lobby => lobby.controller?.net.close());
        dom?.restore();
        dom = null;
    });

    // 独自の online-controller.js をやめて NetplayLobby に寄せたゲーム（lucky-numbers など）と同じ使い方：onStart・onUpdate だけを受ける
    const newLobby = (name, log) => {
        const lobby = new NetplayLobby({
            title: 'はやとき', game: 'race', serverUrl: url, storageKey: `test.takeover.${name}`,
            onStart: () => log.push('start'), onUpdate: () => log.push('update')
        });
        lobbies.push(lobby);
        return lobby;
    };

    it('猶予を過ぎると、残った人の画面に通知が出る。［CPUに替える］で、切れた人の席が引き継がれ（left）、盤面は続く', async () => {
        dom = installFakeDom({ storage: { 'netplay.name': 'あお' } });
        const logA = [];
        const a = newLobby('a', logA);
        a.open(); // 待っている部屋がなく、名前がわかるので、そのまま部屋を作る
        await waitFor(() => a.mode === 'lobby' && a.controller.lobby);
        const b = newLobby('b', []);
        b.open();
        await waitFor(() => b.ref('rooms').querySelector('button'));
        b.ref('name').value = 'みどり';
        b.ref('rooms').querySelector('button').click(); // 一覧の部屋に入る
        await waitFor(() => a.controller.lobby.players.length === 2);
        a.controller.net.start();
        await waitFor(() => logA.includes('start'));
        expect(a.controller.lobby.status).toBe('playing');

        expect(a.takeover?.hidden ?? true).toBe(true);
        b.controller.net.close(); // みどりの接続が切れて、戻らない
        await waitFor(() => a.takeover && !a.takeover.hidden, 3000);
        expect(visibleText(a.takeover)).toContain('みどりさんの接続が切れています');

        a.takeover.querySelector('[data-act="takeover"]').click();
        await waitFor(() => a.controller.lobby.players.find(player => player.seat === 1)?.left, 3000); // 席は「抜けた」になり、ゲームの定義の onPlayerGone が CPU に替える
        expect(a.takeover.hidden).toBe(true);
        expect(a.controller.lobby.status).toBe('playing');
    });
});

describe('NetplayLobby の複数を選ぶ設定（type: multi。1.26.0）', () => {
    const SETS = ['base', 'sea', 'night'];
    // 使うセット（配列）を持つゲーム。空にはできない
    const setsGame = {
        ...raceGame,
        settings: {
            defaults: () => ({ winsNeeded: 3, sets: SETS }),
            validate(patch, current) {
                const sets = patch.sets ?? current.sets;
                if (!Array.isArray(sets) || sets.length === 0 || sets.some(set => !SETS.includes(set))) throw new GameError('セットの指定が正しくありません');
                return { ...current, sets };
            }
        }
    };
    const settings = [{
        key: 'sets', label: '拡張', type: 'multi',
        options: [{ value: 'base', label: '基本', note: '最初の1セット', tag: '★' }, { value: 'sea', label: '海辺' }, { value: 'night', label: '夜' }],
        presets: [{ label: 'すべて選ぶ', values: 'all' }, { label: '基本のみ', values: ['base'] }]
    }];
    let dev;
    let url;
    let dom;
    const opened = [];

    beforeAll(() => {
        const port = 22787 + Math.floor(Math.random() * 1000);
        dev = startDevServer(setsGame, { port, log: () => {} });
        url = `ws://localhost:${port}`;
    });
    afterAll(() => dev.close());
    afterEach(() => {
        opened.splice(0).forEach(item => item.close());
        dom?.restore();
        dom = null;
    });

    const open = async () => {
        dom = installFakeDom({ storage: { 'netplay.name': 'あお' } });
        const lobby = new NetplayLobby({ title: 'はやとき', game: 'race', serverUrl: url, storageKey: 'test.lobby.multi', settings });
        opened.push({ close: () => lobby.controller?.net.close() });
        lobby.open();
        await waitFor(() => inLobby(lobby));
        await waitFor(() => lobby.controller.lobby?.settings?.sets);
        return lobby;
    };
    const items = (lobby) => lobby.root.querySelectorAll('.np-multi-list button');
    const toggle = (lobby) => lobby.root.querySelector('.np-multi-toggle');

    it('閉じた状態では要約（全部なら「すべて（N件）」）を出し、押すと一覧が開く。一覧は note・tag も出す', async () => {
        const lobby = await open();
        expect(toggle(lobby).textContent).toContain('すべて（3件）');
        const body = lobby.root.querySelector('.np-multi-body');
        expect(body.hidden).toBe(true);
        toggle(lobby).click();
        expect(body.hidden).toBe(false);
        expect(items(lobby).length).toBe(3);
        expect(items(lobby)[0].textContent).toContain('最初の1セット');
        expect(items(lobby)[0].textContent).toContain('★');
    });

    it('項目を押すと部屋の設定が変わり（全員に届く）、ロビーが描き直されても開いたまま。最後の1つは外せない', async () => {
        const lobby = await open();
        toggle(lobby).click();
        items(lobby).find(button => button.textContent.includes('海辺')).click();
        await waitFor(() => lobby.controller.lobby.settings.sets.length === 2);
        expect(lobby.controller.lobby.settings.sets).toEqual(['base', 'night']);
        expect(lobby.root.querySelector('.np-multi-body').hidden).toBe(false);
        expect(toggle(lobby).textContent).toContain('基本・夜');
        expect(items(lobby).find(button => button.textContent.includes('海辺')).getAttribute('aria-pressed')).toBe('false');

        items(lobby).find(button => button.textContent.includes('夜')).click();
        await waitFor(() => lobby.controller.lobby.settings.sets.length === 1);
        // 最後の1つを外す操作は送らない（サーバーも断る）
        items(lobby).find(button => button.textContent.includes('基本')).click();
        await new Promise(resolve => setTimeout(resolve, 100));
        expect(lobby.controller.lobby.settings.sets).toEqual(['base']);
    });

    it('プリセット（すべて選ぶ・基本のみ）で一度に変えられる', async () => {
        const lobby = await open();
        toggle(lobby).click();
        const preset = (label) => lobby.root.querySelectorAll('.np-multi-presets button').find(button => button.textContent === label);
        preset('基本のみ').click();
        await waitFor(() => lobby.controller.lobby.settings.sets.length === 1);
        expect(lobby.controller.lobby.settings.sets).toEqual(['base']);
        preset('すべて選ぶ').click();
        await waitFor(() => lobby.controller.lobby.settings.sets.length === 3);
    });

    it('一覧の部屋の説明にも、設定の要約が出る', async () => {
        const lobby = await open();
        expect(lobby.roomDetails({ players: 1, maxPlayers: 4, settings: { sets: ['base', 'sea'] } })).toBe('1/4人・拡張：基本・海辺');
        expect(lobby.roomDetails({ players: 1, maxPlayers: 4, settings: { sets: SETS } })).toBe('1/4人・拡張：すべて（3件）');
    });
});

describe('NetplayLobby：切断した席の通知の［待つ］', () => {
    it('閉じても、切れたままなら60秒後に出し直す。戻れば待ちを消す', () => {
        vi.useFakeTimers();
        try {
            const takeover = { hidden: true, querySelector: () => ({}) };
            const player = { seat: 1, name: 'はる', isCPU: false, left: false, connected: false, disconnectedAt: Date.now() - 30000 };
            const state = { status: 'playing', spectator: false, disconnectGraceMs: 30000, players: [player] };
            const self = Object.assign(Object.create(NetplayLobby.prototype), {
                mode: 'playing', takeover, mount: () => {}, takeoverSnoozed: new Map(),
                controller: { lobby: state, net: { isOpen: () => true, serverNow: () => Date.now() } }
            });
            self.updateTakeover();
            expect(takeover.hidden).toBe(false);
            self.takeoverSnoozed.set(self.takeoverTarget.key, Date.now() + 60000);
            self.updateTakeover();
            expect(takeover.hidden).toBe(true);
            vi.advanceTimersByTime(60100);
            expect(takeover.hidden).toBe(false);
            self.takeoverSnoozed.set(self.takeoverTarget.key, Date.now() + 60000);
            player.connected = true;
            self.updateTakeover();
            expect(self.takeoverSnoozed.size).toBe(0);
            expect(takeover.hidden).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('NetplayLobby：相手が部屋を出て決着した窓（leaveEffect: lose。1.34.0）', () => {
    let dom;
    afterEach(() => {
        dom?.restore();
        dom = null;
    });

    // 画面だけを試す（つなぎ先は作らない）
    const setup = (extra = {}) => {
        dom = installFakeDom();
        const lobby = new NetplayLobby({ title: 'はやとき', game: 'race', serverUrl: 'ws://localhost:1' });
        lobby.mount();
        const left = [];
        const room = {
            type: 'lobby', status: 'ended', seat: 0, hostSeat: 0, matchId: 1, forfeit: { seat: 1 }, settings: {},
            players: [
                { seat: 0, name: 'あお', isCPU: false, connected: true, left: false },
                { seat: 1, name: '<みどり>', isCPU: false, connected: false, left: true }
            ], ...extra
        };
        const net = { isOpen: () => true, serverNow: () => 0, isInRoom: () => true, leave: () => left.push('leave'), close() {} };
        lobby.controller = { view: {}, lobby: room, net, settle() {} };
        lobby.matchId = 1;
        lobby.mode = 'playing';
        const click = (act) => lobby.root.querySelector(`[data-panel="forfeit"] [data-act="${act}"]`).click();
        const shown = () => !lobby.root.hidden && lobby.mode === 'forfeit';
        return { lobby, room, left, click, shown };
    };

    it('再戦：始まった知らせが先に届いても、新しい対戦のビューが届くまで onStart を呼ばない（1.37.1）', () => {
        const { lobby, room } = setup({ status: 'ended', forfeit: undefined });
        const started = [];
        lobby.callbacks.onStart = (controller) => started.push(controller.view.name);
        Object.assign(lobby.controller, { view: { name: '1局目の終わり' }, viewMatchId: 1 });
        const next = { ...room, status: 'playing', matchId: 2 };
        lobby.controller.lobby = next;
        lobby.onLobby(next);
        expect(started).toEqual([]);
        Object.assign(lobby.controller, { view: { name: '2局目の初め' }, viewMatchId: 2 });
        lobby.onState();
        expect(started).toEqual(['2局目の初め']);
        lobby.close();
    });

    it('残った人には「あなたの勝ち」と3つのボタンを出す（名前は文字として入れる）', () => {
        const { lobby, room, shown } = setup();
        lobby.onLobby(room);
        expect(shown()).toBe(true);
        const text = visibleText(lobby.root.querySelector('.np-card'));
        expect(text).toContain('<みどり>さんが部屋を出たので、あなたの勝ちです');
        for (const label of ['もう一度', '部屋を出る', '盤を見る']) expect(text).toContain(label);
        lobby.close();
    });

    it('ゲームが開いている窓は、決着の窓を隠すので閉じる（要望の窓と、「盤を見る」のあとに開いた窓は残す）', () => {
        const { lobby, room, click } = setup();
        const open = (className) => {
            const dialog = document.createElement('dialog');
            dialog.className = className;
            dialog.setAttribute('open', '');
            dialog.close = vi.fn();
            document.body.append(dialog);
            return dialog;
        };
        const sheet = open('sheet');
        const feedback = open('pwa-feedback');
        lobby.onLobby(room);
        expect(sheet.close).toHaveBeenCalledTimes(1);
        expect(feedback.close).not.toHaveBeenCalled();
        click('back-to-game');
        lobby.onLobby(room);
        expect(sheet.close).toHaveBeenCalledTimes(1);
        lobby.close();
    });

    it('観戦者には勝った人の名前を出し、「もう一度」は出さない', () => {
        const { lobby, room } = setup({ seat: null, spectator: true });
        lobby.onLobby(room);
        const text = visibleText(lobby.root.querySelector('.np-card'));
        expect(text).toContain('<みどり>さんが部屋を出たので、あおさんの勝ちです');
        expect(text).not.toContain('もう一度');
        lobby.close();
    });

    it('「盤を見る」で閉じたら、同じ対戦では出し直さない', () => {
        const { lobby, room, click, shown } = setup();
        lobby.onLobby(room);
        click('back-to-game');
        expect(lobby.root.hidden).toBe(true);
        lobby.onLobby(room);
        expect(shown()).toBe(false);
        expect(lobby.root.hidden).toBe(true);
        lobby.close();
    });

    it('「盤を見る」の間は、終わったことと「もう一度」「部屋を出る」を画面の下に出し、ロビーに移ると消す', () => {
        const { lobby, room, click, left } = setup();
        lobby.onLobby(room);
        expect(lobby.ended.hidden).toBe(true);
        click('back-to-game');
        expect(lobby.ended.hidden).toBe(false);
        expect(visibleText(lobby.ended)).toContain('<みどり>さんが部屋を出て、対戦は終わりました');
        lobby.ended.querySelector('[data-act="rematch"]').click();
        expect(lobby.mode).toBe('lobby');
        expect(lobby.ended.hidden).toBe(true);
        lobby.backToGame();
        lobby.ended.querySelector('[data-act="leave"]').click();
        expect(left).toEqual(['leave']);
        expect(lobby.ended.hidden).toBe(true);
    });

    it('観戦中だけ印を付け（結果の「もう一度」を隠す）、閉じたら外す', () => {
        const toggle = vi.fn();
        const { lobby, room } = setup({ seat: null, spectator: true });
        document.documentElement = { classList: { toggle } };
        lobby.onLobby(room);
        expect(toggle).toHaveBeenLastCalledWith('np-spectating', true);
        lobby.close();
        expect(toggle).toHaveBeenLastCalledWith('np-spectating', false);
    });

    it('ふつうに終わった対戦と、観戦者の「もう一度」は出さない', () => {
        const normal = setup({ forfeit: undefined });
        normal.lobby.updateEnded();
        expect(normal.lobby.ended.hidden).toBe(true);
        normal.lobby.close();
        dom.restore();
        const { lobby, room, click } = setup({ seat: null, spectator: true });
        lobby.onLobby(room);
        click('back-to-game');
        expect(lobby.ended.hidden).toBe(false);
        expect(lobby.ended.querySelector('[data-act="rematch"]').hidden).toBe(true);
        lobby.close();
    });

    it('「もう一度」はロビーを出し、「部屋を出る」は退出する', () => {
        const first = setup();
        first.lobby.onLobby(first.room);
        first.click('rematch');
        expect(first.lobby.mode).toBe('lobby');
        first.lobby.onLobby(first.room);
        expect(first.lobby.mode).toBe('lobby');
        first.lobby.close();
        dom.restore();
        const second = setup();
        second.lobby.onLobby(second.room);
        second.click('leave');
        expect(second.left).toEqual(['leave']);
        expect(second.lobby.mode).toBe('closed');
    });

    it('戻ってきたとき（lobby が state より先）は、盤面を作ってから出す', () => {
        const { lobby, room, shown } = setup();
        const view = lobby.controller.view;
        lobby.controller.view = null;
        lobby.matchId = null;
        lobby.mode = 'wait';
        lobby.onLobby(room);
        expect(shown()).toBe(false);
        lobby.controller.view = view;
        lobby.onState();
        expect(shown()).toBe(true);
        lobby.close();
    });

    it('退出の確認の文は「あなたの負け」', () => {
        const { lobby } = setup({ status: 'playing', forfeit: undefined, leaveEffect: 'lose' });
        lobby.confirmLeave();
        expect(lobby.ref('leave-note').textContent).toContain('あなたの負け');
        lobby.close();
    });
});

describe('部屋を失ったときの理由と、観戦中の札（1.43.0）', () => {
    let dom;
    let lobby;
    afterEach(() => {
        lobby?.close();
        dom?.restore();
        dom = null;
    });
    const setup = (options = {}) => {
        dom = installFakeDom();
        lobby = new NetplayLobby({ serverUrl: 'ws://localhost:1', game: 'race', ...options });
        return lobby;
    };

    it.each([['roomLost', 'room_not_found', '部屋が見つかりません'], ['seatTaken', 'seat_taken', '接続が切れていた間に、席が CPU に替わったので、この部屋には戻れません']])(
        '%s：タイトルに1回戻してから、入口に理由を出す', (event, code, message) => {
            const calls = [];
            setup({ onExit: () => calls.push('exit') });
            vi.spyOn(lobby, 'reopen').mockImplementation(text => calls.push(text));
            lobby.connect().net.emit(event, { code, message });
            expect(calls).toEqual(['exit', code === 'room_not_found' ? '接続が切れていた間に、部屋がなくなりました' : message]);
        });

    it('観戦している対局の間だけ、「観戦中」の札を出す', () => {
        setup();
        lobby.mount();
        const room = { status: 'playing', matchId: 1, spectator: true };
        lobby.controller = { view: {}, lobby: room, net: { close() {} }, settle() {} };
        lobby.mode = 'playing';
        lobby.updateWatching();
        expect(lobby.watching.hidden).toBe(false);
        lobby.show('leave');
        expect(lobby.watching.hidden).toBe(true);
        lobby.mode = 'playing';
        room.status = 'ended';
        lobby.updateWatching();
        expect(lobby.watching.hidden).toBe(true);
        room.status = 'playing';
        room.spectator = false;
        lobby.updateWatching();
        expect(lobby.watching.hidden).toBe(true);
    });
});

describe('対戦中に、ほかの人が部屋を出た知らせ（1.44.0）', () => {
    let dom;
    let lobby;
    afterEach(() => {
        lobby?.close();
        dom?.restore();
        dom = null;
    });
    const players = (left = false) => [{ seat: 0, name: 'あお', connected: true }, { seat: 1, name: 'みどり', connected: !left, left }, { seat: 2, name: 'きいろ', connected: true }];
    const playing = (extra = {}) => ({ status: 'playing', matchId: 1, seat: 0, hostSeat: 0, leaveEffect: 'cpu', players: players(), spectators: [], ...extra });
    const setup = () => {
        dom = installFakeDom();
        lobby = new NetplayLobby({ serverUrl: 'ws://localhost:1', game: 'race' });
        lobby.mount();
        const net = { isOpen: () => true, serverNow: () => 0, close() {} };
        lobby.controller = { view: {}, net, settle() {} };
        lobby.matchId = 1;
        lobby.mode = 'playing';
        return (room) => {
            lobby.controller.lobby = room;
            lobby.onLobby(room);
        };
    };

    it('「いる」から「出た」に変わったら、名前を出す', () => {
        const receive = setup();
        receive(playing());
        receive(playing({ players: players(true) }));
        expect(lobby.status.hidden).toBe(false);
        expect(lobby.status.textContent).toBe('みどりさんが部屋を出たので、CPU が続けます');
    });

    it('つなぎ直した直後の最初の状態では、前から出ていた人を知らせない。終局と同時も知らせない', () => {
        const receive = setup();
        receive(playing());
        lobby.presence = null; // つなぎ直した（joined）
        receive(playing({ players: players(true) }));
        expect(lobby.status.hidden).toBe(true);
        receive(playing());
        receive(playing({ status: 'ended', players: players(true) }));
        expect(lobby.status.hidden).toBe(true);
    });
});
