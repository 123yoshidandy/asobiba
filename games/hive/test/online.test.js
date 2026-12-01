import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ハイブ）', () => {
    it('先手はランダムに決まる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['くろ', 'しろ']);
        await a.send('start');
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.seat).toBe(1);
        expect([0, 1]).toContain(viewB.current);
        expect(viewA.current).toBe(viewB.current);
    });
});
