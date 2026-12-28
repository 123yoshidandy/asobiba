import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ラミーキューブ）', () => {
    it('自分の手札だけが届き、ほかの人の手札と山の中身は届かない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり', 'もも']);
        await a.send('start');
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.players.length).toBe(3);
        expect(view.hand.length).toBe(14);
        expect(view.players.every(p => p.count === 14)).toBe(true);
        expect(view.stockCount).toBe(106 - 3 * 14);
        expect(view.reveal).toEqual([]);
        expect(JSON.stringify(view)).not.toContain('"stock"');
        expect(JSON.stringify(view)).not.toContain('"hands"');
    });

    it('部屋の設定で、CPU の強さを選べる', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('setSettings', { settings: { level: 'strong' } });
        await a.send('start');
        expect(a.last('state').view.players.length).toBe(2);
    });
});
