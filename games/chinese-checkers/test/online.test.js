import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';
import { legalMoves } from '../public/js/rules.js';

// 手番の席の、最初の手の道すじ
const firstPath = (view) => legalMoves(Int8Array.from(view.board), view.current)[0].path;

testOnline({ definition, suggest });

describe('オンライン対戦（ダイヤモンドゲーム）', () => {
    it('2人で始めると、席ごとに陣が決まり、最初に動く席が手番になる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あか', 'あお']);
        await a.send('start');
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.you).toBe(1);
        expect(viewA.count).toBe(2);
        expect(viewA.players.map(p => p.home)).toEqual([0, 3]);
        expect(viewA.myTurn).toBe(viewA.current === 0);
        expect(viewB.myTurn).toBe(viewB.current === 1);
    });

    it('操作を送ると、全員のビューが変わる。番でない人の操作は断られる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あか', 'あお']);
        await a.send('start');
        const first = a.last('state').view.current === 0 ? a : b;
        const second = first === a ? b : a;
        const path = firstPath(first.last('state').view);
        await second.send('command', { command: { type: 'move', path } });
        expect(second.last('error')).toBeTruthy();
        await first.send('command', { command: { type: 'move', path } });
        expect(second.last('state').view.ply).toBe(1);
        expect(second.last('state').view.lastMove.path).toEqual(path);
    });

    it('5人（人と CPU の合計）では始められない。CPU を外して4人にすると始められる', async () => {
        const server = createTestServer(definition);
        const clients = await server.createRoom(['a', 'b', 'c']);
        const host = clients[0];
        await host.send('addCpu');
        await host.send('addCpu');
        await host.send('start');
        expect(host.last('error')).toBeTruthy();
        const lobby = host.last('lobby');
        const cpuSeat = lobby.players.findIndex(p => p.isCPU);
        await host.send('removeCpu', { seat: cpuSeat });
        await host.send('start');
        expect(host.last('state').view.count).toBe(4);
    });
});
