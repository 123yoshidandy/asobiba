import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（神経衰弱）', () => {
    it('伏せた札の中身は届かない。めくった札は全員に届く', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        expect(view.count).toBe(52);
        expect(view.cards).toBeUndefined();
        expect(JSON.stringify(view)).not.toMatch(/"[A2-9TJQK][SHDC]"/);

        const mover = view.turn === 0 ? a : b;
        await mover.send('command', { command: { type: 'flip', index: 7 } });
        [a, b].forEach(client => {
            const open = client.last('state').view.open;
            expect(open.length).toBe(1);
            expect(open[0].index).toBe(7);
            expect(open[0].card).toMatch(/^[A2-9TJQKX][SHDC12]$/);
        });
    });
});
