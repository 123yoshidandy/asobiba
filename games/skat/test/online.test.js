import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest, humans: 3 });

describe('オンライン対戦（スカート）', () => {
    it('自分の手札だけが届き、ほかの人の手札とスカートは届かない', async () => {
        const server = createTestServer(definition);
        const [a, b, c] = await server.createRoom(['あお', 'みどり', 'あか']);
        await a.send('start');
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.players.length).toBe(3);
        expect(view.hand.length).toBe(10);
        expect(view.skat).toEqual([]);
        expect(JSON.stringify(view)).not.toContain('"hands"');
        const other = JSON.stringify(c.last('state').view);
        view.hand.forEach(card => expect(other.includes(`"${card}"`)).toBe(false));
    });

    it('部屋の設定で選んだゲーム数で始まる', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお', 'みどり', 'あか']);
        await a.send('setSettings', { settings: { rounds: '12', level: 'strong' } });
        await a.send('start');
        expect(a.last('state').view.rounds).toBe(12);
    });

    it('3席に足りない分は CPU で埋められる。ただし人間は2人必要で、人間1人＋CPU 2体では始められない', async () => {
        const server = createTestServer(definition);
        const [solo] = await server.createRoom(['あお']);
        await solo.send('addCpu');
        await solo.send('addCpu');
        await solo.send('start');
        expect(solo.last('error').code).toBe('need_humans');

        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        await a.send('start');
        expect(a.last('state').view.players.length).toBe(3);
    });
});
