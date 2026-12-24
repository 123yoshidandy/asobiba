import { describe, it, expect, afterEach, beforeAll, afterAll, vi } from 'vitest';
import { NetplayLobby } from '../client/netplay-lobby.js';
import NetplayClient from '../client/netplay-client.mjs';
import { startDevServer } from '../server/dev-server.js';
import turnGame from '../examples/turn-game.js';
import { installFakeDom, visibleText } from './fixtures/fake-dom.mjs';

async function waitFor(check, timeout = 3000) {
    const start = Date.now();
    while (Date.now() - start < timeout) {
        if (check()) return;
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error('待ちきれませんでした');
}

describe('NetplayLobby の観戦の入口', () => {
    let dev;
    let url;
    let dom;
    const opened = [];

    beforeAll(() => {
        const port = 23787 + Math.floor(Math.random() * 1000);
        dev = startDevServer(turnGame, { port, log: () => {} });
        url = `ws://localhost:${port}`;
    });
    afterAll(() => dev.close());
    afterEach(() => {
        opened.splice(0).forEach(close => close());
        dom?.restore();
        dom = null;
    });

    it('対戦中の部屋があれば「観戦する」を出し、部屋を自分では作らない。押すと観戦で入る', async () => {
        dom = installFakeDom({ storage: { 'netplay.name': 'みどり' } });
        const [host, guest] = ['test.watch.host', 'test.watch.guest'].map(storageKey => new NetplayClient({ serverUrl: url, storageKey }));
        opened.push(() => host.close(), () => guest.close());
        await host.createRoom('あお');
        await waitFor(() => host.lobby);
        await guest.joinRoom(host.lobby.roomCode, 'きいろ');
        await waitFor(() => host.lobby.players.length === 2);
        host.start();
        await waitFor(() => host.lobby.status === 'playing');

        const started = [];
        const lobby = new NetplayLobby({ title: 'かぞえ', game: 'turn', serverUrl: url, storageKey: 'test.watch.me', onStart: (controller) => started.push(controller) });
        opened.push(() => lobby.controller?.net.close());
        lobby.open();
        await waitFor(() => lobby.ref('watch-rooms').querySelector('button'));
        expect(lobby.mode).toBe('menu');
        expect(visibleText(lobby.root)).toContain('あお の部屋を観戦する');

        lobby.ref('watch-rooms').querySelector('button').click();
        await waitFor(() => started.length === 1);
        expect(lobby.controller.lobby.spectator).toBe(true);
        lobby.confirmLeave();
        expect(lobby.ref('leave-note').textContent).toContain('観戦をやめて');
    });
});

describe('NetplayLobby のつながりが悪いときの知らせ', () => {
    let dom;
    afterEach(() => {
        vi.useRealTimers();
        dom?.restore();
        dom = null;
    });

    const setup = () => {
        dom = installFakeDom();
        vi.useFakeTimers();
        const lobby = new NetplayLobby({ title: 'かぞえ', game: 'turn', serverUrl: 'ws://localhost:1' });
        lobby.mount();
        const controller = lobby.connect();
        controller.net.send = () => true; // つなぎ先は作らない（送れた扱い）
        controller.net.resume = () => Promise.resolve();
        controller.net.ping = () => {};
        lobby.mode = 'playing';
        return { lobby, controller };
    };

    it('操作の返事が遅いと「送信中…」を出し、返事が届けば消す', () => {
        const { lobby, controller } = setup();
        controller.send({ type: 'add' });
        expect(lobby.status.hidden).toBe(true);
        vi.advanceTimersByTime(1500);
        expect(lobby.status.hidden).toBe(false);
        expect(lobby.status.textContent).toBe('送信中…');
        controller.settle();
        expect(lobby.status.hidden).toBe(true);
    });

    it('相手の切断が少し続くと名前を出し、戻れば消す', () => {
        const { lobby, controller } = setup();
        const me = { seat: 0, name: 'あお', connected: true };
        const other = { seat: 1, name: 'みどり', connected: false, disconnectedAt: Date.now() };
        controller.net.lobby = { status: 'playing', seat: 0, disconnectGraceMs: null, players: [me, other] };
        lobby.updateStatus();
        expect(lobby.status.hidden).toBe(true);
        vi.advanceTimersByTime(3100);
        expect(lobby.status.textContent).toBe('みどりさんの接続が切れています');
        controller.net.lobby = { ...controller.net.lobby, players: [me, { ...other, connected: true }] };
        lobby.updateStatus();
        expect(lobby.status.hidden).toBe(true);
    });

    it('ロビーの同じ操作は、返事が届くまで重ねて送らない', () => {
        const { lobby } = setup();
        lobby.mode = 'lobby';
        let sent = 0;
        const add = () => lobby.sendLobby('add-cpu', () => { sent++; return true; });
        add();
        add();
        expect(sent).toBe(1);
        vi.advanceTimersByTime(600);
        expect(lobby.ref('sending').hidden).toBe(false);
        lobby.settleLobby();
        add();
        expect(sent).toBe(2);
        lobby.settleLobby();
    });
});
