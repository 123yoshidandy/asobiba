import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest, humans: 2 });

describe('オンライン対戦（サーティワン）', () => {
    it('ほかの人の手札は届かず、場から取った札は全員に届く', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        await a.send('start');
        const first = a.last('state').view;
        const turn = first.turn;
        const clients = [a, b];
        if (turn < 2) {
            const mover = clients[turn];
            const hand = mover.last('state').view.hand;
            const table = mover.last('state').view.table;
            await mover.send('command', { command: { type: 'swap', hand: hand[0], table: table[0] } });
            const mine = mover.last('state').view;
            const other = clients[1 - turn].last('state').view;
            expect(other.players[turn].known).toEqual([table[0]]);
            expect(other.lastAction).toMatchObject({ seat: turn, type: 'swap', out: [hand[0]], in: [table[0]] });
            expect(mine.hand.length).toBe(3);
            // 持ち主でない人の画面には、取っていない手札は載らない
            const text = JSON.stringify(other);
            mine.hand.filter(c => c !== table[0]).forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
        }
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.hand.length).toBe(3);
        expect(JSON.stringify(view)).not.toContain('seed');
    });
});
