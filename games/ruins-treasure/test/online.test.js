import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest });

describe('オンライン対戦（インカの黄金）', () => {
    it('ビューに山札の並びと、ほかの人の選びは入らない', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('addCpu');
        await a.send('start');
        await a.send('command', { command: { type: 'choose', go: true } });
        const view = b.last('state').view;
        expect(view.you).toBe(1);
        const text = JSON.stringify(view);
        expect(text).not.toContain('"deck"');
        expect(text).not.toContain('"choices"');
        expect(view.myChoice).toBe(null);
    });
});
