import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ゴニンカン）', () => {
    it('自分の手札だけが届き、ほかの人の手札は届かない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        await a.send('addCpu');
        await a.send('addCpu');
        await a.send('start');
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.players.length).toBe(5);
        expect(view.hand.length).toBe(10);
        expect(JSON.stringify(view)).not.toContain('"hands"');
    });

    it('関係は、本人と相方にだけ届く。ほかの人には、ジョーカーかエースが出るまで届かない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        await a.send('addCpu');
        await a.send('addCpu');
        await a.send('start');
        for (const client of [a, b]) {
            const view = client.last('state').view;
            expect(view.revealed).toEqual([]);
            if (view.youKankei) expect(view.partner).not.toBe(null);
            else expect(view.partner).toBe(null);
            const deal = view.events.find(e => e.type === 'deal');
            expect(deal.kankei).toBeUndefined();
            expect(deal.youKankei).toBe(view.youKankei);
        }
    });

    it('部屋の設定で選んだルールとラウンドの数で始まる', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        await a.send('addCpu');
        await a.send('addCpu');
        await a.send('setSettings', { settings: { rounds: '6', open: 'on' } });
        await a.send('start');
        const view = a.last('state').view;
        expect(view.rounds).toBe(6);
        expect(view.rules).toEqual({ open: true });
        expect(view.revealed.length).toBe(2);
    });
});
