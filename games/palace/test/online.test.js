import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（パレス）', () => {
    it('自分の手札だけが届き、ほかの人の手札・下の札と山札の中身は届かない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        await a.send('start');
        const viewA = a.last('state').view;
        const viewB = b.last('state').view;
        expect(viewB.you).toBe(1);
        expect(viewB.hand.length).toBe(viewB.players[1].count);
        expect(viewB.players[0].up).toHaveLength(3);
        expect(viewB.players[0].downCount).toBe(3);
        expect(JSON.stringify(viewB)).not.toContain('"hands"');
        // A の手札の札は、上の札と場に出た札のほかは、B のビューのどこにもない
        const open = new Set([...viewB.pile, ...viewB.players.flatMap(p => p.up)]);
        const text = JSON.stringify(viewB);
        viewA.hand.filter(card => !open.has(card)).forEach(card => expect(text.includes(`"${card}"`)).toBe(false));
    });

    it('入れ替えは、手番に関係なく全員ができ、全員が終えると始まる', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        expect(a.last('state').view.phase).toBe('swap');
        await b.send('command', { command: { type: 'ready' } });
        await a.send('command', { command: { type: 'ready' } });
        expect(a.last('state').view.phase).toBe('play');
        expect(b.last('state').view.turn).not.toBe(null);
    });
});
