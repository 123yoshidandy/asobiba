import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';

testOnline({ definition });

describe('オンライン対戦（戦争）', () => {
    it('戦略モードでは、相手が出した札も上の3枚も、開くまで届かない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('setSettings', { settings: { mode: 'strategy' } });
        await a.send('start');
        await a.send('command', { command: { type: 'play', index: 1 } });
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewA.chosen).toBe(1);
        expect(viewB.chosen).toBe(null);
        expect(viewB.ready).toEqual([true, false]);
        expect(JSON.stringify(viewB)).not.toContain('"hands"');
        viewA.top.forEach(card => expect(viewB.owned.includes(card) || viewB.top.includes(card)).toBe(false));
        await b.send('command', { command: { type: 'play', index: 0 } });
        const opened = b.last('state').view;
        expect(opened.rounds).toBe(1);
        expect(opened.last.cards).toHaveLength(2);
    });
});
