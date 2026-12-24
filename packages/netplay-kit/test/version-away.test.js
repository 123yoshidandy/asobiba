import { describe, it, expect, afterEach } from 'vitest';
import { NetplayLobby } from '../client/netplay-lobby.js';
import NetplayClient from '../client/netplay-client.mjs';
import { PROTOCOL } from '../server/room-service.js';
import { createTestServer } from '../server/testing.js';
import turnGame from '../examples/turn-game.js';
import { installFakeDom } from './fixtures/fake-dom.mjs';

describe('画面とサーバーの版の違い（#389。1.38.0）', () => {
    it('画面とサーバーの番号はそろっている', () => {
        expect(NetplayClient.PROTOCOL).toBe(PROTOCOL);
    });

    it('定義に protocol がなければ番号を送らず、あれば lobby と state に添える', async () => {
        const plain = createTestServer(turnGame);
        const [a] = await plain.createRoom(['A', 'B']);
        await a.send('start');
        for (const message of a.messages) {
            expect(message).not.toHaveProperty('protocol');
            expect(message).not.toHaveProperty('gameProtocol');
        }
        const next = createTestServer({ ...turnGame, protocol: 2 });
        const [b] = await next.createRoom(['A', 'B']);
        await b.send('start');
        expect(b.last('lobby').gameProtocol).toBe(2);
        expect(b.last('state').gameProtocol).toBe(2);
    });

    it('サーバーの番号が画面より大きいときだけ、1回 outdated を出す', () => {
        const net = new NetplayClient({ game: 'race', protocol: 2 });
        let count = 0;
        net.on('outdated', () => count++);
        net.receive({ type: 'lobby', game: 'race', status: 'lobby', seat: 0 });
        net.receive({ type: 'lobby', game: 'race', status: 'lobby', seat: 0, gameProtocol: 2 });
        net.receive({ type: 'lobby', game: 'other', status: 'lobby', seat: 0, gameProtocol: 5 }); // 別のゲームの番号は比べない
        expect(count).toBe(0);
        net.receive({ type: 'lobby', game: 'race', status: 'lobby', seat: 0, gameProtocol: 3 });
        net.receive({ type: 'lobby', game: 'race', status: 'lobby', seat: 0, gameProtocol: 3 });
        expect(count).toBe(1);
    });
});

describe('画面を離れて戻ったときの知らせ（#387。1.38.0）', () => {
    let dom;
    let lobby;
    afterEach(() => {
        lobby?.close();
        dom?.restore();
        dom = null;
    });

    const setup = () => {
        dom = installFakeDom();
        lobby = new NetplayLobby({ serverUrl: 'ws://localhost:1', game: 'race' });
        lobby.mount();
        const net = { serverNow: () => 1000, isOpen: () => true, close() {} };
        lobby.controller = { view: {}, lobby: { status: 'playing', matchId: 1 }, net, settle() {} };
        lobby.lastState = { type: 'state', matchId: 1, step: 3, serverNow: 500 };
        const visibility = (value) => {
            dom.document.visibilityState = value;
            lobby.onVisibility();
        };
        const arrive = (message) => {
            lobby.lastState = message;
            lobby.checkReturn(message);
        };
        const shown = () => !lobby.back.hidden;
        visibility('hidden');
        return { visibility, arrive, shown };
    };

    it('離れている間に2回以上進み、つなぎ直しで届いたら知らせる', () => {
        const { visibility, arrive, shown } = setup();
        visibility('visible');
        expect(shown()).toBe(false);
        arrive({ type: 'state', matchId: 1, step: 6, serverNow: 1200, catchup: true });
        expect(shown()).toBe(true);
    });

    it('接続が続いていて、戻る前に届いていても知らせる', () => {
        const { visibility, shown } = setup();
        lobby.lastState = { type: 'state', matchId: 1, step: 5, serverNow: 900 };
        visibility('visible');
        expect(shown()).toBe(true);
    });

    it('戻ったあとの手・1回だけの進み・別の対戦では知らせない', () => {
        const { visibility, arrive, shown } = setup();
        visibility('visible');
        arrive({ type: 'state', matchId: 1, step: 6, serverNow: 1100 });
        arrive({ type: 'state', matchId: 1, step: 4, serverNow: 1200, catchup: true });
        arrive({ type: 'state', matchId: 2, step: 9, serverNow: 1300, catchup: true });
        expect(shown()).toBe(false);
    });
});
