import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（スピット）', () => {
    it('列の一番上と枚数だけが届き、列の下の札と山札の中身は届かない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        const viewB = b.last('state').view;
        expect(viewB.you).toBe(1);
        expect(viewB.players[0].cols.map(c => c.count)).toEqual([1, 2, 3, 4, 5]);
        expect(JSON.stringify(viewB)).not.toContain('"draw"');
        expect(JSON.stringify(viewB)).not.toContain('seed');
    });
});
