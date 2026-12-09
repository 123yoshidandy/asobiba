import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest, humans: 3 });

describe('オンライン対戦（七並べ）', () => {
    it('自分の手札だけが届く。ジョーカー・トンネル・CPU の強さはロビーで決める', async () => {
        const server = createTestServer(definition);
        const [a, b, c] = await server.createRoom(['あお', 'みどり', 'きいろ']);
        await a.send('setSettings', { settings: { level: 'easy', joker: 'on', tunnel: 'on' } });
        await a.send('start');
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.options).toMatchObject({ level: 'easy', joker: true, tunnel: true });
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.rules).toMatchObject({ joker: true, tunnel: true });
        expect(view.hand.length).toBeGreaterThan(0);
        const text = JSON.stringify(view);
        expect(text).not.toContain('"hands"');
        expect(text).not.toContain('seed');
        expect(c.last('state').view.hand).not.toEqual(view.hand);
    });
});
