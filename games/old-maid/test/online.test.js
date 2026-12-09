import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（ババ抜き）', () => {
    it('自分の手札だけが届き、ほかの人の手札の中身は届かない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        await a.send('start');
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.you).toBe(1);
        expect(viewB.hand.length).toBe(viewB.players[1].count);
        expect(JSON.stringify(viewB)).not.toContain('"hands"');
        // A の手札の札は、捨て札に出たもののほかは、B のビューのどこにもない
        const open = new Set(viewB.discards.flat());
        const text = JSON.stringify(viewB);
        viewA.hand.filter(card => !open.has(card)).forEach(card => expect(text.includes(`"${card}"`)).toBe(false));
    });
});
