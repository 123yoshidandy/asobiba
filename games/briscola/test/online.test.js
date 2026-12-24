import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ブリスコラ）', () => {
    it('自分の手札だけが届き、ほかの人の手札と山札は届かない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.hand).toHaveLength(3);
        expect(view.players[0].count).toBe(3);
        expect(JSON.stringify(view)).not.toContain('"deck"');
        expect(Object.keys(view.players[0])).not.toContain('hand');
    });
});
