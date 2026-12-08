import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/logic.js';

testOnline({ definition, suggest });

describe('オンライン（ポケモンいえるかな）', () => {
    const start = async (scope = '6', names = ['あお', 'みどり']) => {
        const server = createTestServer(definition);
        const clients = await server.createRoom(names);
        await clients[0].send('setSettings', { settings: { scope } });
        await clients[0].send('start');
        return { server, clients };
    };
    const answer = (client, no) => client.send('command', { command: { type: 'answer', no } });

    it('ロビーで決めた範囲の図鑑で始まる（全世代も選べる）', async () => {
        const { clients } = await start('6');
        const view = clients[1].last('state').view;
        expect(view).toMatchObject({ mode: 'gen', gen: 6, phase: 'playing' });
        const all = await start('all');
        expect(all.clients[0].last('state').view).toMatchObject({ mode: 'all', phase: 'playing' });
    });

    it('範囲の外の設定は断られる', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('setSettings', { settings: { scope: '10' } });
        expect(a.last('error')).toBeTruthy();
    });

    it('答えた記録（番号・席・時刻）が全員に届き、人ごとの数も数える', async () => {
        const { clients } = await start('6');
        await answer(clients[0], 650);
        await answer(clients[1], 651);
        // 届くのは新しい分だけ（画面側が、対戦の初めからためる）
        const logs = client => client.all('state').flatMap(message => message.view.logs);
        expect(logs(clients[0]).map(([no, by]) => [no, by])).toEqual([[650, 0], [651, 1]]);
        expect(logs(clients[1])).toEqual(logs(clients[0]));
        expect(clients[0].last('state').view.players.map(p => p.count)).toEqual([1, 1]);
    });

    it('同じポケモンは先に届いたほうが取り、あとの人は断られて図鑑は変わらない', async () => {
        const { server, clients } = await start('6');
        await answer(clients[0], 650);
        const before = (await server.store.getRoom(clients.code)).version;
        await answer(clients[1], 650);
        expect(clients[1].last('error').message).toContain('先に答えた');
        const room = await server.store.getRoom(clients.code);
        expect(room.version).toBe(before);
        expect(room.game.answers).toHaveLength(1);
    });

    it('範囲の外・図鑑にない番号・知らない操作は断られる', async () => {
        const { clients } = await start('6');
        for (const command of [{ type: 'answer', no: 1 }, { type: 'answer', no: 9999 }, { type: 'answer', no: 'x' }, { type: 'reveal' }]) {
            const errors = clients[0].all('error').length;
            await clients[0].send('command', { command });
            expect(clients[0].all('error').length, JSON.stringify(command)).toBe(errors + 1);
        }
    });

    it('全部そろうと終わり、協力の勝ちとして記録される', async () => {
        const { server, clients } = await start('6');
        for (let no = 650; no <= 721; no += 1) await answer(clients[no % 2], no);
        const room = await server.store.getRoom(clients.code);
        expect(room.status).toBe('ended');
        expect(definition.result(room.game)).toEqual({ coop: true, won: true });
        expect(clients[0].last('state').view.phase).toBe('end');
    });

    it('抜けても図鑑は続き、途中から加わった人の名前も席に入る', async () => {
        const { server, clients } = await start('6');
        await answer(clients[0], 650);
        await clients[0].send('leave');
        await answer(clients[1], 651);
        const room = await server.store.getRoom(clients.code);
        expect(room.status).toBe('playing');
        const late = server.connect();
        await late.send('join', { roomCode: clients.code, name: 'さくら' });
        expect(late.last('state').view.players.map(p => p.name)).toEqual(['あお', 'みどり', 'さくら']);
        expect(late.last('state').view.logs).toHaveLength(2);
        await answer(late, 652);
        expect(clients[1].last('state').view.logs.at(-1).slice(0, 2)).toEqual([652, 2]);
    });

    it('部屋は最後の操作から30日残る', () => {
        expect(definition.roomTtlSeconds).toBe(30 * 24 * 60 * 60);
    });
});
