import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ヤニブ）', () => {
    it('自分の手札だけが届き、ほかの人の手札は届かない', async () => {
        const server = createTestServer(definition);
        const [a, b, c] = await server.createRoom(['あお', 'みどり', 'あか']);
        await a.send('start');
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.players.length).toBe(3);
        expect(view.hand.length).toBe(view.players[1].count);
        expect(view.hand.length).toBe(5);
        expect(c.last('state').view.you).toBe(2);
        expect(JSON.stringify(view)).not.toContain('"hands"');
        expect(JSON.stringify(view)).not.toContain('"stock"');
    });

    it('部屋の設定で選んだ目標の点で始まる', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('setSettings', { settings: { target: '200', level: 'strong' } });
        await a.send('start');
        const view = a.last('state').view;
        expect(view.target).toBe(200);
    });
});
