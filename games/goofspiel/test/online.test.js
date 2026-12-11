import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';

testOnline({ definition });

describe('オンライン対戦（ゴフスピール）', () => {
    it('3人で遊べ、全員が出すまで、ほかの人の札は届かない。賞品の並びも届かない', async () => {
        const server = createTestServer(definition);
        const [a, b, c] = await server.createRoom(['あお', 'みどり', 'きいろ']);
        await a.send('start');
        const view = a.last('state').view;
        expect(view.players).toHaveLength(3);
        expect(view.round).toBe(0);
        expect(JSON.stringify(view)).not.toContain('"prizes"');
        expect(JSON.stringify(c.last('state').view)).not.toContain('seed');
        await a.send('command', { command: { type: 'bid', card: 13 } });
        await b.send('command', { command: { type: 'bid', card: 4 } });
        // 2人が出した時点では、きいろには、出したかどうかだけ届く
        const mid = c.last('state').view;
        expect(mid.history).toHaveLength(0);
        expect(mid.yourBid).toBe(null);
        expect(mid.players.map(p => p.decided)).toEqual([true, true, false]);
        expect(JSON.stringify(mid)).not.toContain('13,4');
        await b.send('command', { command: { type: 'bid', card: 5 } });   // もう出している
        expect(b.last('error') ?? b.last('state').view.history.length).toBeTruthy();
        await c.send('command', { command: { type: 'bid', card: 9 } });
        const after = c.last('state').view;
        expect(after.history).toHaveLength(1);
        expect(after.history[0]).toMatchObject({ bids: [13, 4, 9], winner: 0 });
    });
});
