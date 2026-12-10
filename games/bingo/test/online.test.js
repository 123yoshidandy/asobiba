import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ビンゴ）', () => {
    it('各席のビューの席はその席で、自分のカードだけが見える。全員が同じ設定を見る', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あか', 'あお']);
        await a.send('start');
        const va = a.last('state').view;
        const vb = b.last('state').view;
        expect(va.you).toBe(0);
        expect(vb.you).toBe(1);
        expect(va.mine).toHaveLength(2);
        expect(va.mine[0].cells).not.toEqual(vb.mine[0].cells);
        expect(vb.players.map(p => p.name)).toEqual(va.players.map(p => p.name));
        expect(vb.mode).toBe(va.mode);
        expect(va.players[1].cards).toBe(null);
    });

    it('時刻が来ると、サーバーが玉を出し、全員に同じ玉が同時に届く（ping で期限を確かめる）', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あか', 'あお']);
        await a.send('start');
        expect(a.last('state').view.called).toEqual([]);
        server.clock.now += 2600;
        await a.send('ping', {});
        await b.send('ping', {});
        const va = a.last('state').view;
        const vb = b.last('state').view;
        expect(va.called).toHaveLength(1);
        expect(vb.called).toEqual(va.called);
        expect(va.events.some(e => e.type === 'draw')).toBe(true);
    });

    it('宣言して同着の間が過ぎると勝ちが決まる。お手つきは宣言できなくなる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あか', 'あお']);
        await a.send('start');
        server.clock.now += 2600;
        await a.send('ping', {});
        await b.send('command', { command: { type: 'claim' } });          // まだそろっていない
        expect(b.last('state').view.players[1].fouled).toBe(true);
        await b.send('command', { command: { type: 'claim' } });
        expect(b.last('error')).toBeTruthy();
    });
});
