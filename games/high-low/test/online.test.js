import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';

testOnline({ definition });

describe('オンライン対戦（ハイ&ロー）', () => {
    it('3人で遊べ、番の人だけが予想できる。山札の並びは届かない', async () => {
        const server = createTestServer(definition);
        const [a, b, c] = await server.createRoom(['あお', 'みどり', 'きいろ']);
        await a.send('start');
        const view = a.last('state').view;
        expect(view.players).toHaveLength(3);
        expect(view.turn).toBe(0);
        expect(JSON.stringify(view)).not.toContain('"deck"');
        expect(JSON.stringify(c.last('state').view)).not.toContain('seed');
        await b.send('command', { command: { type: 'guess', choice: 'high' } });
        expect(b.last('error') ?? b.last('state').view.guesses).toBeTruthy();
        await a.send('command', { command: { type: 'guess', choice: 'high' } });
        const after = c.last('state').view;
        expect(after.guesses).toBe(1);
        expect(after.last).toMatchObject({ seat: 0, choice: 'high' });
    });
});
