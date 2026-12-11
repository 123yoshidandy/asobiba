import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ヘビとはしご）', () => {
    it('各席のビューの席はその席で、全員が同じ位置を見る', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あか', 'あお']);
        await a.send('start');
        const va = a.last('state').view;
        const vb = b.last('state').view;
        expect(va.seat ?? va.you).toBe(0);
        expect(vb.seat ?? vb.you).toBe(1);
        expect(vb.players).toHaveLength(2);
        expect(vb.players.map(p => p.name)).toEqual(va.players.map(p => p.name));
        expect(vb.players.map(p => p.pos)).toEqual(va.players.map(p => p.pos));
        expect(vb.board).toBe(va.board);
    });

    it('ロビーで決めた設定で始まり、券の枚数が全員のビューに出る', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'あか']);
        await a.send('setSettings', { settings: { board: 'small', goalRule: 'free', tickets: '1', level: 'easy' } });
        expect(b.last('lobby').settings).toEqual({ board: 'small', goalRule: 'free', tickets: '1', level: 'easy' });
        await a.send('start');
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.level).toBe('easy');
        expect(room.game.options).toMatchObject({ board: 'small', goalRule: 'free', tickets: 1 });
        const views = [a, b].map(x => x.last('state').view);
        views.forEach(v => expect(v.players.map(p => p.tickets)).toEqual([1, 1]));
        expect(views.map(v => v.ticketRule)).toEqual([1, 1]);
        expect(JSON.stringify(views)).not.toContain('seed');
    });
});
